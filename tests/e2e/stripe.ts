import type { APIRequestContext, Page } from "@playwright/test";

import { expect } from "@playwright/test";

import {
  stripeEvent,
  stripeSignatureHeader,
  stripeSubscriptionObject,
  stripeWorkspaceMetadata,
} from "../helpers/stripe-subscription";
import { localE2eEnvironment } from "./local-environment";
import {
  localStripeCheckoutOrigin,
  localStripePortalOrigin,
  localStripePrices,
  localStripeProducts,
  localStripeWebhookSecret,
  newLocalStripeId,
  readLocalStripeCheckouts,
  readLocalStripePortalSessions,
  readLocalStripeSubscription,
  writeLocalStripeSubscription,
} from "./local-stripe-provider.mjs";

export type StripePlan = keyof typeof localStripePrices;

type StoredStripeSubscription = ReturnType<typeof stripeSubscriptionObject> & {
  quantityUpdates?: Array<{ quantity: number; proration: string }>;
};

export type LocalStripeCheckout = {
  id: string;
  price: string;
  quantity: number;
  clientReferenceId: string | null;
  customerEmail: string | null;
  successUrl: string | null;
  cancelUrl: string | null;
  expiresAt: number;
  metadata: Record<string, string>;
  subscriptionMetadata: Record<string, string>;
  subscriptionDescription: string | null;
  automaticTax: string | null;
  taxIdCollection: string | null;
  managedPayments: string | null;
  idempotencyKey: string | null;
  url: string;
};

export const billingWithStripe = process.env.CRM_E2E_BILLING_PROVIDER === "stripe";

function providerDirectory() {
  return localE2eEnvironment().providerDirectory;
}

export function stripeCheckoutsFor(companyId: string): LocalStripeCheckout[] {
  return (readLocalStripeCheckouts(providerDirectory()) as LocalStripeCheckout[]).filter(
    (checkout) => checkout.clientReferenceId === companyId,
  );
}

export function stripePortalSessionsFor(customer: string): Array<{ url: string; configuration: string | null }> {
  return (
    readLocalStripePortalSessions(providerDirectory()) as Array<{
      customer: string;
      url: string;
      configuration: string | null;
    }>
  ).filter((session) => session.customer === customer);
}

export function stripeSubscription(subscriptionId: string): StoredStripeSubscription {
  const stored = readLocalStripeSubscription(providerDirectory(), subscriptionId) as StoredStripeSubscription | null;
  if (!stored) throw new Error(`The local Stripe provider has no subscription ${subscriptionId}`);
  return stored;
}

export function startStripeSubscription(
  companyId: string,
  plan: StripePlan,
  quantity: number,
  options: { status?: string; createdAt?: Date } = {},
) {
  const subscription = stripeSubscriptionObject({
    id: newLocalStripeId("sub"),
    status: options.status ?? "active",
    priceId: localStripePrices[plan],
    productId: localStripeProducts[plan],
    quantity,
    createdAt: options.createdAt ?? new Date(),
    periodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    customer: newLocalStripeId("cus"),
    metadata: stripeWorkspaceMetadata(companyId, process.env.BETTER_AUTH_SECRET as string),
  });
  writeLocalStripeSubscription(providerDirectory(), subscription);
  return subscription;
}

export function changeStripeSubscription(
  subscriptionId: string,
  change: { plan?: StripePlan; status?: string; cancelAtPeriodEnd?: boolean; endedAt?: Date },
) {
  const current = stripeSubscription(subscriptionId);
  const item = current.items.data[0];
  const next: StoredStripeSubscription = {
    ...current,
    ...(change.status ? { status: change.status } : {}),
    ...(change.cancelAtPeriodEnd === undefined
      ? {}
      : {
          cancel_at_period_end: change.cancelAtPeriodEnd,
          cancel_at: change.cancelAtPeriodEnd ? item.current_period_end : null,
        }),
    ...(change.endedAt ? { ended_at: Math.floor(change.endedAt.getTime() / 1000) } : {}),
    items: {
      ...current.items,
      data: [
        change.plan
          ? {
              ...item,
              price: { ...item.price, id: localStripePrices[change.plan], product: localStripeProducts[change.plan] },
            }
          : item,
      ],
    },
  };
  writeLocalStripeSubscription(providerDirectory(), next);
  return next;
}

export async function postStripeEvent(
  request: APIRequestContext,
  type: string,
  object: Record<string, unknown>,
  secret = localStripeWebhookSecret(process.env.BETTER_AUTH_SECRET),
) {
  const body = JSON.stringify(stripeEvent(type, object));
  return request.post("/api/webhooks/stripe", {
    data: body,
    headers: { "content-type": "application/json", "stripe-signature": stripeSignatureHeader(secret, body) },
  });
}

export async function deliverStripeEvent(
  request: APIRequestContext,
  type: string,
  object: Record<string, unknown>,
  outcome: Record<string, boolean> = { success: true },
) {
  const response = await postStripeEvent(request, type, object);
  expect(response.status(), await response.text()).toBe(200);
  expect(await response.json()).toEqual(outcome);
}

export function completedCheckout(checkout: LocalStripeCheckout, subscriptionId: string) {
  return {
    id: checkout.id,
    object: "checkout.session",
    mode: "subscription",
    status: "complete",
    subscription: subscriptionId,
    client_reference_id: checkout.clientReferenceId,
    metadata: checkout.metadata,
  };
}

export function failedInvoice(subscription: StoredStripeSubscription) {
  return {
    id: newLocalStripeId("in"),
    object: "invoice",
    status: "open",
    attempt_count: 1,
    parent: {
      type: "subscription_details",
      subscription_details: { subscription: subscription.id, metadata: subscription.metadata },
    },
  };
}

export async function stubStripePages(page: Page) {
  const visited: string[] = [];
  for (const origin of [localStripeCheckoutOrigin, localStripePortalOrigin]) {
    await page.route(`${origin}/**`, async (route) => {
      visited.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: '<!doctype html><html lang="en"><head><title>Stripe</title></head><body><h1>Local Stripe stub</h1></body></html>',
      });
    });
  }
  return visited;
}
