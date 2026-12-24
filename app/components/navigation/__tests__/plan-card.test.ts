import { describe, expect, it } from "vitest";

import { trialCardVisible } from "../plan-card";

describe("trial card visibility", () => {
  const visible = {
    appMode: "cloud" as const,
    restricted: false,
    subscription: {
      status: "trial" as const,
      hasActiveSubscription: false,
      checkout: "none" as const,
      onFreePlan: false,
    },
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
