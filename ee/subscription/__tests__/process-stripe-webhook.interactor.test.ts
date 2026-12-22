import { beforeEach, describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE } from "@/tests/helpers/interactor-test-setup";

const SECRET = "process-stripe-webhook-test-secret";

vi.mock("@/env", () => ({
  env: { ...MOCK_ENV_MODULE.env, BETTER_AUTH_SECRET: SECRET, RESEND_OPERATOR_EMAIL: "operator@example.invalid" },
}));
vi.mock("@/core/observability/server", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));

const { ProcessStripeWebhookInteractor } = await import("../process-stripe-webhook.interactor");
const { stripeSubscriptionState } = await import("../stripe-subscription");
const { parseStripeBindings, stripeOfferOf } = await import("../stripe-binding-contract");
const { signCheckoutWorkspace } = await import("../checkout-workspace-signature");
const { stripeSubscriptionObject, stripeTestBindings } = await import("@/tests/helpers/stripe-subscription");

type Workspace = {
  companyId: string;
  name: string | null;
  status: string;
  plan: string;
  lemonSqueezyId: string | null;
  deletingAt?: Date | null;
};

const bindings = parseStripeBindings(stripeTestBindings);

function signed(companyId: string) {
  return { companyId, signature: signCheckoutWorkspace(companyId, SECRET) };
}

function event(subscriptionId: string, claim: { companyId: string; signature: string | null } | null) {
  return { kind: "subscription" as const, eventType: "checkout.session.completed", subscriptionId, claim };
}

function setup(options: { workspaces?: Workspace[]; stripe?: ReturnType<typeof stripeSubscriptionObject>[] }) {
  const workspaces = options.workspaces ?? [];
  const subscriptions = options.stripe ?? [];
  const repo = {
    findWorkspaceBillingUnscoped: vi.fn((companyId: string) =>
      Promise.resolve(workspaces.find((workspace) => workspace.companyId === companyId) ?? null),
    ),
    findWorkspaceBillingBySubscriptionIdUnscoped: vi.fn((subscriptionId: string) =>
      Promise.resolve(workspaces.find((workspace) => workspace.lemonSqueezyId === subscriptionId) ?? null),
    ),
  };
  const stripe = {
    getSubscriptionOrThrowUnscoped: vi.fn((id: string) => {
      const found = subscriptions.find((subscription) => subscription.id === id);
      return found ? Promise.resolve(stripeSubscriptionState(found)) : Promise.reject(new Error(`No such ${id}`));
    }),
    syncSubscription: vi.fn((workspace: Workspace, state: { status: string }) =>
      Promise.resolve({
        companyId: workspace.companyId,
        changedPlan: null,
        active: state.status === "active",
        becameActive: state.status === "active" && workspace.status !== "active",
        plan: workspace.plan,
      }),
    ),
    offerOf: vi.fn((state: { priceId: string | null; productId: string | null }) => stripeOfferOf(bindings, state)),
  };
  const deleteAccountsForPlan = { invoke: vi.fn().mockResolvedValue(undefined) };
  const emailService = { send: vi.fn().mockResolvedValue(true) };
  const freePlan = { syncUnscoped: vi.fn().mockResolvedValue(undefined) };
  const funnel = { recordFunnelEventUnscoped: vi.fn().mockResolvedValue(undefined) };
  const interactor = new ProcessStripeWebhookInteractor(
    repo as never,
    stripe as never,
    deleteAccountsForPlan,
    emailService as never,
    freePlan,
    funnel as never,
  );
  const mails = () =>
    emailService.send.mock.calls.map(([args]) => ({
      subject: args.subject as string,
      props: (args.react as { props: Record<string, unknown> }).props,
    }));
  return { interactor, repo, stripe, deleteAccountsForPlan, emailService, freePlan, funnel, mails };
}

const trialWorkspace: Workspace = {
  companyId: "company-1",
  name: "Bergmann",
  status: "trial",
  plan: "pro",
  lemonSqueezyId: null,
};

beforeEach(() => vi.clearAllMocks());

describe("Stripe webhook: sign-up to paid", () => {
  it("binds a signed checkout's live subscription to its workspace", async () => {
    const paid = stripeSubscriptionObject({ id: "sub_paid", plan: "business" });
    const { interactor, stripe, deleteAccountsForPlan, funnel, freePlan, mails } = setup({
      workspaces: [trialWorkspace],
      stripe: [paid],
    });

    await expect(interactor.invoke(event("sub_paid", signed("company-1")))).resolves.toBe("applied");

    expect(stripe.syncSubscription).toHaveBeenCalledExactlyOnceWith(
      trialWorkspace,
      expect.objectContaining({ id: "sub_paid", status: "active" }),
    );
    expect(funnel.recordFunnelEventUnscoped).toHaveBeenCalledWith(expect.objectContaining({ type: "paid" }));
    expect(deleteAccountsForPlan.invoke).toHaveBeenCalledWith({ companyId: "company-1", plan: "pro" });
    expect(freePlan.syncUnscoped).toHaveBeenCalledWith("company-1");
    expect(mails()).toEqual([]);
  });

  it("is idempotent: a repeated event syncs the bound workspace from Stripe's current state again", async () => {
    const bound = { ...trialWorkspace, status: "active", lemonSqueezyId: "sub_paid" };
    const { interactor, stripe, repo } = setup({
      workspaces: [bound],
      stripe: [stripeSubscriptionObject({ id: "sub_paid" })],
    });

    await interactor.invoke(event("sub_paid", signed("company-1")));
    await interactor.invoke(event("sub_paid", signed("company-1")));

    expect(stripe.syncSubscription).toHaveBeenCalledTimes(2);
    expect(stripe.syncSubscription.mock.calls[0]).toEqual(stripe.syncSubscription.mock.calls[1]);
    expect(repo.findWorkspaceBillingUnscoped).not.toHaveBeenCalled();
  });

  it("waits for an incomplete first payment instead of binding it", async () => {
    const { interactor, stripe } = setup({
      workspaces: [trialWorkspace],
      stripe: [stripeSubscriptionObject({ id: "sub_wait", status: "incomplete" })],
    });

    await expect(interactor.invoke(event("sub_wait", signed("company-1")))).resolves.toBe("ignored");
    expect(stripe.syncSubscription).not.toHaveBeenCalled();
  });

  it("defers while the workspace is being deleted", async () => {
    const { interactor, stripe } = setup({
      workspaces: [{ ...trialWorkspace, deletingAt: new Date() }],
      stripe: [stripeSubscriptionObject({ id: "sub_paid" })],
    });

    await expect(interactor.invoke(event("sub_paid", signed("company-1")))).resolves.toBe("deferred");
    expect(stripe.syncSubscription).not.toHaveBeenCalled();
  });
});

