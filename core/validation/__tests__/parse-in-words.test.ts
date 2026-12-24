import { describe, expect, it } from "vitest";
import { z } from "zod";

import { parseInWords } from "../parse-in-words";
import { getTranslator } from "@/i18n/get-translator";

const NumberFormatSchema = z.object({ decimalPlaces: z.number().int().max(30) });

describe("parseInWords", () => {
  it.each([
    { locale: "en", decimalPlaces: 31, words: "Enter 30 or less." },
    { locale: "de", decimalPlaces: 31, words: "Gib höchstens 30 ein." },
    { locale: "de", decimalPlaces: 2.5, words: "Gib eine ganze Zahl ein." },
  ] as const)(
    "answers $decimalPlaces in the language of the page: $words",
    async ({ locale, decimalPlaces, words }) => {
      const parsed = parseInWords(NumberFormatSchema, { decimalPlaces }, await getTranslator(locale));

      expect(parsed.error?.issues).toEqual([expect.objectContaining({ path: ["decimalPlaces"], message: words })]);
    },
  );

  it("returns what the schema returns", async () => {
    const parsed = parseInWords(z.object({ name: z.string().trim() }), { name: " Lead " }, await getTranslator("en"));

    expect(parsed).toEqual({ success: true, data: { name: "Lead" } });
  });

  it("has a sentence of ours for what no other one fits", async () => {
    const parsed = parseInWords(z.string().regex(/^[A-Z]{3}$/), "euro", await getTranslator("de"));

    expect(parsed.error?.issues[0]?.message).toBe("Dieser Wert passt nicht zum Typ des Felds.");
  });

  it("leaves a schema its own words", async () => {
    const schema = z.string().min(1, { error: "Name the field" });

    expect(parseInWords(schema, "", await getTranslator("de")).error?.issues[0]?.message).toBe("Name the field");
  });
});
