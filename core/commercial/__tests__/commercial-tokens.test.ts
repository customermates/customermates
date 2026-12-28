import { describe, expect, it } from "vitest";

import { contentLocaleFromPath, resolveCommercialTokens, resolveCommercialTokensDeep } from "../commercial-tokens";

describe("commercial content tokens", () => {
  it("resolves catalog prices, seat totals, trial days, and allowances in English", () => {
    expect(resolveCommercialTokens("[[commercial.price.starter.monthly]]", "en")).toBe("€12");
    expect(resolveCommercialTokens("[[commercial.price.pro.monthly.seats.5]]", "en")).toBe("€145");
    expect(resolveCommercialTokens("[[commercial.price.starter.monthly.seats.15.months.12]]", "en")).toBe("€2,160");
    expect(resolveCommercialTokens("[[commercial.trial.days]]", "en")).toBe("14");
    expect(resolveCommercialTokens("[[commercial.limit.free.maxRecords]]", "en")).toBe("250");
    expect(resolveCommercialTokens("[[commercial.limit.free.fileStorageBytes]]", "en")).toBe("100 MB");
    expect(resolveCommercialTokens("[[commercial.workspaces.creationLimit]]", "en")).toBe("20");
    expect(resolveCommercialTokens("[[commercial.entitlement.business.includedAccountsPerUser]]", "en")).toBe("3");
    expect(resolveCommercialTokens("[[commercial.entitlement.starter.includedRoutinesPerUser]]", "en")).toBe("1");
    expect(resolveCommercialTokens("[[commercial.entitlement.pro.includedRoutinesPerUser]]", "en")).toBe("5");
    expect(resolveCommercialTokens("[[commercial.entitlement.business.includedRoutinesPerUser]]", "en")).toBe(
      "unlimited",
    );
    expect(resolveCommercialTokens("[[commercial.entitlement.enterprise.includedAccountsPerUser]]", "en")).toBe(
      "unlimited",
    );
  });

  it("resolves the automation and form allowances through the regular entitlement tokens", () => {
    expect(resolveCommercialTokens("[[commercial.entitlement.free.activeAutomationRules]]", "en")).toBe("3");
    expect(resolveCommercialTokens("[[commercial.entitlement.starter.activeAutomationRules]]", "en")).toBe("20");
    expect(resolveCommercialTokens("[[commercial.entitlement.pro.activeAutomationRules]]", "en")).toBe("unlimited");
    expect(resolveCommercialTokens("[[commercial.entitlement.free.formSubmissionsPerMonth]]", "en")).toBe("50");
    expect(resolveCommercialTokens("[[commercial.entitlement.starter.formSubmissionsPerMonth]]", "de")).toBe(
      "unbegrenzt",
    );
    expect(() => resolveCommercialTokens("[[commercial.entitlement.free.activeRules]]", "en")).toThrow("Invalid");
    expect(() => resolveCommercialTokens("[[commercial.form.free.submissionsPerMonth]]", "en")).toThrow("Unknown");
    expect(() => resolveCommercialTokens("[[commercial.entitlement.free.formBadge]]", "en")).toThrow("Invalid");
  });

  it("resolves the file storage each active user adds per plan", () => {
    expect(resolveCommercialTokens("[[commercial.storage.starter]]", "en")).toBe("1 GB");
    expect(resolveCommercialTokens("[[commercial.storage.pro]]", "en")).toBe("5 GB");
    expect(resolveCommercialTokens("[[commercial.storage.business]]", "de")).toBe("20 GB");
    expect(resolveCommercialTokens("[[commercial.storage.enterprise]]", "en")).toBe("custom");
    expect(resolveCommercialTokens("[[commercial.storage.enterprise]]", "de")).toBe("individuell");
    expect(() => resolveCommercialTokens("[[commercial.storage.team]]", "en")).toThrow("Invalid");
    expect(() => resolveCommercialTokens("[[commercial.storage.pro.extra]]", "en")).toThrow("Invalid");
  });

  it("localizes amounts and unlimited allowances in German", () => {
    expect(resolveCommercialTokens("[[commercial.price.pro.monthly]]", "de")).toMatch(/^29(?:\u00a0| )€$/);
    expect(resolveCommercialTokens("[[commercial.entitlement.enterprise.includedAccountsPerUser]]", "de")).toBe(
      "unbegrenzt",
    );
  });

  it.each([
    ["de", "unbegrenzt", "individuell"],
    ["en", "unlimited", "custom"],
    ["fr", "illimité", "sur mesure"],
    ["it", "illimitato", "personalizzato"],
    ["es", "ilimitado", "personalizado"],
    ["pt", "ilimitado", "personalizado"],
    ["pl", "bez limitu", "indywidualny"],
    ["nl", "onbeperkt", "op maat"],
  ])("labels unlimited and contract allowances in %s", (locale, unlimited, contract) => {
    expect(resolveCommercialTokens("[[commercial.entitlement.enterprise.includedAccountsPerUser]]", locale)).toBe(
      unlimited,
    );
    expect(resolveCommercialTokens("[[commercial.storage.free]]", locale)).toBe(unlimited);
    expect(resolveCommercialTokens("[[commercial.storage.enterprise]]", `${locale}-XX`)).toBe(contract);
  });

  it("falls back to English labels for a locale without marketing pages", () => {
    expect(resolveCommercialTokens("[[commercial.storage.enterprise]]", "ja")).toBe("custom");
  });

  it("resolves nested frontmatter values without mutating non-string fields", () => {
    const publishedAt = new Date("2026-02-12T00:00:00.000Z");
    expect(
      resolveCommercialTokensDeep(
        {
          description: "From [[commercial.price.starter.monthly]]",
          enabled: true,
          publishedAt,
          rows: ["[[commercial.trial.days]]"],
        },
        "en",
      ),
    ).toEqual({
      description: "From €12",
      enabled: true,
      publishedAt,
      rows: ["14"],
    });
  });

  it("rejects unsupported annual, unknown, malformed, and unlocalized tokens", () => {
    expect(() => resolveCommercialTokens("[[commercial.price.pro.annual]]", "en")).toThrow("unavailable");
    expect(() => resolveCommercialTokens("[[commercial.price.pro.weekly]]", "en")).toThrow("Invalid");
    expect(() => resolveCommercialTokens("[[commercial.price.pro.monthly.extra]]", "en")).toThrow("Invalid");
    expect(() => resolveCommercialTokens("[[commercial.price.pro.monthly.seats.5.extra]]", "en")).toThrow("Invalid");
    expect(() => resolveCommercialTokens("[[commercial.price.pro.monthly.seats.5.years.1]]", "en")).toThrow("Invalid");
    expect(() => resolveCommercialTokens("[[commercial.price.pro.monthly.seats.5.months.1.extra]]", "en")).toThrow(
      "Invalid",
    );
    expect(() => resolveCommercialTokens("[[commercial.unknown.value]]", "en")).toThrow("Unknown");
    expect(() => resolveCommercialTokens("[[commercial.entitlement.pro.includedAccountsPerUser.extra]]", "en")).toThrow(
      "Invalid",
    );
    expect(() => resolveCommercialTokens("[[commercial.price.pro.monthly", "en")).toThrow("Malformed");
    expect(() => contentLocaleFromPath("content/pricing/ja/pricing.mdx")).toThrow("Cannot resolve");
  });

  it("derives the content locale from localized source paths", () => {
    expect(contentLocaleFromPath("content/for-pages/en/example.mdx")).toBe("en");
    expect(contentLocaleFromPath("content/for-pages/de/example.mdx")).toBe("de");
    expect(contentLocaleFromPath("content/pricing/fr/pricing.mdx")).toBe("fr");
  });

  it("resolves French marketing tokens with French formatting", () => {
    expect(resolveCommercialTokens("[[commercial.price.starter.monthly]]", "fr")).toMatch(/^12\s?€$/u);
    expect(resolveCommercialTokens("[[commercial.entitlement.max.includedRoutinesPerUser]]", "fr")).toBe("illimité");
    expect(resolveCommercialTokens("[[commercial.limit.free.fileStorageBytes]]", "fr")).toBe("100 Mo");
    expect(resolveCommercialTokens("[[commercial.storage.pro]]", "fr")).toBe("5 Go");
  });
});
