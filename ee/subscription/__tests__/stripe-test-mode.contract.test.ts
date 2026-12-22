import type { NextRequest } from "next/server";

import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { SubscriptionStatus } from "@/generated/prisma";
import { stripeSignatureHeader } from "@/tests/helpers/stripe-subscription";

import { desiredStripeCatalog, stripePriceMismatches } from "../stripe-catalog";
import { parseStripeBindings, type StripeBindingEnvironment } from "../stripe-binding-contract";
import { StripeBillingService } from "../stripe-billing.service";
import { createStripeClient } from "../stripe-client";

const KEY = process.env.STRIPE_CONTRACT_SECRET_KEY?.trim() ?? "";
const ENABLED = KEY.startsWith("sk_test_") || KEY.startsWith("rk_test_");
const WEBHOOK_SECRET = "whsec_contract_local";

const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud",
  STRIPE_WEBHOOK_SECRET: "whsec_contract_local",
  STRIPE_SECRET_KEY: "sk_test_contract",
}));
const mockProcess = vi.hoisted(() => vi.fn());
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/di", () => ({ getProcessStripeWebhookInteractor: () => ({ invoke: mockProcess }) }));

describe.skipIf(!ENABLED)("Stripe test-mode contract (STRIPE_CONTRACT_SECRET_KEY)", () => {
  const stripe = new Stripe(KEY || "sk_test_unused", { maxNetworkRetries: 2 });
  const startedAt = Math.floor(Date.now() / 1000) - 5;
  const companyId = `contract-${Date.now()}`;
  let service: StripeBillingService;
  let customerId = "";
  let subscriptionId = "";

  beforeAll(async () => {
    const environment: Record<string, string> = {};
    for (const desired of desiredStripeCatalog("exclusive")) {
      const [price] = (
        await stripe.prices.list({ lookup_keys: [desired.price.lookupKey], expand: ["data.product"], limit: 1 })
      ).data;
      if (!price)
        throw new Error(`Run yarn billing:stripe-catalog --create first; ${desired.price.lookupKey} is missing`);
      expect(stripePriceMismatches(price, desired, { livemode: false })).toEqual([]);
      const plan = desired.offer.plan.toUpperCase();
      environment[`STRIPE_PRICE_ID_${plan}`] = price.id;
      environment[`STRIPE_PRODUCT_ID_${plan}`] = typeof price.product === "string" ? price.product : price.product.id;
    }
    const bindings = parseStripeBindings(environment as StripeBindingEnvironment);
    const repo = { writeSubscriptionUnscoped: vi.fn().mockResolvedValue(true) };
    service = new StripeBillingService(
      repo as never,
      createStripeClient(KEY),
      { managedPayments: false, automaticTax: false, portalConfigurationId: undefined },
      () => bindings,
    );

    const customer = await stripe.customers.create({
      email: `${companyId}@example.invalid`,
      metadata: { app: "customermates", purpose: "contract-test" },
    });
    customerId = customer.id;
    const subscription = await stripe.subscriptions.create({
      customer: customerId,
      items: [{ price: bindings.byOffer["business:monthly"].checkoutPriceId, quantity: 2 }],
      collection_method: "send_invoice",
      days_until_due: 30,
      metadata: { company_id: companyId, company_signature: "d".repeat(64) },
    });
    subscriptionId = subscription.id;
  }, 60_000);

  afterAll(async () => {
    if (subscriptionId) await stripe.subscriptions.cancel(subscriptionId).catch(() => undefined);
    if (customerId) await stripe.customers.del(customerId).catch(() => undefined);
  }, 60_000);

  it("reads a real subscription into the workspace state", async () => {
    const state = await service.getSubscriptionOrThrowUnscoped(subscriptionId);

    expect(state).toMatchObject({
      id: subscriptionId,
      customerId,
      status: SubscriptionStatus.active,
      live: true,
      quantity: 2,
      metadata: { company_id: companyId },
    });
    expect(service.offerOf(state)?.plan).toBe("business");
    expect(state.currentPeriodEnd?.getTime() ?? 0).toBeGreaterThan(Date.now());
  });

  it("changes the seats on the real subscription item", async () => {
    await service.updateSubscriptionQuantityOrThrow(subscriptionId, 3);

    expect((await service.getSubscriptionOrThrowUnscoped(subscriptionId)).quantity).toBe(3);
  });

  it("opens a real customer portal session for the subscription's customer", async () => {
    await expect(service.getBillingPortalUrlOrThrowUnscoped(subscriptionId)).resolves.toMatch(
      /^https:\/\/billing\.stripe\.com\//,
    );
  });

  it("reads a cancellation at period end as cancelled with access until the period end", async () => {
    await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });
    const state = await service.getSubscriptionOrThrowUnscoped(subscriptionId);

    expect(state.status).toBe(SubscriptionStatus.cancelled);
    expect(state.live).toBe(true);
  });

  it("passes Stripe's real event and invoice payloads through the signed webhook route", async () => {
    const { POST } = await import("@/app/api/webhooks/stripe/route");
    mockProcess.mockResolvedValue("applied");
    const events = await stripe.events.list({
      type: "customer.subscription.updated",
      created: { gte: startedAt },
      limit: 100,
    });
    const event = events.data.find((candidate) => (candidate.data.object as { id: string }).id === subscriptionId);
    if (!event) throw new Error("Stripe emitted no customer.subscription.updated for the contract subscription");
    const [invoice] = (await stripe.invoices.list({ subscription: subscriptionId, limit: 1 })).data;
    const failed = { ...event, id: "evt_contract_invoice", type: "invoice.payment_failed", data: { object: invoice } };

    for (const payload of [event, failed]) {
      const body = JSON.stringify(payload);
      const request = {
        headers: {
          get: (name: string) => (name === "stripe-signature" ? stripeSignatureHeader(WEBHOOK_SECRET, body) : null),
        },
        text: () => Promise.resolve(body),
      } as unknown as NextRequest;
      expect((await POST(request)).status).toBe(200);
    }

    expect(mockProcess.mock.calls.map(([call]) => call)).toEqual([
      {
        kind: "subscription",
        eventType: "customer.subscription.updated",
        subscriptionId,
        claim: { companyId, signature: "d".repeat(64) },
      },
      {
        kind: "payment",
        eventType: "invoice.payment_failed",
        subscriptionId,
        claim: { companyId, signature: "d".repeat(64) },
      },
    ]);
  });

  it("reads an ended subscription as expired", async () => {
    await stripe.subscriptions.cancel(subscriptionId);
    const state = await service.getSubscriptionOrThrowUnscoped(subscriptionId);

    expect(state.status).toBe(SubscriptionStatus.expired);
    expect(state.live).toBe(false);
  });
});
