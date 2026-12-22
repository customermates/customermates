import "server-only";

import type { CommercialOffer } from "@/core/commercial/plan-catalog";

import { env } from "@/env";
import {
  parseStripeBindings,
  stripeOfferOf,
  type StripeBindingEnvironment,
  type StripeBindings,
} from "./stripe-binding-contract";

function runtimeBindingEnvironment(): StripeBindingEnvironment {
  return {
    STRIPE_PRICE_ID_STARTER: env.STRIPE_PRICE_ID_STARTER,
    STRIPE_PRICE_ID_PRO: env.STRIPE_PRICE_ID_PRO,
    STRIPE_PRICE_ID_BUSINESS: env.STRIPE_PRICE_ID_BUSINESS,
    STRIPE_PRICE_ID_MAX: env.STRIPE_PRICE_ID_MAX,
    STRIPE_PRODUCT_ID_STARTER: env.STRIPE_PRODUCT_ID_STARTER,
    STRIPE_PRODUCT_ID_PRO: env.STRIPE_PRODUCT_ID_PRO,
    STRIPE_PRODUCT_ID_BUSINESS: env.STRIPE_PRODUCT_ID_BUSINESS,
    STRIPE_PRODUCT_ID_MAX: env.STRIPE_PRODUCT_ID_MAX,
  };
}

export function runtimeStripeBindings(input: StripeBindingEnvironment = runtimeBindingEnvironment()): StripeBindings {
  return parseStripeBindings(input);
}

export function offerToStripePrice(offer: CommercialOffer, bindings = runtimeStripeBindings()): string {
  return bindings.byOffer[offer.id].checkoutPriceId;
}

export function stripeItemToOffer(
  item: { priceId: string | null; productId: string | null },
  bindings = runtimeStripeBindings(),
): CommercialOffer | null {
  return stripeOfferOf(bindings, item);
}
