import { describe, expect, it, vi } from "vitest";

vi.mock("../failure-translator", async () => {
  const { createTranslator } = await import("next-intl");
  const { CustomErrorCode } = await import("../validation.types");
  const messages = {
    [CustomErrorCode.permissionDenied]: "Not allowed.",
    [CustomErrorCode.mustNotBeBlank]: "{field} is empty. Give {field} a value.",
    [CustomErrorCode.serviceBusy]: "{count, plural, one {One person waits} other {# people wait}} for {place}.",
  };
  return { failureTranslator: () => Promise.resolve(createTranslator({ locale: "en", messages })) };
});

import {
  fail,
  failAuthentication,
  failAuthorization,
  failConflict,
  failNotFound,
  failRateLimit,
  failUnavailable,
} from "../interactor-failure-server";
import { interactorFailureKind } from "../interactor-outcome";
import { CustomErrorCode } from "../validation.types";

const { mustNotBeBlank, permissionDenied, serviceBusy } = CustomErrorCode;

describe("a failure", () => {
  it.each([
    [failAuthentication, "authentication"],
    [failAuthorization, "authorization"],
    [failNotFound, "not_found"],
    [failConflict, "conflict"],
    [failRateLimit, "rate_limit"],
    [failUnavailable, "unavailable"],
  ])("made with $name has the kind %s, whatever its code says", async (make, kind) => {
    const { ok, error } = await make(mustNotBeBlank);

    expect(ok).toBe(false);
    expect(interactorFailureKind(error)).toBe(kind);
  });

  it("takes its kind from the code when nobody names one", async () => {
    expect(interactorFailureKind((await fail(permissionDenied)).error)).toBe("authorization");
    expect(interactorFailureKind((await fail(mustNotBeBlank)).error)).toBe("validation");
  });

  it("says in words what is wrong and keeps the values beside them", async () => {
    const { error } = await failConflict(mustNotBeBlank, ["fields", 0], { field: "Name" });

    expect(error.issues).toEqual([
      {
        code: "custom",
        path: ["fields", 0],
        message: "Name is empty. Give Name a value.",
        params: { error: mustNotBeBlank, field: "Name", kind: "conflict" },
      },
    ]);
  });

  it.each(["US$$ $& price", "{place}"])("repeats the value %s as it is", async (field) => {
    const { error } = await fail(mustNotBeBlank, [], { field, place: "a table" });

    expect(error.issues[0]?.message).toBe(`${field} is empty. Give ${field} a value.`);
  });

  it.each([
    [1, "One person waits for a table."],
    [3, "3 people wait for a table."],
  ])("counts %i in the right form", async (count, message) => {
    const { error } = await fail(serviceBusy, [], { count, place: "a table" });

    expect(error.issues[0]?.message).toBe(message);
  });
});
