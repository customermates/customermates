import { describe, expect, it } from "vitest";

import { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";
import { CLOUD_TRIAL_HOSTED_AI_CREDITS_PER_ACTIVE_USER } from "@/core/commercial/plan-catalog";

import {
  getEffectiveEntitlements,
  getEntitlements,
  isAwaitingFirstPlan,
  isSubscriptionExpired,
  isSubscriptionUsable,
} from "../entitlements";

const PAST = new Date(Date.now() - 24 * 60 * 60 * 1000);
const FUTURE = new Date(Date.now() + 24 * 60 * 60 * 1000);

describe("hosted AI plan entitlements", () => {
  it("defines the monthly per-user allowance for every paid plan", () => {
    expect(getEntitlements(SubscriptionPlan.starter).hostedAiCreditsPerActiveUser).toBe(100);
    expect(getEntitlements(SubscriptionPlan.pro).hostedAiCreditsPerActiveUser).toBe(300);
    expect(getEntitlements(SubscriptionPlan.business).hostedAiCreditsPerActiveUser).toBe(1_000);
    expect(getEntitlements(SubscriptionPlan.max).hostedAiCreditsPerActiveUser).toBe(2_000);
    expect(getEntitlements(SubscriptionPlan.enterprise).hostedAiCreditsPerActiveUser).toBe("contract");
  });

  it("states every allowance as a multiple of Starter", () => {
    expect(getEntitlements(SubscriptionPlan.starter).hostedAiUsageMultiplier).toBe(1);
    expect(getEntitlements(SubscriptionPlan.pro).hostedAiUsageMultiplier).toBe(3);
    expect(getEntitlements(SubscriptionPlan.business).hostedAiUsageMultiplier).toBe(10);
    expect(getEntitlements(SubscriptionPlan.max).hostedAiUsageMultiplier).toBe(20);
    expect(getEntitlements(SubscriptionPlan.enterprise).hostedAiUsageMultiplier).toBe("contract");
    expect(CLOUD_TRIAL_HOSTED_AI_CREDITS_PER_ACTIVE_USER).toBe(300);
  });

  it("gives Max everything Business has plus more connected accounts", () => {
    const business = getEntitlements(SubscriptionPlan.business);
    const max = getEntitlements(SubscriptionPlan.max);

    expect(max).toMatchObject({
      agentChat: business.agentChat,
      messaging: business.messaging,
      sharedAccounts: true,
      includedRoutinesPerUser: "unlimited",
      includedAccountsPerUser: 10,
    });
    expect(business.includedAccountsPerUser).toBe(3);
  });

  it("does not grant hosted processing to self-hosted installations", () => {
    expect(
      getEffectiveEntitlements({ appMode: "self-hosted", plan: SubscriptionPlan.business })
        .hostedAiCreditsPerActiveUser,
    ).toBeNull();
    expect(
      getEffectiveEntitlements({ appMode: "self-hosted", plan: SubscriptionPlan.max }).hostedAiUsageMultiplier,
    ).toBeNull();
  });

  it("keeps webhooks on every self-hosted install and every paid plan, and only Free leaves them out", () => {
    expect(getEffectiveEntitlements({ appMode: "self-hosted", plan: SubscriptionPlan.pro }).webhooks).toBe(true);
    expect(getEntitlements("free").webhooks).toBe(false);
    expect(getEntitlements(SubscriptionPlan.starter).webhooks).toBe(true);
  });

  it("leaves automations and forms uncapped on a self-hosted install", () => {
    const selfHosted = getEffectiveEntitlements({ appMode: "self-hosted", plan: SubscriptionPlan.starter });

    expect(selfHosted).toMatchObject({
      activeAutomationRules: "unlimited",
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
    });
  });

  it("pools file storage per active user in the cloud and leaves self-hosted storage unlimited", () => {
    expect(getEntitlements(SubscriptionPlan.starter).fileStorageBytesPerActiveUser).toBe(1024 ** 3);
    expect(getEntitlements(SubscriptionPlan.pro).fileStorageBytesPerActiveUser).toBe(5 * 1024 ** 3);
    expect(getEntitlements(SubscriptionPlan.business).fileStorageBytesPerActiveUser).toBe(20 * 1024 ** 3);
    expect(getEntitlements(SubscriptionPlan.enterprise).fileStorageBytesPerActiveUser).toBe("contract");
    expect(
      getEffectiveEntitlements({ appMode: "self-hosted", plan: SubscriptionPlan.business })
        .fileStorageBytesPerActiveUser,
    ).toBeNull();
  });
});

describe("isSubscriptionExpired", () => {
  it("treats unpaid and expired statuses as expired regardless of trial date", () => {
    expect(isSubscriptionExpired({ status: SubscriptionStatus.unPaid, trialEndDate: null })).toBe(true);
    expect(isSubscriptionExpired({ status: SubscriptionStatus.expired, trialEndDate: FUTURE })).toBe(true);
  });

  it("treats a trial whose end date has passed as expired", () => {
    expect(isSubscriptionExpired({ status: SubscriptionStatus.trial, trialEndDate: PAST })).toBe(true);
  });

  it("does not treat an active subscription or a live/open trial as expired", () => {
    expect(isSubscriptionExpired({ status: SubscriptionStatus.active, trialEndDate: null })).toBe(false);
    expect(isSubscriptionExpired({ status: SubscriptionStatus.trial, trialEndDate: FUTURE })).toBe(false);
    expect(isSubscriptionExpired({ status: SubscriptionStatus.trial, trialEndDate: null })).toBe(false);
  });
});

describe("isSubscriptionUsable", () => {
  const usable = (status: SubscriptionStatus, trialEndDate: Date | null, currentPeriodEnd: Date | null = null) =>
    isSubscriptionUsable({ status, trialEndDate, currentPeriodEnd });

  it("is usable while active or on a live/open trial", () => {
    expect(usable(SubscriptionStatus.active, null)).toBe(true);
    expect(usable(SubscriptionStatus.trial, FUTURE)).toBe(true);
    expect(usable(SubscriptionStatus.trial, null)).toBe(true);
  });

  it("keeps a cancelled subscription usable until the end of the period it paid for", () => {
    expect(usable(SubscriptionStatus.cancelled, null, FUTURE)).toBe(true);
    expect(usable(SubscriptionStatus.cancelled, null, PAST)).toBe(false);
    expect(usable(SubscriptionStatus.cancelled, null, null)).toBe(false);
  });

  it("is not usable once the trial lapses or the subscription is unpaid/expired", () => {
    expect(usable(SubscriptionStatus.trial, PAST)).toBe(false);
    expect(usable(SubscriptionStatus.unPaid, null)).toBe(false);
    expect(usable(SubscriptionStatus.expired, null)).toBe(false);
    expect(usable(SubscriptionStatus.pastDue, null, FUTURE)).toBe(false);
  });
});

describe("isAwaitingFirstPlan", () => {
  const awaiting = {
    status: SubscriptionStatus.expired,
    plan: SubscriptionPlan.pro,
    lemonSqueezyId: null,
    trialEndDate: null,
    currentPeriodEnd: null,
  };

  it("recognises an additional workspace that never had a trial or a subscription", () => {
    expect(isAwaitingFirstPlan(awaiting)).toBe(true);
  });

  it("does not treat a workspace that had a trial, a subscription or an Enterprise plan as awaiting its first plan", () => {
    expect(isAwaitingFirstPlan({ ...awaiting, trialEndDate: PAST })).toBe(false);
    expect(isAwaitingFirstPlan({ ...awaiting, lemonSqueezyId: "ls-1" })).toBe(false);
    expect(isAwaitingFirstPlan({ ...awaiting, currentPeriodEnd: PAST })).toBe(false);
    expect(isAwaitingFirstPlan({ ...awaiting, plan: SubscriptionPlan.enterprise })).toBe(false);
    expect(isAwaitingFirstPlan({ ...awaiting, status: SubscriptionStatus.unPaid })).toBe(false);
  });
});
