import { beforeEach, describe, expect, it, vi } from "vitest";

import { SubscriptionStatus } from "@/generated/prisma";
import { PLAN_CATALOG } from "@/core/commercial/plan-catalog";
import { stripeSubscriptionObject, stripeTestBindings } from "@/tests/helpers/stripe-subscription";

import { parseStripeBindings } from "../stripe-binding-contract";
import { StripeBillingService, type StripeBillingSettings } from "../stripe-billing.service";

const SETTINGS: StripeBillingSettings = {
  managedPayments: false,
  automaticTax: false,
  portalConfigurationId: undefined,
};

function setup(settings: Partial<StripeBillingSettings> = {}, subscription = stripeSubscriptionObject({})) {
  const client = {
    checkout: {
      sessions: { create: vi.fn().mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_test_1" }) },
    },
    subscriptions: {
      retrieve: vi.fn().mockResolvedValue(subscription),
      update: vi.fn().mockResolvedValue(subscription),
      search: vi.fn().mockResolvedValue({ data: [subscription], has_more: false, next_page: null }),
    },
    billingPortal: {
      sessions: { create: vi.fn().mockResolvedValue({ url: "https://billing.stripe.com/p/session/1" }) },
    },
  };
  const repo = { writeSubscriptionUnscoped: vi.fn().mockResolvedValue(true) };
  const service = new StripeBillingService(repo as never, client as never, { ...SETTINGS, ...settings }, () =>
    parseStripeBindings(stripeTestBindings),
  );
  return { client, repo, service };
}

function checkout(service: StripeBillingService, expiresAt = new Date(Date.now() + 15 * 60 * 1000)) {
  return service.createCheckoutUrlOrThrow({
    offer: PLAN_CATALOG.business.offers.monthly,
    quantity: 4,
    email: "owner@example.invalid",
    workspaceName: "Bergmann Steuern",
    companyId: "company-1",
    companySignature: "a".repeat(64),
    returnUrl: "https://customermates.com/en/w/acme/settings/billing",
    expiresAt,
    idempotencyKey: "checkout:company-1:1",
  });
}

beforeEach(() => vi.clearAllMocks());

describe("Stripe checkout", () => {
  it("sells the bound monthly price per seat and signs the workspace on session and subscription", async () => {
    const { client, service } = setup();

    await expect(checkout(service)).resolves.toBe("https://checkout.stripe.com/c/pay/cs_test_1");

    const [params, options] = client.checkout.sessions.create.mock.calls[0];
    const metadata = { company_id: "company-1", company_signature: "a".repeat(64) };
    expect(params).toMatchObject({
      mode: "subscription",
      line_items: [{ price: "price_business0001", quantity: 4 }],
      client_reference_id: "company-1",
      customer_email: "owner@example.invalid",
      success_url: "https://customermates.com/en/w/acme/settings/billing",
      cancel_url: "https://customermates.com/en/w/acme/settings/billing",
      metadata,
      subscription_data: { metadata, description: "Bergmann Steuern" },
    });
    expect(params).not.toHaveProperty("subscription_data.trial_period_days");
    expect(params).not.toHaveProperty("automatic_tax");
    expect(params).not.toHaveProperty("managed_payments");
    expect(options).toEqual({ idempotencyKey: "checkout:company-1:1" });
  });

  it("keeps the session open for Stripe's minimum of 30 minutes", async () => {
    const { client, service } = setup();
    const before = Date.now();

    await checkout(service);

    const { expires_at: expiresAt } = client.checkout.sessions.create.mock.calls[0][0];
    expect(expiresAt * 1000).toBeGreaterThanOrEqual(before + 31 * 60 * 1000);
  });

  it("collects tax and tax IDs through Stripe Tax when we are the seller", async () => {
    const { client, service } = setup({ automaticTax: true });

    await checkout(service);

    expect(client.checkout.sessions.create.mock.calls[0][0]).toMatchObject({
      automatic_tax: { enabled: true },
      tax_id_collection: { enabled: true },
      billing_address_collection: "required",
    });
  });

  it("enables Managed Payments without the tax parameters Stripe refuses for it", async () => {
    const { client, service } = setup({ managedPayments: true, automaticTax: true });

    await checkout(service);

    const params = client.checkout.sessions.create.mock.calls[0][0];
    expect(params).toMatchObject({ managed_payments: { enabled: true } });
    expect(params).not.toHaveProperty("automatic_tax");
    expect(params).not.toHaveProperty("tax_id_collection");
  });

  it("fails without a key instead of starting a checkout elsewhere", async () => {
    const service = new StripeBillingService({} as never, null, SETTINGS, () =>
      parseStripeBindings(stripeTestBindings),
    );

    expect(service.isConfigured).toBe(false);
    await expect(checkout(service)).rejects.toThrow("STRIPE_SECRET_KEY is not configured");
  });
});

describe("Stripe seats, portal and search", () => {
  it("changes the seat count on the subscription item with prorations on the next invoice", async () => {
    const { client, service } = setup();

    await service.updateSubscriptionQuantityOrThrow("sub_123", 5);

    expect(client.subscriptions.update).toHaveBeenCalledWith("sub_123", {
      items: [{ id: "si_test0001", quantity: 5 }],
      proration_behavior: "create_prorations",
    });
  });

  it("leaves an unchanged seat count alone", async () => {
    const { client, service } = setup({}, stripeSubscriptionObject({ quantity: 3 }));

    await service.updateSubscriptionQuantityOrThrow("sub_123", 3);

    expect(client.subscriptions.update).not.toHaveBeenCalled();
  });

  it("opens the customer portal of the subscription's customer with the configured portal", async () => {
    const { client, service } = setup(
      { portalConfigurationId: "bpc_123" },
      stripeSubscriptionObject({ customer: "cus_payer" }),
    );

    await expect(service.getBillingPortalUrlOrThrowUnscoped("sub_123")).resolves.toBe(
      "https://billing.stripe.com/p/session/1",
    );
    expect(client.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: "cus_payer",
      configuration: "bpc_123",
    });
  });

  it("searches a workspace's subscriptions by its signed metadata and refuses odd IDs", async () => {
    const { client, service } = setup();

    await expect(service.listWorkspaceSubscriptionsOrThrowUnscoped("0b3f-company")).resolves.toHaveLength(1);
    expect(client.subscriptions.search.mock.calls[0][0]).toMatchObject({
      query: "metadata['company_id']:'0b3f-company'",
    });
    await expect(service.listWorkspaceSubscriptionsOrThrowUnscoped("x' OR status:'active")).rejects.toThrow(
      /cannot be used/,
    );
  });
});

