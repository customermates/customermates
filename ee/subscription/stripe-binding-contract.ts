import type { CommercialOffer, OfferId } from "@/core/commercial/plan-catalog";

import { COMMERCIAL_OFFERS } from "@/core/commercial/plan-catalog";

export const STRIPE_PRICE_ENV_KEYS = {
  "starter:monthly": "STRIPE_PRICE_ID_STARTER",
  "pro:monthly": "STRIPE_PRICE_ID_PRO",
  "business:monthly": "STRIPE_PRICE_ID_BUSINESS",
  "max:monthly": "STRIPE_PRICE_ID_MAX",
} as const satisfies Record<OfferId, string>;

export const STRIPE_PRODUCT_ENV_KEYS = {
  "starter:monthly": "STRIPE_PRODUCT_ID_STARTER",
  "pro:monthly": "STRIPE_PRODUCT_ID_PRO",
  "business:monthly": "STRIPE_PRODUCT_ID_BUSINESS",
  "max:monthly": "STRIPE_PRODUCT_ID_MAX",
} as const satisfies Record<OfferId, string>;

type PriceEnvKey = (typeof STRIPE_PRICE_ENV_KEYS)[OfferId];
type ProductEnvKey = (typeof STRIPE_PRODUCT_ENV_KEYS)[OfferId];

export type StripeBindingEnvironment = Record<PriceEnvKey | ProductEnvKey, string | undefined>;

export type StripeBindings = {
  byOffer: Record<OfferId, { checkoutPriceId: string; productId: string }>;
  byPrice: ReadonlyMap<string, CommercialOffer>;
  byProduct: ReadonlyMap<string, CommercialOffer>;
};

const PRICE_ID = /^price_[A-Za-z0-9]{1,200}$/;
const PRODUCT_ID = /^prod_[A-Za-z0-9]{1,200}$/;

function parseId(value: string | undefined, envKey: string, pattern: RegExp, offerId: OfferId): string {
  const id = value?.trim();
  if (!id) throw new Error(`${envKey} is not configured for ${offerId}`);
  if (!pattern.test(id))
    throw new Error(`${envKey} must contain a Stripe ${pattern === PRICE_ID ? "price" : "product"} ID`);
  return id;
}

export function parseStripeBindings(input: StripeBindingEnvironment): StripeBindings {
  const byOffer = {} as StripeBindings["byOffer"];
  const byPrice = new Map<string, CommercialOffer>();
  const byProduct = new Map<string, CommercialOffer>();

  for (const offer of COMMERCIAL_OFFERS) {
    const checkoutPriceId = parseId(
      input[STRIPE_PRICE_ENV_KEYS[offer.id]],
      STRIPE_PRICE_ENV_KEYS[offer.id],
      PRICE_ID,
      offer.id,
    );
    const productId = parseId(
      input[STRIPE_PRODUCT_ENV_KEYS[offer.id]],
      STRIPE_PRODUCT_ENV_KEYS[offer.id],
      PRODUCT_ID,
      offer.id,
    );
    if (byPrice.has(checkoutPriceId)) throw new Error("Stripe price bindings must be globally unique");
    if (byProduct.has(productId)) throw new Error("Stripe product bindings must be globally unique");

    byPrice.set(checkoutPriceId, offer);
    byProduct.set(productId, offer);
    byOffer[offer.id] = { checkoutPriceId, productId };
  }

  return { byOffer, byPrice, byProduct };
}

export function stripeOfferOf(
  bindings: StripeBindings,
  item: { priceId: string | null; productId: string | null },
): CommercialOffer | null {
  if (item.productId) {
    const byProduct = bindings.byProduct.get(item.productId);
    if (byProduct) return byProduct;
  }
  return item.priceId ? (bindings.byPrice.get(item.priceId) ?? null) : null;
}
