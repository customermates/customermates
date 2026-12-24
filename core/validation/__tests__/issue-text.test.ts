import { describe, expect, it } from "vitest";
import { z } from "zod";

import { issueText } from "../issue-text";

const CHOICE = z.enum(["one", "many"]);
const BLANK = "Common.errors.mustNotBeBlank";

const keyWithValues = (key: string, values: Record<string, number> = {}) =>
  [key, ...Object.entries(values).flat()].join(" ");

function textsOf(schema: z.ZodType, input: unknown) {
  const texts: (string | undefined)[] = [];
  schema.safeParse(input, {
    error: (issue) => {
      texts.push(issueText(issue, keyWithValues));
      return "";
    },
  });
  return texts;
}

describe("issueText", () => {
  it.each<{ name: string; schema: z.ZodType; input: unknown; text: string }>([
    { name: "a short text", schema: z.string().min(10), input: "Hello", text: "Validation.textTooShort min 10" },
    { name: "a long text", schema: z.string().max(3), input: "Hello", text: "Validation.textTooLong max 3" },
    { name: "a text one short", schema: z.string().length(5), input: "1234", text: "Validation.textLength length 5" },
    { name: "a text one over", schema: z.string().length(5), input: "123456", text: "Validation.textLength length 5" },
    { name: "a small number", schema: z.number().min(2), input: 1, text: "Validation.numberTooSmall min 2" },
    { name: "a large number", schema: z.number().max(30), input: 31, text: "Validation.numberTooLarge max 30" },
    { name: "an excluded lower end", schema: z.number().gt(0), input: 0, text: "Validation.numberNotAbove min 0" },
    { name: "an excluded upper end", schema: z.number().lt(9), input: 9, text: "Validation.numberNotBelow max 9" },
    { name: "decimal places", schema: z.number().int(), input: 2.5, text: "Validation.wholeNumberExpected" },
    { name: "a short list", schema: z.array(z.string()).min(1), input: [], text: "Validation.tooFewEntries min 1" },
    {
      name: "a long set",
      schema: z.set(z.string()).max(1),
      input: new Set(["a", "b"]),
      text: "Validation.tooManyEntries max 1",
    },
    { name: "no mail address", schema: z.email(), input: "erika", text: "Common.errors.invalidEmail" },
    { name: "no web address", schema: z.url(), input: "://", text: "Common.errors.invalidUrl" },
  ])("names what is wrong with $name", ({ schema, input, text }) => {
    expect(textsOf(schema, input)).toEqual([text]);
  });

  it.each<{ name: string; schema: z.ZodType; input: unknown }>([
    { name: "an empty text", schema: z.string().min(10), input: "" },
    { name: "an empty text of a fixed length", schema: z.string().length(5), input: "" },
    { name: "an empty id", schema: z.uuid(), input: "" },
    { name: "an emptied number", schema: z.number(), input: Number.NaN },
    { name: "an emptied choice", schema: CHOICE, input: "" },
    { name: "a choice nobody made", schema: CHOICE, input: null },
    { name: "a missing text", schema: z.string(), input: undefined },
    { name: "a missing number", schema: z.number().int(), input: null },
    { name: "a missing date", schema: z.date(), input: undefined },
  ])("calls $name blank", ({ schema, input }) => {
    expect(textsOf(schema, input)).toEqual([BLANK]);
  });

  it.each<{ name: string; schema: z.ZodType; input: unknown }>([
    { name: "a choice that was left out", schema: CHOICE, input: undefined },
    { name: "a list that was left out", schema: z.array(z.string()), input: undefined },
    { name: "an object that was left out", schema: z.object({ id: z.string() }), input: undefined },
    { name: "a yes or no that was left out", schema: z.boolean(), input: undefined },
    { name: "another type", schema: z.string(), input: 12 },
    { name: "another spelling", schema: z.string().regex(/^\d$/u), input: "a" },
    { name: "an early date", schema: z.date().min(new Date(1)), input: new Date(0) },
    { name: "a late date", schema: z.date().max(new Date(0)), input: new Date(1) },
  ])("leaves the words for $name to the project", ({ schema, input }) => {
    expect(textsOf(schema, input)).toEqual([undefined]);
  });
});
