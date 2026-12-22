import { beforeEach, describe, expect, it, vi } from "vitest";

import { PLAN_CATALOG } from "@/core/commercial/plan-catalog";
import { resolveBillingProvider } from "@/core/config/environment";

const mockEnv = vi.hoisted(() => ({
  NODE_ENV: "test",
  APP_MODE: "cloud",
  BILLING_PROVIDER: "lemonsqueezy" as "lemonsqueezy" | "stripe",
  LEMONSQUEEZY_API_KEY: "test-api-key",
  LEMONSQUEEZY_STORE_ID: "store-1",
  LEMONSQUEEZY_VARIANT_ID_STARTER: "2001",
  LEMONSQUEEZY_VARIANT_ID_PRO: "2002",
  LEMONSQUEEZY_VARIANT_ID_BUSINESS: "2003",
  LEMONSQUEEZY_VARIANT_ID_MAX: "2004",
}));
const lemonSqueezy = vi.hoisted(() => ({
  createCheckout: vi.fn(),
  getSubscription: vi.fn(),
  listSubscriptionItems: vi.fn(),
  updateSubscriptionItem: vi.fn(),
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@lemonsqueezy/lemonsqueezy.js", () => ({
  lemonSqueezySetup: vi.fn(),
  listSubscriptions: vi.fn(),
  ...lemonSqueezy,
}));

const { SubscriptionService } = await import("../subscription.service");

function stripeService() {
  return {
    isConfigured: true,
    createCheckoutUrlOrThrow: vi.fn().mockResolvedValue("https://checkout.stripe.com/c/pay/cs_test_1"),
    getBillingPortalUrlOrThrowUnscoped: vi.fn().mockResolvedValue("https://billing.stripe.com/p/session/1"),
    updateSubscriptionQuantityOrThrow: vi.fn().mockResolvedValue(undefined),
  };
}

const checkout = {
  offer: PLAN_CATALOG.pro.offers.monthly,
  quantity: 2,
  email: "owner@example.invalid",
  productName: "Bergmann",
  custom: { company_id: "company-1", company_signature: "c".repeat(64) },
  redirectUrl: "https://customermates.com/en/w/acme/settings/billing",
  expiresAt: new Date("2027-01-15T10:15:00Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  mockEnv.BILLING_PROVIDER = "lemonsqueezy";
  lemonSqueezy.createCheckout.mockResolvedValue({ data: { data: { attributes: { url: "https://ls.example/c" } } } });
  lemonSqueezy.getSubscription.mockResolvedValue({
    data: { data: { id: "7001", attributes: { status: "active", urls: { customer_portal: "https://ls.example/p" } } } },
  });
  lemonSqueezy.listSubscriptionItems.mockResolvedValue({ data: { data: [{ id: 1 }] } });
  lemonSqueezy.updateSubscriptionItem.mockResolvedValue({ data: {} });
});

describe("the billing switch", () => {
  it("defaults to Lemon Squeezy and refuses unknown providers", () => {
    expect(resolveBillingProvider(undefined)).toBe("lemonsqueezy");
    expect(resolveBillingProvider(" ")).toBe("lemonsqueezy");
    expect(resolveBillingProvider("stripe")).toBe("stripe");
    expect(() => resolveBillingProvider("Stripe")).toThrow(/BILLING_PROVIDER/);
  });

  it("while off, sends every checkout to Lemon Squeezy even when Stripe is configured", async () => {
    const stripe = stripeService();
    const service = new SubscriptionService({} as never, stripe as never);

    await expect(service.createCheckoutOrThrow(checkout)).resolves.toEqual({
      data: { attributes: { url: "https://ls.example/c" } },
    });
    expect(lemonSqueezy.createCheckout).toHaveBeenCalledOnce();
    expect(stripe.createCheckoutUrlOrThrow).not.toHaveBeenCalled();
  });

  it("when on, sends new checkouts to Stripe with the signed workspace", async () => {
    mockEnv.BILLING_PROVIDER = "stripe";
    const stripe = stripeService();
    const service = new SubscriptionService({} as never, stripe as never);

    await expect(service.createCheckoutOrThrow(checkout)).resolves.toEqual({
      data: { attributes: { url: "https://checkout.stripe.com/c/pay/cs_test_1" } },
    });
    expect(lemonSqueezy.createCheckout).not.toHaveBeenCalled();
    expect(stripe.createCheckoutUrlOrThrow).toHaveBeenCalledWith({
      offer: checkout.offer,
      quantity: 2,
      email: "owner@example.invalid",
      workspaceName: "Bergmann",
      companyId: "company-1",
      companySignature: "c".repeat(64),
      returnUrl: checkout.redirectUrl,
      expiresAt: checkout.expiresAt,
      idempotencyKey: `checkout:company-1:${checkout.expiresAt.getTime()}`,
    });
  });

  it("when on without a Stripe key, fails instead of falling back", async () => {
    mockEnv.BILLING_PROVIDER = "stripe";
    const service = new SubscriptionService({} as never, null);

    await expect(service.createCheckoutOrThrow(checkout)).rejects.toThrow("STRIPE_SECRET_KEY is not configured");
    expect(lemonSqueezy.createCheckout).not.toHaveBeenCalled();
  });

  it("routes each bound subscription by its own provider, whatever the switch says", async () => {
    const stripe = stripeService();
    const service = new SubscriptionService({} as never, stripe as never);

    await expect(service.getBillingPortalUrlOrThrowUnscoped("sub_moved")).resolves.toBe(
      "https://billing.stripe.com/p/session/1",
    );
    await service.updateSubscriptionQuantityOrThrow("sub_moved", 4);
    expect(stripe.updateSubscriptionQuantityOrThrow).toHaveBeenCalledWith("sub_moved", 4);

    await expect(service.getBillingPortalUrlOrThrowUnscoped("7001")).resolves.toBe("https://ls.example/p");
    await service.updateSubscriptionQuantityOrThrow("7001", 4);
    expect(lemonSqueezy.updateSubscriptionItem).toHaveBeenCalledWith(1, { quantity: 4 });
    expect(stripe.updateSubscriptionQuantityOrThrow).toHaveBeenCalledOnce();
  });
});
