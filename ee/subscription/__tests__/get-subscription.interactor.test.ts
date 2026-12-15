import { beforeEach, describe, expect, it, vi } from "vitest";

import { Action, Resource } from "@/generated/prisma";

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

function makeSubscription(overrides: Record<string, unknown> = {}) {
  const repo = { getSubscriptionOrThrow: vi.fn().mockResolvedValue(subscriptionRow(overrides)) };
  const userRepo = { countActiveUsers: vi.fn().mockResolvedValue(3) };

  const pauses = { countPlanPausedMembersUnscoped: vi.fn().mockResolvedValue(0) };

  return new GetSubscriptionInteractor(repo as never, userRepo as never, pauses);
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
    const result = await runWithTenant(readOnlyMember(), () => makeSubscription().invoke());

    expect(result.data).toMatchObject({ plan: "pro", status: "active", activeUsers: 3, hasActiveSubscription: true });
  });

  it("says a billing portal exists without reaching the billing provider", async () => {
    const result = await runWithTenant(readOnlyMember(), () => makeSubscription().invoke());

    expect(result.data.hasBillingPortal).toBe(true);
    expect(result.data).not.toHaveProperty("customerPortalUrl");
  });

  it("reports no billing portal for an enterprise plan, which is contracted rather than self-serve", async () => {
    const result = await runWithTenant(billingManager(), () => makeSubscription({ plan: "enterprise" }).invoke());

    expect(result.data.hasBillingPortal).toBe(false);
  });

  it("reports no billing portal when the workspace has no billing subscription", async () => {
    const result = await runWithTenant(billingManager(), () => makeSubscription({ lemonSqueezyId: null }).invoke());

    expect(result.data.hasBillingPortal).toBe(false);
  });

  it("reports no checkout when the workspace has not started one", async () => {
    const result = await runWithTenant(readOnlyMember(), () =>
      makeSubscription({ lemonSqueezyId: null, checkoutStartedAt: null }).invoke(),
    );

    expect(result.data.checkout).toBe("none");
  });

  it("reports a checkout started minutes ago as pending to every member who can read the company", async () => {
    const startedAt = new Date(Date.now() - 5 * 60_000);

    for (const member of [readOnlyMember(), billingManager()]) {
      const result = await runWithTenant(member, () =>
        makeSubscription({ lemonSqueezyId: null, checkoutStartedAt: startedAt }).invoke(),
      );
      expect(result.data.checkout).toBe("pending");
    }
  });

  it("reports a checkout started more than fifteen minutes ago as overdue", async () => {
    const result = await runWithTenant(billingManager(), () =>
      makeSubscription({ lemonSqueezyId: null, checkoutStartedAt: new Date(Date.now() - 16 * 60_000) }).invoke(),
    );

    expect(result.data.checkout).toBe("overdue");
  });
});
