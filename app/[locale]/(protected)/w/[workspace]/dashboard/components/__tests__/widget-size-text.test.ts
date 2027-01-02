import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import french from "@/i18n/locales/fr.json";

describe("the size of a widget after a step from its menu", () => {
  it.each([
    [1, "largeur 1 sur 12 colonnes"],
    [5, "largeur 5 sur 12 colonnes"],
  ])("is right in French at a width of %i", (width, words) => {
    const t = createTranslator({ locale: "fr", messages: french });
    expect(t("Dashboard.widgetGrid.size", { name: "Ventes", width, columns: 12, height: 2 })).toContain(words);
  });
});
