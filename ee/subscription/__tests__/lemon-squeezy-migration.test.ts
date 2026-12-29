import { beforeEach, describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => ({
  env: {
    ...MOCK_ENV_MODULE.env,
    BETTER_AUTH_SECRET: "migration-test-secret",
    RESEND_OPERATOR_EMAIL: "op@example.invalid",
  },
}));
vi.mock("@/core/observability/server", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
const mockMove = vi.hoisted(() => ({ value: null as { route: "managed" | "plain"; termsVersion: string } | null }));
vi.mock("@/constants/legal-documents", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get SUBSCRIPTION_MOVE() {
    return mockMove.value;
  },
}));

const { ProcessLemonSqueezyWebhookInteractor } = await import("../process-lemon-squeezy-webhook.interactor");
const { movedStripeSubscriptionId } = await import("../lemon-squeezy-migration");
const { stripeSubscriptionState } = await import("../stripe-subscription");
const { signCheckoutWorkspace } = await import("../checkout-workspace-signature");
const { stripeSubscriptionObject } = await import("@/tests/helpers/stripe-subscription");

type Workspace = {
  companyId: string;
  name: string | null;
  status: string;
  plan: string;
  lemonSqueezyId: string | null;
  currentPeriodEnd?: Date | null;
  deletingAt?: Date | null;
};

function setup(workspaces: Workspace[], options: { stripe?: boolean; synced?: boolean } = {}) {
  const repo = {
    findWorkspaceBillingUnscoped: vi.fn((companyId: string) =>
      Promise.resolve(workspaces.find((workspace) => workspace.companyId === companyId) ?? null),
    ),
    findWorkspaceBillingBySubscriptionIdUnscoped: vi.fn((id: string) =>
      Promise.resolve(workspaces.find((workspace) => workspace.lemonSqueezyId === id) ?? null),
    ),
  };
  const lemonSqueezy = { getSubscriptionOrThrowUnscoped: vi.fn(), syncSubscription: vi.fn() };
  const stripe = {
    getSubscriptionOrThrowUnscoped: vi.fn((id: string) =>
      Promise.resolve(stripeSubscriptionState(stripeSubscriptionObject({ id, plan: "business" }))),
    ),
    syncSubscription: vi.fn((workspace: Workspace) =>
      Promise.resolve(
        options.synced === false
          ? null
          : { companyId: workspace.companyId, changedPlan: null, active: true, becameActive: false, plan: "business" },
      ),
    ),
  };
  const emailService = { send: vi.fn().mockResolvedValue(true) };
  const freePlan = { syncUnscoped: vi.fn().mockResolvedValue(undefined) };
  const interactor = new ProcessLemonSqueezyWebhookInteractor(
    repo as never,
    lemonSqueezy as never,
    { invoke: vi.fn() } as never,
    emailService as never,
    freePlan,
    { recordFunnelEventUnscoped: vi.fn() },
    options.stripe === false ? null : (stripe as never),
  );
  return { interactor, repo, lemonSqueezy, stripe, emailService, freePlan };
}

const onLemonSqueezy: Workspace = {
  companyId: "company-1",
  name: "Bergmann",
  status: "active",
  plan: "business",
  lemonSqueezyId: "7001",
};

const MANAGED_MOVE = { route: "managed" as const, termsVersion: "2027-01-20" };

beforeEach(() => {
  vi.clearAllMocks();
  mockMove.value = null;
});

describe("reading the Stripe subscription from a subscription_migrated event", () => {
  it.each([
    [{ stripe_subscription_id: "sub_1Abc", stripe_customer_id: "cus_1", stripe_account_id: "acct_1" }],
    [{ customer: "cus_1", subscription: "sub_1Abc" }],
    [{ stripe: { subscription_id: "sub_1Abc", customer_id: "cus_1" } }],
  ])("finds the sub_ ID in %j", (migration) => {
    expect(movedStripeSubscriptionId(migration)).toBe("sub_1Abc");
  });

  it.each([undefined, null, "sub_1Abc", [], { customer: "cus_1" }])("finds none in %j", (migration) => {
    expect(movedStripeSubscriptionId(migration)).toBeNull();
  });
});