describe("Stripe webhook: events that are not ours or not trustworthy", () => {
  it("ignores subscriptions of other products in the shared Stripe account without mail", async () => {
    const { interactor, stripe, mails } = setup({
      stripe: [stripeSubscriptionObject({ id: "sub_site", productId: "prod_website", priceId: "price_site" })],
    });

    await expect(interactor.invoke(event("sub_site", null))).resolves.toBe("ignored");
    expect(stripe.syncSubscription).not.toHaveBeenCalled();
    expect(mails()).toEqual([]);
  });

  it("ignores payment events of unbound subscriptions without reading Stripe", async () => {
    const { interactor, stripe } = setup({});

    await expect(
      interactor.invoke({ kind: "payment", eventType: "invoice.paid", subscriptionId: "sub_x", claim: null }),
    ).resolves.toBe("ignored");
    expect(stripe.getSubscriptionOrThrowUnscoped).not.toHaveBeenCalled();
  });

  it("refuses a forged workspace signature and alerts the operator", async () => {
    const { interactor, stripe, mails } = setup({
      workspaces: [trialWorkspace],
      stripe: [stripeSubscriptionObject({ id: "sub_forged" })],
    });

    const result = await interactor.invoke(event("sub_forged", { companyId: "company-1", signature: "f".repeat(64) }));

    expect(result).toBe("refused");
    expect(stripe.syncSubscription).not.toHaveBeenCalled();
    expect(mails()).toEqual([
      expect.objectContaining({
        subject: "Forged workspace in a Stripe subscription",
        props: expect.objectContaining({ reason: "forged", provider: "Stripe", subscriptionId: "sub_forged" }),
      }),
    ]);
  });

  it("alerts when a live subscription names a workspace that no longer exists", async () => {
    const { interactor, mails } = setup({ stripe: [stripeSubscriptionObject({ id: "sub_orphan" })] });

    await expect(interactor.invoke(event("sub_orphan", signed("company-gone")))).resolves.toBe("ignored");
    expect(mails()).toEqual([
      expect.objectContaining({ props: expect.objectContaining({ reason: "workspaceMissing" }) }),
    ]);
  });

  it("throws so Stripe retries when the alert cannot be sent", async () => {
    const { interactor, emailService } = setup({
      workspaces: [trialWorkspace],
      stripe: [stripeSubscriptionObject({ id: "sub_forged" })],
    });
    emailService.send.mockResolvedValue(false);

    await expect(
      interactor.invoke(event("sub_forged", { companyId: "company-1", signature: "f".repeat(64) })),
    ).rejects.toThrow(/Stripe retries/);
  });
});

describe("Stripe webhook: a second subscription for one workspace", () => {
  const first = stripeSubscriptionObject({ id: "sub_first", createdAt: new Date("2027-01-20T10:00:00Z") });
  const bound = { ...trialWorkspace, status: "active", lemonSqueezyId: "sub_first" };

  it("moves the workspace to a newer live subscription and asks the operator to refund the old one", async () => {
    const newer = stripeSubscriptionObject({ id: "sub_second", createdAt: new Date("2027-01-21T10:00:00Z") });
    const { interactor, stripe, mails } = setup({ workspaces: [bound], stripe: [first, newer] });

    await expect(interactor.invoke(event("sub_second", signed("company-1")))).resolves.toBe("applied");
    expect(stripe.syncSubscription).toHaveBeenCalledWith(bound, expect.objectContaining({ id: "sub_second" }));
    expect(mails()).toEqual([
      expect.objectContaining({
        props: expect.objectContaining({ reason: "replaced", otherSubscriptionId: "sub_first" }),
      }),
    ]);
  });

  it("keeps the workspace on its subscription when an older one arrives late", async () => {
    const older = stripeSubscriptionObject({ id: "sub_older", createdAt: new Date("2027-01-19T10:00:00Z") });
    const { interactor, stripe, mails } = setup({ workspaces: [bound], stripe: [first, older] });

    await expect(interactor.invoke(event("sub_older", signed("company-1")))).resolves.toBe("refused");
    expect(stripe.syncSubscription).not.toHaveBeenCalled();
    expect(mails()).toEqual([expect.objectContaining({ props: expect.objectContaining({ reason: "duplicate" }) })]);
  });
});
