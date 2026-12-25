import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import de from "@/i18n/locales/de.json";
import fr from "@/i18n/locales/fr.json";
import it_ from "@/i18n/locales/it.json";

describe("planner quarter label", () => {
  it.each([
    ["fr", fr, "T4 · 2026", "T1 · 2027"],
    ["de", de, "4. Quartal 2026", "1. Quartal 2027"],
    ["it", it_, "4º trimestre · 2026", "1º trimestre · 2027"],
  ] as const)("is right in %s for the last quarter of 2026 and the first of 2027", (locale, messages, last, first) => {
    const t = createTranslator({ locale, messages, namespace: "Planner" });
    expect(t("quarterLabel", { number: 4, year: 2026 })).toBe(last);
    expect(t("quarterLabel", { number: 1, year: 2027 })).toBe(first);
  });
});
