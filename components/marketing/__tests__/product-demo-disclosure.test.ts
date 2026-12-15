import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { solutionDataLocaleForUiLocale } from "@/core/solutions/solution-catalog";

const source = readFileSync(new URL("../product-demo.tsx", import.meta.url), "utf8");

const SAMPLE_DATA_IN_ENGLISH_PHRASE = {
  es: "en inglés",
  pt: "em inglês",
  pl: "w języku angielskim",
  nl: "Engelstalige",
  fr: "en anglais",
  it: "in inglese",
} as const;

describe("the live demo's disclosure", () => {
  it.each(Object.entries(SAMPLE_DATA_IN_ENGLISH_PHRASE))(
    "says the %s demo data is English only when that locale shows the English demo workspace",
    (locale, phrase) => {
      const showsEnglishData = solutionDataLocaleForUiLocale(locale) === "en";
      expect(source.includes(phrase)).toBe(showsEnglishData);
    },
  );
});
