import { describe, expect, it } from "vitest";

import { VisitorStore } from "../visitor.store";

describe("VisitorStore", () => {
  it("starts with the mode and the language of the page", () => {
    const store = new VisitorStore("cloud", "de");

    expect(store.appMode).toBe("cloud");
    expect(store.localeStore.locale).toBe("de");
  });

  it.each([
    ["en", "en-US"],
    ["de", "de-DE"],
    ["pt", "pt-BR"],
  ] as const)("formats a page in %s the way that language does", (locale, tag) => {
    expect(new VisitorStore("cloud", locale).asRootStore.intlStore.formattingLocale).toBe(tag);
  });
});
