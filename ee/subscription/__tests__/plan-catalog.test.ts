import { describe, expect, it } from "vitest";

import {
  BILLING_CADENCES,
  CLOUD_TRIAL,
  COMMERCIAL_OFFERS,
  FREE_PLAN_UPGRADE_PLAN,
  FREE_PLAN_USAGE_LIMITS,
  formatCommercialAmount,
  getCommercialOffer,
  getPlanDefinition,
  CLOUD_TRIAL_HOSTED_AI_CREDITS_PER_ACTIVE_USER,
  CLOUD_TRIAL_HOSTED_AI_USAGE_MULTIPLIER,
  HOSTED_AI_BASE_CREDITS_PER_ACTIVE_USER,
  PLAN_IDS,
  PURCHASABLE_PLAN_IDS,
  TEAM_PLAN_ID,
  totalPriceAmountMinor,
} from "@/core/commercial/plan-catalog";

describe("commercial plan catalog", () => {
  it("defines every product plan exactly once and keeps Enterprise sales-led", () => {
    expect(PLAN_IDS).toEqual(["free", "starter", "pro", "business", "max", "enterprise"]);
    expect(PLAN_IDS.map((plan) => getPlanDefinition(plan).plan)).toEqual(PLAN_IDS);
    expect(getPlanDefinition("enterprise")).toMatchObject({
      availability: "sales-led",
      offers: {},
    });
  });

  it("owns the exact currently purchasable monthly EUR invoice amounts", () => {
    expect(COMMERCIAL_OFFERS.map((offer) => [offer.id, offer.unitPriceMinor])).toEqual([
      ["starter:monthly", 1_200],
      ["pro:monthly", 2_900],
      ["business:monthly", 6_900],
      ["max:monthly", 14_900],
    ]);
    for (const offer of COMMERCIAL_OFFERS) {
      expect(Number.isSafeInteger(offer.unitPriceMinor)).toBe(true);
      expect(offer).toMatchObject({
        currency: "EUR",
        cadence: "monthly",
        billingModel: "per-seat",
      });
    }
  });

  it("does not fabricate an annual offer", () => {
    expect(BILLING_CADENCES).toContain("annual");
    for (const plan of PLAN_IDS) expect(getCommercialOffer(plan, "annual")).toBeNull();
  });

  it("owns the app trial and public entitlement values", () => {
    expect(CLOUD_TRIAL).toEqual({
      plan: "pro",
      days: 14,
      owner: "application",
      providerTrialDays: 0,
    });
    expect(getPlanDefinition("starter").entitlements).toEqual({
      agentChat: true,
      agentChatAdvanced: false,
      agentOwnKey: true,
      messaging: false,
      includedAccountsPerUser: 0,
      includedRoutinesPerUser: 1,
      sharedAccounts: false,
      hostedAiUsageMultiplier: 1,
      hostedAiCreditsPerActiveUser: 100,
      fileStorageBytesPerActiveUser: 1024 ** 3,
      webhooks: true,
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
      activeAutomationRules: 20,
      usageLimits: null,
    });
    expect(getPlanDefinition("max").entitlements).toEqual({
      agentChat: true,
      agentChatAdvanced: true,
      agentOwnKey: true,
      messaging: true,
      includedAccountsPerUser: 10,
      includedRoutinesPerUser: "unlimited",
      sharedAccounts: true,
      hostedAiUsageMultiplier: 20,
      hostedAiCreditsPerActiveUser: 2_000,
      fileStorageBytesPerActiveUser: 50 * 1024 ** 3,
      webhooks: true,
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
      activeAutomationRules: "unlimited",
      usageLimits: null,
    });
    expect(getPlanDefinition("pro").entitlements.includedAccountsPerUser).toBe(1);
    expect(getPlanDefinition("business").entitlements.includedAccountsPerUser).toBe(3);
    expect(getPlanDefinition("enterprise").entitlements.includedAccountsPerUser).toBe("unlimited");
    expect(getPlanDefinition("pro").entitlements.includedRoutinesPerUser).toBe(5);
    expect(getPlanDefinition("business").entitlements.includedRoutinesPerUser).toBe("unlimited");
    expect(getPlanDefinition("enterprise").entitlements.includedRoutinesPerUser).toBe("unlimited");
    expect(getPlanDefinition("pro").entitlements.hostedAiCreditsPerActiveUser).toBe(300);
    expect(getPlanDefinition("business").entitlements.hostedAiCreditsPerActiveUser).toBe(1_000);
    expect(getPlanDefinition("enterprise").entitlements.hostedAiCreditsPerActiveUser).toBe("contract");
    expect(getPlanDefinition("pro").entitlements.fileStorageBytesPerActiveUser).toBe(5 * 1024 ** 3);
    expect(getPlanDefinition("business").entitlements.fileStorageBytesPerActiveUser).toBe(20 * 1024 ** 3);
    expect(getPlanDefinition("enterprise").entitlements.fileStorageBytesPerActiveUser).toBe("contract");
  });

  it("owns the form and automation allowances: Free is capped and badged, Starter caps automations, Pro and up are open", () => {
    const allowances = PLAN_IDS.map((plan) => {
      const { formSubmissionsPerMonth, formBadge, activeAutomationRules } = getPlanDefinition(plan).entitlements;
      return [plan, formSubmissionsPerMonth, formBadge, activeAutomationRules];
    });

    expect(allowances).toEqual([
      ["free", 50, true, 3],
      ["starter", "unlimited", false, 20],
      ["pro", "unlimited", false, "unlimited"],
      ["business", "unlimited", false, "unlimited"],
      ["max", "unlimited", false, "unlimited"],
      ["enterprise", "unlimited", false, "unlimited"],
    ]);
  });

  it("lets every paid plan run agents on the workspace's own provider key and keeps Free off it", () => {
    expect(PLAN_IDS.map((plan) => [plan, getPlanDefinition(plan).entitlements.agentOwnKey])).toEqual([
      ["free", false],
      ["starter", true],
      ["pro", true],
      ["business", true],
      ["max", true],
      ["enterprise", true],
    ]);
  });

  it("owns the owner-approved Free plan: not purchasable, no paid features, per-workspace limits", () => {
    expect(PURCHASABLE_PLAN_IDS).not.toContain("free");
    expect(getCommercialOffer("free", "monthly")).toBeNull();
    expect(getPlanDefinition("free")).toMatchObject({ availability: "free", offers: {} });
    expect(getPlanDefinition("free").entitlements).toEqual({
      agentChat: false,
      agentChatAdvanced: false,
      agentOwnKey: false,
      messaging: false,
      includedAccountsPerUser: 0,
      includedRoutinesPerUser: 0,
      sharedAccounts: false,
      hostedAiUsageMultiplier: null,
      hostedAiCreditsPerActiveUser: null,
      fileStorageBytesPerActiveUser: null,
      webhooks: false,
      formSubmissionsPerMonth: 50,
      formBadge: true,
      activeAutomationRules: 3,
      usageLimits: {
        maxMembers: 1,
        maxRecords: 250,
        fileStorageBytes: 100 * 1024 ** 2,
        apiRequestsPerMinute: 30,
        apiRequestsPerDay: 200,
      },
    });
    expect(FREE_PLAN_USAGE_LIMITS).toBe(getPlanDefinition("free").entitlements.usageLimits);
    expect(FREE_PLAN_UPGRADE_PLAN).toBe("starter");
    for (const plan of PURCHASABLE_PLAN_IDS) {
      expect(getPlanDefinition(plan).entitlements.usageLimits).toBeNull();
      expect(getPlanDefinition(plan).entitlements.webhooks).toBe(true);
    }
  });

  it("derives every self-serve allowance from the one base and the plan multiplier", () => {
    expect(HOSTED_AI_BASE_CREDITS_PER_ACTIVE_USER).toBe(100);
    expect(
      PURCHASABLE_PLAN_IDS.map((plan) => [
        plan,
        getPlanDefinition(plan).entitlements.hostedAiUsageMultiplier,
        getPlanDefinition(plan).entitlements.hostedAiCreditsPerActiveUser,
      ]),
    ).toEqual([
      ["starter", 1, 100],
      ["pro", 3, 300],
      ["business", 10, 1_000],
      ["max", 20, 2_000],
    ]);
    expect(getPlanDefinition("enterprise").entitlements.hostedAiUsageMultiplier).toBe("contract");
    expect(CLOUD_TRIAL_HOSTED_AI_USAGE_MULTIPLIER).toBe(3);
    expect(CLOUD_TRIAL_HOSTED_AI_CREDITS_PER_ACTIVE_USER).toBe(300);
  });

  it("keeps Max a self-serve per-seat offer above Business and below sales-led Enterprise", () => {
    expect(PURCHASABLE_PLAN_IDS).toEqual(["starter", "pro", "business", "max"]);
    expect(getCommercialOffer("max", "monthly")).toEqual({
      id: "max:monthly",
      plan: "max",
      cadence: "monthly",
      currency: "EUR",
      unitPriceMinor: 14_900,
      intervalUnit: "month",
      intervalQuantity: 1,
      billingModel: "per-seat",
    });
    expect(getPlanDefinition("max").availability).toBe("self-serve");
    expect(TEAM_PLAN_ID).toBe("business");
  });

  it("formats and totals integer minor-unit amounts at the presentation boundary", () => {
    const offer = COMMERCIAL_OFFERS[1];
    expect(totalPriceAmountMinor(offer, 5)).toBe(14_500);
    expect(formatCommercialAmount(offer.unitPriceMinor, "en", offer.currency)).toBe("€29");
    expect(formatCommercialAmount(offer.unitPriceMinor, "de", offer.currency)).toMatch(/^29(?:\u00a0| )€$/);
    expect(() => totalPriceAmountMinor(offer, 0)).toThrow("positive integer");
  });
});
