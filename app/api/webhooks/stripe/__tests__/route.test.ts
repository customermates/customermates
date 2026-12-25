import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "whsec_route_test";

const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud" as "cloud" | "demo" | "self-hosted",
  STRIPE_WEBHOOK_SECRET: "whsec_route_test" as string | undefined,
  STRIPE_SECRET_KEY: "sk_test_route" as string | undefined,
}));

vi.mock("@/env", () => ({ env: mockEnv }));

const mockProcess = vi.fn().mockResolvedValue("applied");

vi.mock("@/core/di", () => ({
  getProcessStripeWebhookInteractor: () => ({ invoke: mockProcess }),
}));

const { POST } = await import("../route");
const { stripeEvent, stripeSignatureHeader, stripeSubscriptionObject } = await import(
  "@/tests/helpers/stripe-subscription"
);

function request(body: string, signature: string | null = stripeSignatureHeader(SECRET, body)) {
  return {
    headers: { get: (key: string) => (key === "stripe-signature" ? signature : null) },
    text: vi.fn(() => Promise.resolve(body)),
  } as unknown as NextRequest & { text: ReturnType<typeof vi.fn> };
}

function post(payload: unknown) {
  return POST(request(JSON.stringify(payload)));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockEnv.APP_MODE = "cloud";
  mockEnv.STRIPE_WEBHOOK_SECRET = SECRET;
  mockEnv.STRIPE_SECRET_KEY = "sk_test_route";
  mockProcess.mockResolvedValue("applied");
});

describe("Stripe webhook route", () => {
  it.each([
    ["self-hosted", { APP_MODE: "self-hosted" as const }],
    ["demo", { APP_MODE: "demo" as const }],
    ["no webhook secret, the switch is off", { STRIPE_WEBHOOK_SECRET: undefined }],
    ["no API key, the switch is off", { STRIPE_SECRET_KEY: undefined }],
  ])("answers 404 without reading the body on %s", async (_, override) => {
    Object.assign(mockEnv, override);
    const pending = request("{}");

    const response = await POST(pending);

    expect(response.status).toBe(404);
    expect(pending.text).not.toHaveBeenCalled();
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it("refuses a missing or wrong signature", async () => {
    const body = JSON.stringify(stripeEvent("customer.subscription.updated", stripeSubscriptionObject({})));

    expect((await POST(request(body, null))).status).toBe(401);
    expect((await POST(request(body, stripeSignatureHeader("whsec_other", body)))).status).toBe(401);
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it("answers 400 for a correctly signed body that is not JSON", async () => {
    expect((await POST(request("{nope"))).status).toBe(400);
  });

  it("passes a subscription event with its signed workspace claim", async () => {
    const subscription = stripeSubscriptionObject({
      id: "sub_route",
      metadata: { company_id: "company-1", company_signature: "a".repeat(64) },
    });

    const response = await post(stripeEvent("customer.subscription.updated", subscription));

    expect(response.status).toBe(200);
    expect(mockProcess).toHaveBeenCalledWith({
      kind: "subscription",
      eventType: "customer.subscription.updated",
      subscriptionId: "sub_route",
      claim: { companyId: "company-1", signature: "a".repeat(64) },
    });
  });

  it("reads the subscription of a completed subscription checkout", async () => {
    await post(
      stripeEvent("checkout.session.completed", {
        id: "cs_test_1",
        object: "checkout.session",
        mode: "subscription",
        subscription: "sub_checkout",
        metadata: { company_id: "company-1", company_signature: "b".repeat(64) },
      }),
    );

    expect(mockProcess).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "subscription", subscriptionId: "sub_checkout" }),
    );
  });

  it("ignores one-off checkouts of the websites that share the Stripe account", async () => {
    const response = await post(
      stripeEvent("checkout.session.completed", { id: "cs_site", object: "checkout.session", mode: "payment" }),
    );

    expect(await response.json()).toEqual({ ignored: true });
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it.each(["invoice.paid", "invoice.payment_failed", "invoice.payment_action_required"])(
    "passes %s as a payment of the invoice's subscription",
    async (type) => {
      await post(
        stripeEvent(type, {
          id: "in_1",
          object: "invoice",
          parent: { subscription_details: { subscription: "sub_invoice", metadata: {} } },
        }),
      );

      expect(mockProcess).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "payment", eventType: type, subscriptionId: "sub_invoice", claim: null }),
      );
    },
  );

  it("ignores events of the other mode, so test events never touch production", async () => {
    const response = await post(stripeEvent("customer.subscription.updated", stripeSubscriptionObject({}), true));

    expect(await response.json()).toEqual({ ignored: true });
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it("ignores event types it does not handle", async () => {
    const response = await post(stripeEvent("charge.refunded", { id: "ch_1", object: "charge" }));

    expect(await response.json()).toEqual({ ignored: true });
  });

  it("answers 503 so Stripe retries a deferred event", async () => {
    mockProcess.mockResolvedValue("deferred");

    const response = await post(stripeEvent("customer.subscription.created", stripeSubscriptionObject({})));

    expect(response.status).toBe(503);
  });
});
