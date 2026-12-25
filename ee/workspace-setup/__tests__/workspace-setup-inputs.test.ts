import { describe, expect, it } from "vitest";

import { setupCompanySettings, setupDataChoice } from "../workspace-setup-inputs";

const answer = (value: string) => ({
  source: "user" as const,
  confidence: 1,
  value: { format: "singleChoice" as const, value },
});

describe("company settings from the company answers", () => {
  it("maps the confirmed language onto the formatting settings and never stores a country", () => {
    expect(setupCompanySettings({ country: answer("CH"), language: answer("fr") })).toEqual({ formattingLocale: "fr" });
    expect(setupCompanySettings({ country: answer("XX"), language: answer("pt") })).toEqual({ formattingLocale: "pt" });
    expect(setupCompanySettings({ country: answer("XX"), language: answer("pl") })).toEqual({ formattingLocale: "pl" });
    expect(setupCompanySettings({ country: answer("XX"), language: answer("nl") })).toEqual({ formattingLocale: "nl" });
    expect(setupCompanySettings({ country: answer("XX"), language: answer("ja") })).toEqual({});
    expect(setupCompanySettings({})).toEqual({});
  });
});

describe("what the workspace starts with", () => {
  it.each(["sampleData", "ownList", "empty"])("reads %s from the answer", (choice) => {
    expect(setupDataChoice({ existingData: answer(choice) })).toBe(choice);
  });

  it("starts with example records when nothing was answered", () => {
    expect(setupDataChoice({})).toBe("sampleData");
  });
});
