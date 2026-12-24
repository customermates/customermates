import type { z } from "zod";

import { describe, expect, it } from "vitest";

import { acceptedCheckbox, nonBlankText, singleLine, singleLineText } from "../field-schemas";
import { CustomErrorCode } from "../validation.types";

function problemsOf(schema: z.ZodType, input: unknown) {
  const { error } = schema.safeParse(input);
  return (error?.issues ?? []).map((issue) => (issue.code === "custom" ? issue.params?.error : issue.code));
}

describe("nonBlankText", () => {
  it("keeps the text as it was typed", () => {
    expect(nonBlankText(20).parse(" First line\n second ")).toBe(" First line\n second ");
  });

  it.each<[string, unknown[]]>([
    ["", [CustomErrorCode.mustNotBeBlank]],
    [" \n\t ", [CustomErrorCode.mustNotBeBlank]],
    ["a\u0000b", [CustomErrorCode.mustNotContainNullChars]],
    ["a".repeat(21), ["too_big"]],
  ])("refuses %j", (value, problems) => {
    expect(problemsOf(nonBlankText(20), value)).toEqual(problems);
  });
});

describe.each([
  { name: "singleLine", schema: singleLine(15) },
  { name: "singleLineText", schema: singleLineText(15) },
])("$name", ({ schema }) => {
  it("accepts one line and drops the spaces around it", () => {
    expect(schema.parse("  Erika Beispiel ")).toBe("Erika Beispiel");
    expect(schema.parse("Ünal O’Brien 🙂")).toBe("Ünal O’Brien 🙂");
  });

  it("takes a tab copied out of a table for a space", () => {
    expect(schema.parse("\tErika\tB\t")).toBe("Erika B");
  });

  it.each(["Erika\nBeispiel", "Erika\r\nBeispiel", "Erika\u2028Beispiel", "Erika\u0000", "Erika Beispielfrau"])(
    "refuses %j",
    (value) => {
      expect(schema.safeParse(value).success).toBe(false);
    },
  );
});

describe("an empty line", () => {
  it.each(["", "   ", "\t"])(
    "is fine where the line may be left out, and too short where it is needed: %j",
    (value) => {
      expect(singleLine(15).parse(value)).toBe("");
      expect(problemsOf(singleLineText(15), value)).toEqual(["too_small"]);
    },
  );
});

describe("acceptedCheckbox", () => {
  it("asks for the tick with the text of the page", () => {
    const schema = acceptedCheckbox(CustomErrorCode.mustNotBeBlank);

    expect(schema.parse(true)).toBe(true);
    expect(problemsOf(schema, false)).toEqual([CustomErrorCode.mustNotBeBlank]);
    expect(problemsOf(schema, undefined)).toEqual(["invalid_type"]);
  });
});
