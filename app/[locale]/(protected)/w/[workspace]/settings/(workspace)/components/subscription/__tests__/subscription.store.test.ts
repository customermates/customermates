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
  it("asks for the portal and opens it straight away", async () => {
    harness.portalUrl.mockResolvedValue({ ok: true, data: { url: "https://billing.example/portal/abc" } });

    await store().handleManageBilling();

    expect(harness.portalUrl).toHaveBeenCalledExactlyOnceWith();
    expect(harness.assign).toHaveBeenCalledExactlyOnceWith("https://billing.example/portal/abc");
    expect(harness.toastZodErrorTree).not.toHaveBeenCalled();
  });

  it("closes the plan-change steps when it opens the portal from them", async () => {
    harness.portalUrl.mockResolvedValue({ ok: true, data: { url: "https://billing.example/portal/abc" } });
    const subscriptions = store();
    subscriptions.setPlanChangeTarget("Pro");
    expect(subscriptions.planChangeTarget).toBe("Pro");

    await subscriptions.handleManageBilling();

    expect(subscriptions.planChangeTarget).toBeNull();
    expect(harness.assign).toHaveBeenCalledExactlyOnceWith("https://billing.example/portal/abc");
  });

  it("reports the server's reason and stays on the page when no portal is available", async () => {
    const error = { errors: [], properties: {} };
    harness.portalUrl.mockResolvedValue({ ok: false, error });

    await store().handleManageBilling();

    expect(harness.toastZodErrorTree).toHaveBeenCalledWith(error);
    expect(harness.assign).not.toHaveBeenCalled();
  });
});

describe("setPlanChangeTarget", () => {
  it("only remembers the chosen plan and asks the server for nothing until the steps are confirmed", () => {
    const subscriptions = store();

    subscriptions.setPlanChangeTarget("Business");

    expect(subscriptions.planChangeTarget).toBe("Business");
    expect(harness.portalUrl).not.toHaveBeenCalled();
    expect(harness.assign).not.toHaveBeenCalled();

    subscriptions.setPlanChangeTarget(null);

    expect(subscriptions.planChangeTarget).toBeNull();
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
