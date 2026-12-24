import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { CustomErrorCode } from "../validation.types";
import { zodParseContext } from "../zod-parse-context";

const CODE = CustomErrorCode.mustNotBeBlank;

function translator(ownText: unknown = "Own text") {
  return Object.assign(
    vi.fn((key: string) => key),
    { raw: vi.fn((key: string) => (key === `Common.errors.${CODE}` ? ownText : undefined)) },
  );
}

const refuse = (params: Record<string, unknown>) =>
  z.string().superRefine((_value, ctx) => ctx.addIssue({ code: "custom", params }));

const messageOf = (schema: z.ZodType, input: unknown, ...context: Parameters<typeof zodParseContext>) =>
  schema.safeParse(input, zodParseContext(...context)).error?.issues[0].message;

describe("the text of an error code", () => {
  it("names the values of the check", () => {
    const schema = refuse({ error: CODE, fields: ["name", "US$$ $& price"] });

    expect(messageOf(schema, "", translator("Fill in {fields}."))).toBe("Fill in name, US$$ $& price.");
  });

  it("is read only when a check fails", () => {
    const t = translator();
    const context = zodParseContext(t);

    expect(z.string().safeParse("fine", context).success).toBe(true);
    expect(t.raw).not.toHaveBeenCalled();
  });

  it.each([
    ["no code", {}, "Own text", /undefined/],
    ["an unknown code", { error: "madeUp" }, "Own text", /madeUp/],
    ["a code without a text", { error: CODE }, undefined, /mustNotBeBlank/],
  ])("stops at %s, which only a mistake in the code can cause", (_name, params, text, problem) => {
    expect(() => messageOf(refuse(params), "", Object.assign(vi.fn(), { raw: () => text }))).toThrow(problem);
  });
});

describe("the order of the sentences", () => {
  const other = vi.fn(() => "Another text");

  it("takes a sentence of ours before the other one", () => {
    expect(messageOf(z.string().min(1), "", translator(), other)).toBe("Common.errors.mustNotBeBlank");
    expect(other).not.toHaveBeenCalled();
  });

  it("asks for another text where we have none, and leaves the rest to the validator", () => {
    expect(messageOf(z.string().regex(/^a$/u), "b", translator(), other)).toBe("Another text");
    expect(messageOf(z.string().regex(/^a$/u), "b", translator())).toMatch(/^Invalid string/u);
  });

  it("leaves a schema its own words", () => {
    expect(messageOf(z.string().min(1, { error: "Name the field" }), "", translator(), other)).toBe("Name the field");
  });
});
