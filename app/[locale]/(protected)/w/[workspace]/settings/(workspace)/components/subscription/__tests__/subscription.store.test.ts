import { beforeEach, describe, expect, it, vi } from "vitest";

import { registerWorkspaceChangedHandler } from "@/core/errors/workspace-changed-notice";

const harness = vi.hoisted(() => ({
  portalUrl: vi.fn(),
  checkout: vi.fn(),
  abandon: vi.fn(),
  subscription: vi.fn(),
  toastZodErrorTree: vi.fn(),
  assign: vi.fn(),
  notifyWorkspaceChanged: vi.fn(),
}));

vi.mock("../../../actions", () => ({
  createCheckoutSessionAction: harness.checkout,
  abandonCheckoutAction: harness.abandon,
  refreshSubscriptionAction: vi.fn(),
  getSubscriptionAction: harness.subscription,
  getBillingPortalUrlAction: harness.portalUrl,
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: harness.toastZodErrorTree }));

const { SubscriptionStore } = await import("../subscription.store");

function store() {
  return new SubscriptionStore({
    loadingOverlayStore: { withLoading: async (fn: () => Promise<void>) => fn() },
    localeStore: { getTranslation: (key: string) => key },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  registerWorkspaceChangedHandler(harness.notifyWorkspaceChanged);
  vi.stubGlobal("window", { location: { assign: harness.assign } });
});

describe("handleManageBilling", () => {
  it("opens the payer's billing portal straight away", async () => {
    harness.portalUrl.mockResolvedValue({
      ok: true,
      data: { url: "https://billing.example/portal/abc", scope: "portal", payer: null },
    });

    await store().handleManageBilling();

    expect(harness.assign).toHaveBeenCalledWith("https://billing.example/portal/abc");
    expect(harness.toastZodErrorTree).not.toHaveBeenCalled();
  });

  it("explains to another admin that only the card page opens, and opens it only on confirmation", async () => {
    harness.portalUrl.mockResolvedValue({
      ok: true,
      data: { url: "https://billing.example/card/abc", scope: "paymentMethod", payer: "p•••@example.invalid" },
    });
    const subscriptions = store();

    await subscriptions.handleManageBilling();

    expect(harness.portalUrl).toHaveBeenCalledWith({ target: "portal" });
    expect(harness.assign).not.toHaveBeenCalled();
    expect(subscriptions.billingNotice).toEqual({
      kind: "cardOnly",
      url: "https://billing.example/card/abc",
      payer: "p•••@example.invalid",
    });

    subscriptions.openCardPage();

    expect(harness.assign).toHaveBeenCalledWith("https://billing.example/card/abc");
    expect(subscriptions.billingNotice).toBeNull();
  });

  it("reports the server's reason and stays on the page when no portal is available", async () => {
    const error = { errors: [], properties: {} };
    harness.portalUrl.mockResolvedValue({ ok: false, error });

    await store().handleManageBilling();

    expect(harness.toastZodErrorTree).toHaveBeenCalledWith(error);
    expect(harness.assign).not.toHaveBeenCalled();
  });
});

describe("handleChangePlan", () => {
  it("opens the payer's Lemon Squeezy change-plan page", async () => {
    harness.portalUrl.mockResolvedValue({
      ok: true,
      data: { url: "https://billing.example/update/abc", scope: "changePlan", payer: null },
    });

    await store().handleChangePlan();

    expect(harness.portalUrl).toHaveBeenCalledWith({ target: "changePlan" });
    expect(harness.assign).toHaveBeenCalledWith("https://billing.example/update/abc");
  });

  it("tells another admin whom to ask instead of opening a page", async () => {
    harness.portalUrl.mockResolvedValue({
      ok: true,
      data: { url: null, scope: "payerOnly", payer: "p•••@example.invalid" },
    });
    const subscriptions = store();

    await subscriptions.handleChangePlan();

    expect(harness.assign).not.toHaveBeenCalled();
    expect(subscriptions.billingNotice).toEqual({ kind: "payerOnly", payer: "p•••@example.invalid" });

    subscriptions.openCardPage();

    expect(harness.assign).not.toHaveBeenCalled();
    expect(subscriptions.billingNotice).toBeNull();
  });

  it("shows the server's reason when Lemon Squeezy offers no change-plan page", async () => {
    const error = { errors: [], properties: {} };
    harness.portalUrl.mockResolvedValue({ ok: false, error });

    await store().handleChangePlan();

    expect(harness.toastZodErrorTree).toHaveBeenCalledWith(error);
    expect(harness.assign).not.toHaveBeenCalled();
  });
});

describe("handleSubscribe", () => {
  it("opens the checkout the server started", async () => {
    harness.checkout.mockResolvedValue({ ok: true, data: { checkout: "started", url: "https://checkout.example/1" } });

    await store().handleSubscribe({ plan: "business", cadence: "monthly" });

    expect(harness.assign).toHaveBeenCalledWith("https://checkout.example/1");
    expect(harness.subscription).not.toHaveBeenCalled();
  });

  it("stays on the page and shows the pending payment when the server refuses a second checkout", async () => {
    const pending = { plan: "pro", status: "trial", checkout: "pending" };
    harness.checkout.mockResolvedValue({ ok: true, data: { checkout: "pending" } });
    harness.subscription.mockResolvedValue({ ok: true, data: pending });
    const subscriptions = store();

    await subscriptions.handleSubscribe({ plan: "business", cadence: "monthly" });

    expect(harness.assign).not.toHaveBeenCalled();
    expect(subscriptions.subscription).toEqual(pending);
    expect(harness.toastZodErrorTree).not.toHaveBeenCalled();
  });
});

describe("handleSubscribe when the workspace was paid meanwhile", () => {
  it("shows the paid plan instead of opening a second checkout", async () => {
    const paid = { plan: "business", status: "active", hasActiveSubscription: true, checkout: "none" };
    harness.checkout.mockResolvedValue({ ok: true, data: { checkout: "active" } });
    harness.subscription.mockResolvedValue({ ok: true, data: paid });
    const subscriptions = store();

    await subscriptions.handleSubscribe({ plan: "pro", cadence: "monthly" });

    expect(harness.assign).not.toHaveBeenCalled();
    expect(subscriptions.subscription).toEqual(paid);
  });
});

describe("handleAbandon", () => {
  it("clears the pending payment and shows the plans again", async () => {
    const cleared = { plan: "pro", status: "trial", checkout: "none" };
    harness.abandon.mockResolvedValue({ ok: true, data: null });
    harness.subscription.mockResolvedValue({ ok: true, data: cleared });
    const subscriptions = store();

    await subscriptions.handleAbandon();

    expect(harness.abandon).toHaveBeenCalledOnce();
    expect(subscriptions.subscription).toEqual(cleared);
  });

  it("reports the server's reason and keeps the notice when clearing fails", async () => {
    const error = { errors: ["Access denied"], properties: {} };
    harness.abandon.mockResolvedValue({ ok: false, error });

    await store().handleAbandon();

    expect(harness.toastZodErrorTree).toHaveBeenCalledWith(error);
    expect(harness.subscription).not.toHaveBeenCalled();
  });
});

describe("reloadSubscription", () => {
  it("shows the changed-workspace notice instead of failing when the membership is no longer active", async () => {
    harness.subscription.mockResolvedValue({
      ok: false,
      failure: {
        kind: "authorization",
        issues: [{ code: "custom", path: [], message: "Inactive", customCode: "userInactive" }],
      },
    });
    const subscriptions = store();

    await expect(subscriptions.reloadSubscription()).resolves.toBeUndefined();

    expect(harness.notifyWorkspaceChanged).toHaveBeenCalledOnce();
    expect(subscriptions.subscription).toBeNull();
  });
});
