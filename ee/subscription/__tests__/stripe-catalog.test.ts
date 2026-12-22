import { describe, expect, it } from "vitest";

import { COMMERCIAL_OFFERS } from "@/core/commercial/plan-catalog";

import { desiredStripeCatalog, stripePriceMismatches } from "../stripe-catalog";

function stripePrice(overrides: Record<string, unknown> = {}) {
  return {
    id: "price_1",
    active: true,
    livemode: false,
    currency: "eur",
    unit_amount: 6_900,
    billing_scheme: "per_unit",
    tax_behavior: "exclusive",
    type: "recurring",
    recurring: { interval: "month", interval_count: 1, usage_type: "licensed", trial_period_days: null },
    product: { id: "prod_business" },
    ...overrides,
  };
}

function businessOffer() {
  const business = desiredStripeCatalog("exclusive").find((entry) => entry.offer.plan === "business");
  if (!business) throw new Error("The catalog has no Business offer");
  return business;
}

describe("Stripe catalog from the plan catalog", () => {
  it("maps every self-serve offer one to one, with the catalog's own amount, currency and interval", () => {
    const catalog = desiredStripeCatalog("exclusive");

    expect(catalog).toHaveLength(COMMERCIAL_OFFERS.length);
    for (const [index, offer] of COMMERCIAL_OFFERS.entries()) {
      expect(catalog[index].price).toMatchObject({
        unitAmount: offer.unitPriceMinor,
        currency: offer.currency.toLowerCase(),
        interval: offer.intervalUnit,
        intervalCount: offer.intervalQuantity,
        lookupKey: `customermates_${offer.plan}_monthly_eur`,
      });
      expect(catalog[index].product.taxCode).toBe("txcd_10103001");
    }
  });

  it("accepts a Stripe price that matches its offer", () => {
    const business = businessOffer();

    expect(stripePriceMismatches(stripePrice(), business, { livemode: false, productId: "prod_business" })).toEqual([]);
  });

  it("names every difference from the catalog", () => {
    const business = businessOffer();
    const mismatches = stripePriceMismatches(
      stripePrice({
        livemode: true,
        unit_amount: 5_900,
        tax_behavior: "inclusive",
        recurring: { interval: "year", interval_count: 1, usage_type: "metered", trial_period_days: 14 },
        product: "prod_other",
      }),
      business,
      { livemode: false, productId: "prod_business" },
    );

    expect(mismatches).toEqual([
      "price must be in test mode",
      "unit amount must be 6900 cents",
      "interval must be month",
      "usage-based pricing must be off",
      "provider trial must be off; the app owns the trial",
      "tax behaviour must be exclusive",
      "price must belong to the bound product",
    ]);
  });
});
