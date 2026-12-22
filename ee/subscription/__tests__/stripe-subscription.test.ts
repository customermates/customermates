import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@/generated/prisma";
import { stripeSubscriptionObject } from "@/tests/helpers/stripe-subscription";

import { isStripeSubscriptionId, stripeSubscriptionState } from "../stripe-subscription";

describe("Stripe subscription state", () => {
  it.each([
    ["trialing", false, SubscriptionStatus.trial, true],
    ["active", false, SubscriptionStatus.active, true],
    ["active", true, SubscriptionStatus.cancelled, true],
    ["past_due", false, SubscriptionStatus.pastDue, true],
    ["unpaid", false, SubscriptionStatus.unPaid, false],
    ["paused", false, SubscriptionStatus.unPaid, false],
    ["incomplete", false, SubscriptionStatus.unPaid, false],
    ["incomplete_expired", false, SubscriptionStatus.expired, false],
    ["canceled", false, SubscriptionStatus.expired, false],
  ])("maps %s (cancelling %s) to %s, live %s", (status, cancelAtPeriodEnd, expected, live) => {
    const state = stripeSubscriptionState(stripeSubscriptionObject({ status, cancelAtPeriodEnd }));

    expect(state.status).toBe(expected);
    expect(state.live).toBe(live);
  });

  it("reads seats, price, product and the period end from the subscription item", () => {
    const periodEnd = new Date("2027-03-01T09:30:00Z");
    const state = stripeSubscriptionState(
      stripeSubscriptionObject({ plan: "business", quantity: 7, periodEnd, customer: "cus_abc" }),
    );

    expect(state).toMatchObject({
      quantity: 7,
      priceId: "price_business0001",
      productId: "prod_business",
      itemId: "si_test0001",
      customerId: "cus_abc",
      currentPeriodEnd: periodEnd,
    });
  });

  it("uses the end of a cancelled subscription as its period end", () => {
    const endedAt = new Date("2027-02-02T00:00:00Z");
    const state = stripeSubscriptionState(stripeSubscriptionObject({ status: "canceled", endedAt }));

    expect(state.currentPeriodEnd).toEqual(endedAt);
  });

  it("accepts expanded customers and products", () => {
    const raw = stripeSubscriptionObject({ customer: "cus_x" });
    const expanded = {
      ...raw,
      customer: { id: "cus_x", object: "customer" },
      items: { data: [{ ...raw.items.data[0], price: { id: "price_pro0001", product: { id: "prod_pro" } } }] },
    };

    expect(stripeSubscriptionState(expanded)).toMatchObject({ customerId: "cus_x", productId: "prod_pro" });
  });

  it("refuses a subscription with more than one item", () => {
    const raw = stripeSubscriptionObject({});

    expect(() => stripeSubscriptionState({ ...raw, items: { data: [raw.items.data[0], raw.items.data[0]] } })).toThrow(
      /exactly one item/,
    );
  });

  it("tells Stripe subscription IDs apart from Lemon Squeezy IDs", () => {
    expect(isStripeSubscriptionId("sub_1QxYz")).toBe(true);
    expect(isStripeSubscriptionId("910002")).toBe(false);
    expect(isStripeSubscriptionId("sub_")).toBe(false);
    expect(isStripeSubscriptionId(null)).toBe(false);
  });
});
