import type { TenantUser } from "@/features/user/user.schema";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Action, Resource } from "@/generated/prisma";

import { unwrapValidated } from "@/core/validation/validation.utils";
import { createMockUser, createMockUserWithPermissions } from "@/tests/helpers/mock-user";
import {
  MOCK_ENV_MODULE,
  createMockDiModule,
  MOCK_ZOD_MODULE,
  MOCK_PRISMA_DB_MODULE,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();

vi.mock("@/env", () => ({ env: { ...MOCK_ENV_MODULE.env } }));
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve({ raw: (key: string) => key }),
}));

const { GetSubscriptionInteractor } = await import("../get-subscription.interactor");
const { runWithTenant } = await import("@/core/decorators/tenant-context");

function subscriptionRow(overrides: Record<string, unknown> = {}) {
  return {
    status: "active",
    plan: "pro",
    quantity: 3,
    trialEndDate: null,
    currentPeriodEnd: null,
    lemonSqueezyId: "ls-1",
    ...overrides,
  };
}

function readSubscription(member: TenantUser, overrides: Record<string, unknown> = {}) {
  const repo = { getSubscriptionOrThrow: vi.fn().mockResolvedValue(subscriptionRow(overrides)) };
  const userRepo = { countActiveUsers: vi.fn().mockResolvedValue(3) };

  const pauses = { countPlanPausedMembersUnscoped: vi.fn().mockResolvedValue(0) };

  const interactor = new GetSubscriptionInteractor(repo as never, userRepo as never, pauses);
  return unwrapValidated(runWithTenant(member, () => interactor.invoke()));
}

const readOnlyMember = () => ({
  ...createMockUserWithPermissions([
    { resource: Resource.company, action: Action.readOwn },
    { resource: Resource.company, action: Action.readAll },
  ]),
  id: mockUser.id,
  companyId: mockUser.companyId,
});

const billingManager = () => ({
  ...createMockUserWithPermissions([
    { resource: Resource.company, action: Action.readOwn },
    { resource: Resource.company, action: Action.update },
  ]),
  id: mockUser.id,
  companyId: mockUser.companyId,
});

beforeEach(() => vi.clearAllMocks());

describe("GetSubscriptionInteractor", () => {
  it("reports the plan and seats to a member who may only read the company", async () => {
    const subscription = await readSubscription(readOnlyMember());

    expect(subscription).toMatchObject({ plan: "pro", status: "active", activeUsers: 3, hasActiveSubscription: true });
  });

  it.each([
    ["expired", false],
    ["pastDue", true],
    ["unPaid", true],
    ["cancelled", true],
    ["active", true],
    ["trial", true],
  ])("takes a stored subscription that is %s for a running one: %s", async (status, running) => {
    const subscription = await readSubscription(billingManager(), { status });

    expect(subscription.hasActiveSubscription).toBe(running);
    expect(subscription.hasBillingPortal).toBe(true);
  });

  it.each([
    ["expired", false],
    ["active", true],
  ])("takes a Stripe subscription that is %s for a running one: %s", async (status, running) => {
    const subscription = await readSubscription(billingManager(), { lemonSqueezyId: "sub_1Abc", status });

    expect(subscription).toMatchObject({
      hasActiveSubscription: running,
      hasBillingPortal: true,
      billingProvider: "stripe",
    });
  });

  it("says a billing portal exists without reaching the billing provider", async () => {
    const subscription = await readSubscription(readOnlyMember());

    expect(subscription.hasBillingPortal).toBe(true);
    expect(subscription).not.toHaveProperty("customerPortalUrl");
  });

  it("reports no billing portal for an enterprise plan, which is contracted rather than self-serve", async () => {
    const subscription = await readSubscription(billingManager(), { plan: "enterprise" });

    expect(subscription.hasBillingPortal).toBe(false);
  });

  it("reports no billing portal and no running plan when the workspace has no billing subscription", async () => {
    const subscription = await readSubscription(billingManager(), { lemonSqueezyId: null });

    expect(subscription.hasBillingPortal).toBe(false);
    expect(subscription.hasActiveSubscription).toBe(false);
  });

  it("reports no checkout when the workspace has not started one", async () => {
    const subscription = await readSubscription(readOnlyMember(), { lemonSqueezyId: null, checkoutStartedAt: null });

    expect(subscription.checkout).toBe("none");
  });

  it("reports a checkout started minutes ago as pending to every member who can read the company", async () => {
    const startedAt = new Date(Date.now() - 5 * 60_000);

    for (const member of [readOnlyMember(), billingManager()]) {
      const subscription = await readSubscription(member, { lemonSqueezyId: null, checkoutStartedAt: startedAt });
      expect(subscription.checkout).toBe("pending");
    }
  });

  it("reports a checkout started more than fifteen minutes ago as overdue", async () => {
    const startedAt = new Date(Date.now() - 16 * 60_000);

    const subscription = await readSubscription(billingManager(), {
      lemonSqueezyId: null,
      checkoutStartedAt: startedAt,
    });

    expect(subscription.checkout).toBe("overdue");
  });
});