describe("binding a workspace to its moved subscription", () => {
  it("rebinds from the Lemon Squeezy ID to the Stripe subscription, guarded by the old binding", async () => {
    const { interactor, stripe, freePlan, emailService } = setup([onLemonSqueezy]);

    const result = await interactor.migrate({ subscriptionId: "7001", stripeSubscriptionId: "sub_moved" });

    expect(result).toBe("applied");
    expect(stripe.syncSubscription).toHaveBeenCalledExactlyOnceWith(
      onLemonSqueezy,
      expect.objectContaining({ id: "sub_moved", productId: "prod_business" }),
    );
    expect(freePlan.syncUnscoped).toHaveBeenCalledWith("company-1");
    expect(emailService.send).not.toHaveBeenCalled();
  });

  it("acknowledges a replay after the workspace already moved", async () => {
    const { interactor, stripe } = setup([{ ...onLemonSqueezy, lemonSqueezyId: "sub_moved" }]);

    await expect(interactor.migrate({ subscriptionId: "7001", stripeSubscriptionId: "sub_moved" })).resolves.toBe(
      "ignored",
    );
    expect(stripe.syncSubscription).not.toHaveBeenCalled();
  });

  it.each([
    ["the event names no Stripe subscription", { stripeSubscriptionId: null }, {}],
    ["Stripe is not configured", { stripeSubscriptionId: "sub_moved" }, { stripe: false }],
  ])("alerts the operator when %s", async (_, event, options) => {
    const { interactor, emailService } = setup([onLemonSqueezy], options);

    await expect(interactor.migrate({ subscriptionId: "7001", ...event })).resolves.toBe("refused");
    expect(emailService.send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "Lemon Squeezy subscription moved to Stripe without a binding" }),
    );
  });

  it("ignores Lemon Squeezy events for the old subscription once the workspace is on Stripe", async () => {
    const moved = { ...onLemonSqueezy, lemonSqueezyId: "sub_moved" };
    const { interactor, lemonSqueezy } = setup([moved]);

    const result = await interactor.invoke({
      kind: "subscription",
      eventName: "subscription_cancelled",
      subscriptionId: "7001",
      subscriptionCreatedAt: null,
      claim: { companyId: "company-1", signature: signCheckoutWorkspace("company-1", "migration-test-secret") },
    });

    expect(result).toBe("ignored");
    expect(lemonSqueezy.getSubscriptionOrThrowUnscoped).not.toHaveBeenCalled();
    expect(lemonSqueezy.syncSubscription).not.toHaveBeenCalled();
  });
});

describe("the end of the old subscription arriving before its move", () => {
  const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const lastMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const ended = {
    kind: "subscription" as const,
    eventName: "subscription_expired",
    subscriptionId: "7001",
    subscriptionCreatedAt: null,
    claim: null,
  };

  function setupWith(workspace: Workspace, providerStatus = "expired") {
    const context = setup([workspace]);
    context.lemonSqueezy.getSubscriptionOrThrowUnscoped.mockResolvedValue({
      data: { id: "7001", attributes: { status: providerStatus } },
    });
    context.lemonSqueezy.syncSubscription.mockResolvedValue({
      companyId: workspace.companyId,
      changedPlan: null,
      active: false,
      becameActive: false,
      plan: "business",
    });
    return context;
  }

  it("keeps the plan until the move binds the workspace, then ignores the repeated event", async () => {
    mockMove.value = MANAGED_MOVE;
    const workspace = { ...onLemonSqueezy };
    const { interactor, lemonSqueezy } = setupWith(workspace);

    await expect(interactor.invoke(ended)).resolves.toBe("deferred");
    expect(lemonSqueezy.syncSubscription).not.toHaveBeenCalled();

    await expect(interactor.migrate({ subscriptionId: "7001", stripeSubscriptionId: "sub_moved" })).resolves.toBe(
      "applied",
    );
    workspace.lemonSqueezyId = "sub_moved";
    const claim = { companyId: "company-1", signature: signCheckoutWorkspace("company-1", "migration-test-secret") };

    await expect(interactor.invoke({ ...ended, claim })).resolves.toBe("ignored");
    expect(lemonSqueezy.syncSubscription).not.toHaveBeenCalled();
  });

  it.each([
    ["trial", null],
    ["pastDue", null],
    ["cancelled", nextMonth],
  ])("also waits for a workspace that is %s with access left", async (status, currentPeriodEnd) => {
    mockMove.value = MANAGED_MOVE;
    const { interactor, lemonSqueezy } = setupWith({ ...onLemonSqueezy, status, currentPeriodEnd });

    await expect(interactor.invoke(ended)).resolves.toBe("deferred");
    expect(lemonSqueezy.syncSubscription).not.toHaveBeenCalled();
  });

  it.each([
    ["a cancelled plan whose period is over", MANAGED_MOVE, { status: "cancelled", currentPeriodEnd: lastMonth }],
    ["an unpaid plan", MANAGED_MOVE, { status: "unPaid" }],
    ["an active plan while nothing is being moved", null, {}],
    ["an active plan on the route without the toolkit", { ...MANAGED_MOVE, route: "plain" as const }, {}],
  ])("applies the end of %s", async (_, move, overrides) => {
    mockMove.value = move;
    const { interactor, lemonSqueezy } = setupWith({ ...onLemonSqueezy, ...overrides });

    await expect(interactor.invoke(ended)).resolves.toBe("applied");
    expect(lemonSqueezy.syncSubscription).toHaveBeenCalledOnce();
  });

  it("applies every other status during the move", async () => {
    mockMove.value = MANAGED_MOVE;
    const { interactor, lemonSqueezy } = setupWith(onLemonSqueezy, "past_due");

    await expect(interactor.invoke({ ...ended, eventName: "subscription_updated" })).resolves.toBe("applied");
    expect(lemonSqueezy.syncSubscription).toHaveBeenCalledOnce();
  });
});
