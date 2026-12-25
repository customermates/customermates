import { describe, expect, it } from "vitest";

import { EMPTY_PLAN_FIT_USAGE } from "@/core/commercial/plan-fit";

import { planCardDismissedCookieName, planCardFor, trialCardVisible } from "../plan-card";

const TRIAL = {
  status: "trial" as const,
  hasActiveSubscription: false,
  checkout: "none" as const,
  onFreePlan: false,
};

describe("trial card visibility", () => {
  const visible = {
    appMode: "cloud" as const,
    restricted: false,
    subscription: TRIAL,
    trialDaysLeft: 5,
    onBillingPage: false,
    canOpenBilling: true,
  };

  it("shows during an in-app cloud trial to members who can open billing", () => {
    expect(trialCardVisible(visible)).toBe(true);
  });

  it.each([
    ["self-hosted", { appMode: "self-hosted" as const }],
    ["the demo", { appMode: "demo" as const }],
    ["a restricted account", { restricted: true }],
    ["a paid workspace", { subscription: { ...visible.subscription, status: "active" as const } }],
    ["a live provider subscription", { subscription: { ...visible.subscription, hasActiveSubscription: true } }],
    [
      "an ended trial, which shows the Free card instead",
      { subscription: { ...visible.subscription, onFreePlan: true } },
    ],
    ["a pending checkout", { subscription: { ...visible.subscription, checkout: "pending" as const } }],
    ["an unknown trial end", { trialDaysLeft: null }],
    ["the billing page", { onBillingPage: true }],
    ["members without billing access", { canOpenBilling: false }],
    ["a missing subscription", { subscription: null }],
  ])("stays hidden for %s", (_, override) => {
    expect(trialCardVisible({ ...visible, ...override })).toBe(false);
  });
});

describe("plan card of a workspace", () => {
  const endOfTrial = { appMode: "cloud" as const, subscription: TRIAL, trialDaysLeft: 4, canOpenBilling: true };
  const onFree = { ...endOfTrial, subscription: { ...TRIAL, onFreePlan: true }, trialDaysLeft: 0 };

  it("counts down the last four days of the trial", () => {
    expect(planCardFor(endOfTrial)).toEqual({ kind: "trial", daysLeft: 4, fit: null });
    expect(planCardFor({ ...endOfTrial, trialDaysLeft: 5 })).toBeNull();
  });

  it("offers the upgrade once the workspace is on Free", () => {
    expect(planCardFor(onFree)).toEqual({ kind: "free", usage: null });
  });

  it.each([
    ["self-hosted", { appMode: "self-hosted" as const }],
    ["the demo", { appMode: "demo" as const }],
    ["members without billing access", { canOpenBilling: false }],
    ["a missing subscription", { subscription: null }],
    ["a paid workspace", { subscription: { ...TRIAL, status: "active" as const, hasActiveSubscription: true } }],
  ])("is missing for %s", (_, override) => {
    expect(planCardFor({ ...endOfTrial, ...override })).toBeNull();
    expect(planCardFor({ ...onFree, ...override })).toBeNull();
  });
});

describe("cookie of a closed plan card", () => {
  const cookie = (card: Parameters<typeof planCardDismissedCookieName>[0]) =>
    planCardDismissedCookieName(card, "company-1");
  const fit = { ...EMPTY_PLAN_FIT_USAGE, webhooks: 1 };

  it("is one of its own for each card", () => {
    expect(cookie({ kind: "free", usage: null })).toBe("free_card_dismissed_company-1");
    expect(cookie({ kind: "trial", daysLeft: 2, fit })).toBe("trial_card_dismissed_company-1");
  });

  it("is another one on the last day of the trial, but only when something stops then", () => {
    expect(cookie({ kind: "trial", daysLeft: 1, fit })).toBe("trial_card_dismissed_company-1_last_day");
    expect(cookie({ kind: "trial", daysLeft: 1, fit: EMPTY_PLAN_FIT_USAGE })).toBe("trial_card_dismissed_company-1");
    expect(cookie({ kind: "trial", daysLeft: 1, fit: null })).toBe("trial_card_dismissed_company-1");
  });
});
