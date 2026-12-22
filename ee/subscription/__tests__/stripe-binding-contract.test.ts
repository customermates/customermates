import { describe, expect, it } from "vitest";

import { COMMERCIAL_OFFERS } from "@/core/commercial/plan-catalog";
import { stripeTestBindings } from "@/tests/helpers/stripe-subscription";

import { parseStripeBindings, stripeOfferOf } from "../stripe-binding-contract";

describe("Stripe offer bindings", () => {
  it("binds every purchasable monthly offer to one checkout price and one product", () => {
    const bindings = parseStripeBindings(stripeTestBindings);

    expect(Object.keys(bindings.byOffer).sort()).toEqual(COMMERCIAL_OFFERS.map((offer) => offer.id).sort());
    expect(bindings.byOffer["business:monthly"]).toEqual({
      checkoutPriceId: "price_business0001",
      productId: "prod_business",
    });
  });

  it.each([
    ["a missing price", { STRIPE_PRICE_ID_PRO: undefined }, /STRIPE_PRICE_ID_PRO is not configured/],
    ["a variant-shaped ID", { STRIPE_PRICE_ID_PRO: "910002" }, /must contain a Stripe price ID/],
    ["a product ID as price", { STRIPE_PRICE_ID_PRO: "prod_pro" }, /must contain a Stripe price ID/],
    ["a shared price", { STRIPE_PRICE_ID_PRO: "price_starter0001" }, /globally unique/],
    ["a shared product", { STRIPE_PRODUCT_ID_MAX: "prod_pro" }, /globally unique/],
  ])("refuses %s", (_, override, error) => {
    expect(() => parseStripeBindings({ ...stripeTestBindings, ...override })).toThrow(error);
  });

  it("finds the plan of a migrated subscription by its product, whatever price the toolkit created", () => {
    const bindings = parseStripeBindings(stripeTestBindings);

    expect(stripeOfferOf(bindings, { priceId: "price_migrated_123", productId: "prod_max" })?.plan).toBe("max");
    expect(stripeOfferOf(bindings, { priceId: "price_pro0001", productId: null })?.plan).toBe("pro");
    expect(stripeOfferOf(bindings, { priceId: "price_other", productId: "prod_website" })).toBeNull();
  });
});
