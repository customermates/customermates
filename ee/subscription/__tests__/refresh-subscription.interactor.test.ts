import { describe, it, expect, vi, beforeEach } from "vitest";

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
const mockMove = vi.hoisted(() => ({ value: null as { route: "managed" | "plain"; termsVersion: string } | null }));
vi.mock("@/constants/legal-documents", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get SUBSCRIPTION_MOVE() {
    return mockMove.value;
  },
}));

const { RefreshSubscriptionInteractor } = await import("../refresh-subscription.interactor");
const { runWithTenant } = await import("@/core/decorators/tenant-context");
const { ForbiddenError } = await import("@/core/errors/app-errors");

function make(overrides: {
  lemonSqueezyId?: string | null;
  plan?: string;
  status?: string;
  providerAttributes?: Record<string, unknown>;
  updateResult?: { companyId: string; changedPlan: string | null } | null;
}) {
  const lemonSqueezyId = "lemonSqueezyId" in overrides ? overrides.lemonSqueezyId : "ls-1";
  const updateResult =
    "updateResult" in overrides ? overrides.updateResult : { companyId: "company-1", changedPlan: null };
  const repo = {
    getSubscriptionOrThrow: vi.fn().mockResolvedValue({
      lemonSqueezyId,
      plan: overrides.plan ?? "pro",
      status: overrides.status ?? "active",
      currentPeriodEnd: null,
    }),
  };
  const subscriptionService = {
    getSubscriptionOrThrowUnscoped: vi
      .fn()
      .mockResolvedValue({ data: { id: lemonSqueezyId, attributes: overrides.providerAttributes ?? {} } }),
    syncSubscription: vi.fn().mockResolvedValue(updateResult),
    syncStripeSubscriptionUnscoped: vi.fn().mockResolvedValue(updateResult),
  };
  const deleteAccountsForPlan = { invoke: vi.fn().mockResolvedValue(undefined) };

  const interactor = new RefreshSubscriptionInteractor(
    repo as never,
    subscriptionService as never,
    deleteAccountsForPlan as never,
    { syncUnscoped: vi.fn().mockResolvedValue(undefined) },
  );

  return { interactor, repo, subscriptionService, deleteAccountsForPlan };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockMove.value = null;
});

describe("RefreshSubscriptionInteractor authorization", () => {
  const readOnlyMember = () => ({
    ...createMockUserWithPermissions([
      { resource: Resource.company, action: Action.readOwn },
      { resource: Resource.company, action: Action.readAll },
    ]),
    id: mockUser.id,
    companyId: mockUser.companyId,
  });

  it("refuses a member who can only read the company, because refreshing rewrites billing state", async () => {
    const { interactor, subscriptionService, deleteAccountsForPlan } = make({});

    await expect(runWithTenant(readOnlyMember(), () => interactor.invoke())).rejects.toThrow(ForbiddenError);

    expect(subscriptionService.syncSubscription).not.toHaveBeenCalled();
    expect(deleteAccountsForPlan.invoke).not.toHaveBeenCalled();
  });

  it("allows a member who can manage the company", async () => {
    const manager = {
      ...createMockUserWithPermissions([{ resource: Resource.company, action: Action.update }]),
      id: mockUser.id,
      companyId: mockUser.companyId,
    };
    const { interactor, subscriptionService } = make({});

    await expect(runWithTenant(manager, () => interactor.invoke())).resolves.toEqual({ ok: true, data: null });

    expect(subscriptionService.syncSubscription).toHaveBeenCalledOnce();
  });
});

describe("RefreshSubscriptionInteractor", () => {
  it("is a no-op for an enterprise (managed) subscription", async () => {
    const { interactor, subscriptionService, deleteAccountsForPlan } = make({ plan: "enterprise" });

    await interactor.invoke();

    expect(subscriptionService.syncSubscription).not.toHaveBeenCalled();
    expect(deleteAccountsForPlan.invoke).not.toHaveBeenCalled();
  });

  it("syncs the provider's copy of the stored LemonSqueezy id into the current company", async () => {
    const { interactor, subscriptionService } = make({ updateResult: { companyId: "company-1", changedPlan: null } });

    await interactor.invoke();

    expect(subscriptionService.getSubscriptionOrThrowUnscoped).toHaveBeenCalledWith("ls-1");
    expect(subscriptionService.syncSubscription).toHaveBeenCalledWith(
      { companyId: mockUser.companyId, plan: "pro", lemonSqueezyId: "ls-1" },
      { data: { id: "ls-1", attributes: {} } },
    );
  });

  it("reads an ended subscription from Stripe when the stored id is a Stripe id", async () => {
    const { interactor, subscriptionService } = make({ lemonSqueezyId: "sub_ended", status: "expired" });

    await expect(interactor.invoke()).resolves.toEqual({ ok: true, data: null });

    expect(subscriptionService.syncStripeSubscriptionUnscoped).toHaveBeenCalledExactlyOnceWith({
      companyId: mockUser.companyId,
      plan: "pro",
      lemonSqueezyId: "sub_ended",
    });
    expect(subscriptionService.getSubscriptionOrThrowUnscoped).not.toHaveBeenCalled();
    expect(subscriptionService.syncSubscription).not.toHaveBeenCalled();
  });

  it("does not end the plan while the ended Lemon Squeezy subscription waits for its move to Stripe", async () => {
    mockMove.value = { route: "managed", termsVersion: "2027-01-20" };
    const waiting = make({ providerAttributes: { status: "expired" } });

    await expect(waiting.interactor.invoke()).resolves.toEqual({ ok: true, data: null });
    expect(waiting.subscriptionService.syncSubscription).not.toHaveBeenCalled();

    mockMove.value = null;
    const ended = make({ providerAttributes: { status: "expired" } });

    await ended.interactor.invoke();
    expect(ended.subscriptionService.syncSubscription).toHaveBeenCalledOnce();
  });

  it("enforces plan caps when the sync reports a changed plan", async () => {
    const { interactor, deleteAccountsForPlan } = make({
      updateResult: { companyId: "company-1", changedPlan: "pro" },
    });

    await interactor.invoke();

    expect(deleteAccountsForPlan.invoke).toHaveBeenCalledWith({ companyId: "company-1", plan: "pro" });
  });

  it("does not enforce plan caps when the sync reports no plan change", async () => {
    const { interactor, deleteAccountsForPlan } = make({ updateResult: { companyId: "company-1", changedPlan: null } });

    await interactor.invoke();

    expect(deleteAccountsForPlan.invoke).not.toHaveBeenCalled();
  });

  it("keeps the newer binding another sync stored meanwhile and reports no error", async () => {
    const { interactor, deleteAccountsForPlan } = make({ updateResult: null });

    await expect(interactor.invoke()).resolves.toEqual({ ok: true, data: null });
    expect(deleteAccountsForPlan.invoke).not.toHaveBeenCalled();
  });

  it("reports the subscription as unavailable when it has no LemonSqueezy id", async () => {
    const { interactor, deleteAccountsForPlan, subscriptionService } = make({ lemonSqueezyId: null });

    await expect(interactor.invoke()).resolves.toMatchObject({
      ok: false,
      error: { issues: [{ params: { error: "billingPortalUnavailable" } }] },
    });
    expect(deleteAccountsForPlan.invoke).not.toHaveBeenCalled();
    expect(subscriptionService.getSubscriptionOrThrowUnscoped).not.toHaveBeenCalled();
  });
});
