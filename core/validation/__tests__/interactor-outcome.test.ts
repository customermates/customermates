import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  createZodError,
  interactorFailureCodes,
  interactorFailureKind,
  interactorFailureStatus,
  isRetryableFailure,
  SerializedInteractorFailureSchema,
  serializeInteractorFailure,
} from "../interactor-outcome";
import { CustomErrorCode } from "../validation.types";

const { mustNotBeBlank, notAuthenticated, permissionDenied, serviceBusy } = CustomErrorCode;

function failure(...params: Array<Record<string, unknown>>): z.ZodError {
  return new z.ZodError(params.map((param) => ({ code: "custom", message: "message", params: param, path: [] })));
}

describe("kind and status of a failure", () => {
  it.each([
    [notAuthenticated, "authentication", 401],
    [permissionDenied, "authorization", 403],
    [serviceBusy, "rate_limit", 429],
    [mustNotBeBlank, "validation", 400],
  ])("reads the kind of %s from the table: %s", (code, kind, status) => {
    expect(interactorFailureKind(failure({ error: code }))).toBe(kind);
    expect(interactorFailureStatus(failure({ error: code }))).toBe(status);
  });

  it.each([
    ["validation", 400],
    ["authentication", 401],
    ["authorization", 403],
    ["not_found", 404],
    ["conflict", 409],
    ["rate_limit", 429],
    ["unavailable", 422],
  ])("takes the kind %s the failure was made with before the one of its code", (kind, status) => {
    const made = failure({ error: permissionDenied, kind });

    expect(interactorFailureKind(made)).toBe(kind);
    expect(interactorFailureStatus(made)).toBe(status);
  });

  it("ignores a kind that does not exist", () => {
    expect(interactorFailureKind(failure({ error: serviceBusy, kind: "something else" }))).toBe("rate_limit");
  });

  it.each([
    [[serviceBusy, permissionDenied], "authorization"],
    [[permissionDenied, notAuthenticated], "authentication"],
    [[mustNotBeBlank, serviceBusy], "rate_limit"],
  ])("names the same kind for %j in either order: %s", (codes, kind) => {
    const params = codes.map((error) => ({ error }));

    expect(interactorFailureKind(failure(...params))).toBe(kind);
    expect(interactorFailureKind(failure(...params.toReversed()))).toBe(kind);
  });

  it("calls an issue of the validator itself a validation failure", () => {
    const { error } = z.object({ name: z.string() }).safeParse({ name: 1 });

    expect(error && interactorFailureKind(error)).toBe("validation");
    expect(error && interactorFailureCodes(error)).toEqual([]);
  });
});

describe("another try", () => {
  it("is worth it when every code says so", () => {
    expect(isRetryableFailure(failure({ error: serviceBusy }, { error: serviceBusy }))).toBe(true);
    expect(isRetryableFailure(failure({ error: serviceBusy }, { error: permissionDenied }))).toBe(false);
    expect(isRetryableFailure(failure({}))).toBe(false);
  });
});

describe("a failure on its way to a client", () => {
  it("carries its kind, its code and a path that can be written down", () => {
    const { issues } = createZodError("message", ["rows", 2], { error: serviceBusy, limit: 3 });
    const serialized = serializeInteractorFailure(
      new z.ZodError([...issues, { code: "custom", message: "second", path: [Symbol("field"), "name"] }]),
    );

    expect(serialized).toEqual({
      kind: "rate_limit",
      retryable: true,
      issues: [
        { code: "custom", customCode: serviceBusy, message: "message", path: ["rows", 2] },
        { code: "custom", message: "second", path: ["field", "name"] },
      ],
    });
    expect(SerializedInteractorFailureSchema.parse(JSON.parse(JSON.stringify(serialized)))).toEqual(serialized);
  });

  it("carries the kind it is given instead of its own", () => {
    expect(serializeInteractorFailure(failure({ error: permissionDenied }), "not_found").kind).toBe("not_found");
  });
});
