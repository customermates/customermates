import type { CommercialOffer } from "@/core/commercial/plan-catalog";

import { z } from "zod";

import { COMMERCIAL_OFFERS } from "@/core/commercial/plan-catalog";

export const STRIPE_SAAS_TAX_CODE = "txcd_10103001";

export const STRIPE_TAX_BEHAVIORS = ["exclusive", "inclusive"] as const;
export type StripeTaxBehavior = (typeof STRIPE_TAX_BEHAVIORS)[number];

export type DesiredStripeOffer = {
  offer: CommercialOffer;
  product: { name: string; taxCode: string; metadata: Record<string, string> };
  price: {
    lookupKey: string;
    currency: string;
    unitAmount: number;
    interval: CommercialOffer["intervalUnit"];
    intervalCount: number;
    taxBehavior: StripeTaxBehavior;
    metadata: Record<string, string>;
  };
};

function planName(plan: CommercialOffer["plan"]): string {
  return `Customermates ${plan.charAt(0).toUpperCase()}${plan.slice(1)}`;
}

export function desiredStripeCatalog(taxBehavior: StripeTaxBehavior): DesiredStripeOffer[] {
  return COMMERCIAL_OFFERS.map((offer) => ({
    offer,
    product: {
      name: planName(offer.plan),
      taxCode: STRIPE_SAAS_TAX_CODE,
      metadata: { app: "customermates", plan: offer.plan },
    },
    price: {
      lookupKey: `customermates_${offer.plan}_${offer.cadence}_${offer.currency.toLowerCase()}`,
      currency: offer.currency.toLowerCase(),
      unitAmount: offer.unitPriceMinor,
      interval: offer.intervalUnit,
      intervalCount: offer.intervalQuantity,
      taxBehavior,
      metadata: { app: "customermates", offer: offer.id },
    },
  }));
}

const StripePriceSnapshot = z.looseObject({
  id: z.string(),
  active: z.boolean(),
  livemode: z.boolean(),
  currency: z.string(),
  unit_amount: z.number().nullable(),
  billing_scheme: z.string(),
  tax_behavior: z.string().nullish(),
  type: z.string(),
  recurring: z
    .looseObject({
      interval: z.string(),
      interval_count: z.number(),
      usage_type: z.string(),
      trial_period_days: z.number().nullish(),
    })
    .nullable(),
  product: z.union([
    z.string(),
    z.looseObject({ id: z.string(), active: z.boolean().optional(), tax_code: z.unknown().optional() }),
  ]),
});

export function stripePriceMismatches(
  raw: unknown,
  desired: DesiredStripeOffer,
  expectation: { livemode: boolean; productId?: string },
): string[] {
  const price = StripePriceSnapshot.parse(raw);
  const mismatches: string[] = [];
  const check = (condition: boolean, message: string) => {
    if (!condition) mismatches.push(message);
  };
  const productId = typeof price.product === "string" ? price.product : price.product.id;

  check(price.livemode === expectation.livemode, `price must be in ${expectation.livemode ? "live" : "test"} mode`);
  check(price.active, "price must be active");
  check(price.type === "recurring", "price must be recurring");
  check(price.billing_scheme === "per_unit", "price must be billed per seat");
  check(price.currency === desired.price.currency, `currency must be ${desired.price.currency}`);
  check(price.unit_amount === desired.price.unitAmount, `unit amount must be ${desired.price.unitAmount} cents`);
  check(price.recurring?.interval === desired.price.interval, `interval must be ${desired.price.interval}`);
  check(price.recurring?.interval_count === desired.price.intervalCount, "interval count must be one");
  check(price.recurring?.usage_type === "licensed", "usage-based pricing must be off");
  check(!price.recurring?.trial_period_days, "provider trial must be off; the app owns the trial");
  check(price.tax_behavior === desired.price.taxBehavior, `tax behaviour must be ${desired.price.taxBehavior}`);
  if (expectation.productId) check(productId === expectation.productId, "price must belong to the bound product");

  return mismatches;
}
