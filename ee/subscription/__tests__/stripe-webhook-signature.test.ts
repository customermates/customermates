import Stripe from "stripe";
import { describe, expect, it } from "vitest";

import { stripeSignatureHeader } from "@/tests/helpers/stripe-subscription";

import { verifyStripeSignature } from "../stripe-webhook-signature";

const SECRET = "whsec_test_customermates";
const PAYLOAD = JSON.stringify({ id: "evt_1", type: "customer.subscription.updated" });

describe("Stripe webhook signature", () => {
  it("accepts the header Stripe's own library generates", () => {
    const stripe = new Stripe("sk_test_unused");
    const header = stripe.webhooks.generateTestHeaderString({ payload: PAYLOAD, secret: SECRET });

    expect(verifyStripeSignature({ secret: SECRET, payload: PAYLOAD, header })).toBe(true);
  });

  it("produces headers Stripe's own library accepts", () => {
    const stripe = new Stripe("sk_test_unused");
    const header = stripeSignatureHeader(SECRET, PAYLOAD);

    expect(stripe.webhooks.constructEvent(PAYLOAD, header, SECRET)).toMatchObject({ id: "evt_1" });
  });

  it("accepts any matching v1 signature during a secret rotation", () => {
    const now = Math.floor(Date.now() / 1000);
    const valid = stripeSignatureHeader(SECRET, PAYLOAD, now).split(",")[1];
    const header = `t=${now},v1=${"0".repeat(64)},${valid},v0=${"1".repeat(64)}`;

    expect(verifyStripeSignature({ secret: SECRET, payload: PAYLOAD, header })).toBe(true);
  });

  it.each([
    ["another secret", () => stripeSignatureHeader("whsec_other", PAYLOAD)],
    ["a changed body", () => stripeSignatureHeader(SECRET, `${PAYLOAD} `)],
    ["an old timestamp", () => stripeSignatureHeader(SECRET, PAYLOAD, Math.floor(Date.now() / 1000) - 301)],
    ["no timestamp", () => stripeSignatureHeader(SECRET, PAYLOAD).split(",")[1]],
    ["only a v0 scheme", () => stripeSignatureHeader(SECRET, PAYLOAD).replace("v1=", "v0=")],
    ["garbage", () => "nonsense"],
  ])("refuses %s", (_, header) => {
    expect(verifyStripeSignature({ secret: SECRET, payload: PAYLOAD, header: header() })).toBe(false);
  });
});