describe("syncing a Stripe subscription into the workspace", () => {
  it("binds the subscription, the plan of its product and the seats", async () => {
    const { repo, service } = setup();
    const state = await setup(
      {},
      stripeSubscriptionObject({ id: "sub_new", plan: "max", quantity: 6 }),
    ).service.getSubscriptionOrThrowUnscoped("sub_new");

    const synced = await service.syncSubscription(
      { companyId: "company-1", plan: "pro", lemonSqueezyId: null, status: SubscriptionStatus.trial },
      state,
    );

    expect(repo.writeSubscriptionUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "company-1",
        expectedLemonSqueezyId: null,
        lemonSqueezyId: "sub_new",
        lemonSqueezyVariantId: "price_max0001",
        status: SubscriptionStatus.active,
        plan: "max",
        quantity: 6,
        checkoutStartedAt: null,
      }),
    );
    expect(synced).toEqual({
      companyId: "company-1",
      changedPlan: "max",
      active: true,
      becameActive: true,
      plan: "max",
    });
  });

  it("keeps the workspace plan for a product that is not one of the four plans", async () => {
    const { repo, service } = setup();
    const state = await setup(
      {},
      stripeSubscriptionObject({ productId: "prod_unknown", priceId: "price_unknown" }),
    ).service.getSubscriptionOrThrowUnscoped("sub_x");

    await service.syncSubscription({ companyId: "company-1", plan: "business", lemonSqueezyId: state.id }, state);

    expect(repo.writeSubscriptionUnscoped).toHaveBeenCalledWith(expect.objectContaining({ plan: "business" }));
  });

  it("reports a lost race on the binding instead of writing", async () => {
    const { repo, service } = setup();
    repo.writeSubscriptionUnscoped.mockResolvedValue(false);
    const state = await service.getSubscriptionOrThrowUnscoped("sub_x");

    await expect(
      service.syncSubscription({ companyId: "company-1", plan: "pro", lemonSqueezyId: "sub_other" }, state),
    ).resolves.toBeNull();
  });
});
