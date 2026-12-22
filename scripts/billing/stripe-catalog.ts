import "dotenv/config";

import { parseArgs } from "node:util";

import Stripe from "stripe";

import {
  desiredStripeCatalog,
  stripePriceMismatches,
  STRIPE_TAX_BEHAVIORS,
  type DesiredStripeOffer,
  type StripeTaxBehavior,
} from "@/ee/subscription/stripe-catalog";
import {
  parseStripeBindings,
  STRIPE_PRICE_ENV_KEYS,
  STRIPE_PRODUCT_ENV_KEYS,
  type StripeBindingEnvironment,
} from "@/ee/subscription/stripe-binding-contract";

const USAGE = `Checks or sets up the Stripe catalog for the four self-serve plans, read from core/commercial/plan-catalog.ts.

  yarn billing:stripe-catalog --tax-behavior exclusive|inclusive            check the bound STRIPE_PRICE_ID_* and STRIPE_PRODUCT_ID_*
  yarn billing:stripe-catalog --tax-behavior ... --create --base-url URL    test mode: find or create products, prices and the
                                                                            customer portal configuration, print the bindings

STRIPE_SECRET_KEY must be a test-mode key for --create. A live key is refused unless --live is given together with
STRIPE_CATALOG_LIVE_CONFIRMED=yes, which only the owner sets on the day of the switch.`;

function isLiveKey(key: string): boolean {
  return key.startsWith("sk_live_") || key.startsWith("rk_live_");
}

async function findOrCreate(stripe: Stripe, desired: DesiredStripeOffer, livemode: boolean) {
  const existing = await stripe.prices.list({
    lookup_keys: [desired.price.lookupKey],
    expand: ["data.product"],
    limit: 1,
  });
  const found = existing.data[0];
  if (found) {
    const mismatches = stripePriceMismatches(found, desired, { livemode });
    if (mismatches.length > 0) throw new Error(`${desired.offer.id}: ${mismatches.join("; ")}`);
    const productId = typeof found.product === "string" ? found.product : found.product.id;
    return { priceId: found.id, productId, created: false };
  }

  const product = await stripe.products.create(
    { name: desired.product.name, tax_code: desired.product.taxCode, metadata: desired.product.metadata },
    { idempotencyKey: `customermates-catalog-product-${desired.price.lookupKey}` },
  );
  const price = await stripe.prices.create(
    {
      product: product.id,
      currency: desired.price.currency,
      unit_amount: desired.price.unitAmount,
      recurring: { interval: desired.price.interval, interval_count: desired.price.intervalCount },
      lookup_key: desired.price.lookupKey,
      tax_behavior: desired.price.taxBehavior,
      metadata: desired.price.metadata,
    },
    { idempotencyKey: `customermates-catalog-price-${desired.price.lookupKey}` },
  );
  return { priceId: price.id, productId: product.id, created: true };
}

async function createPortalConfiguration(
  stripe: Stripe,
  baseUrl: string,
  bound: { priceId: string; productId: string }[],
): Promise<string> {
  const configuration = await stripe.billingPortal.configurations.create({
    default_return_url: baseUrl,
    business_profile: { privacy_policy_url: `${baseUrl}/en/privacy`, terms_of_service_url: `${baseUrl}/en/terms` },
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "name", "address", "tax_id"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end" },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ["price"],
        proration_behavior: "always_invoice",
        products: bound.map(({ productId, priceId }) => ({ product: productId, prices: [priceId] })),
      },
    },
    metadata: { app: "customermates" },
  });
  return configuration.id;
}

async function check(stripe: Stripe, catalog: DesiredStripeOffer[], livemode: boolean) {
  const environment = Object.fromEntries(
    [...Object.values(STRIPE_PRICE_ENV_KEYS), ...Object.values(STRIPE_PRODUCT_ENV_KEYS)].map((key) => [
      key,
      process.env[key],
    ]),
  ) as StripeBindingEnvironment;
  const bindings = parseStripeBindings(environment);
  for (const desired of catalog) {
    const binding = bindings.byOffer[desired.offer.id];
    const price = await stripe.prices.retrieve(binding.checkoutPriceId, { expand: ["product"] });
    const mismatches = stripePriceMismatches(price, desired, { livemode, productId: binding.productId });
    if (mismatches.length > 0) throw new Error(`${desired.offer.id}: ${mismatches.join("; ")}`);
    console.log(`verified ${desired.offer.id}`);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      "tax-behavior": { type: "string" },
      create: { type: "boolean", default: false },
      "base-url": { type: "string" },
      live: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is required");
  const taxBehavior = values["tax-behavior"] as StripeTaxBehavior | undefined;
  if (!taxBehavior || !STRIPE_TAX_BEHAVIORS.includes(taxBehavior))
    throw new Error("--tax-behavior exclusive|inclusive is required; it is the owner's decision");
  const livemode = isLiveKey(key);
  if (livemode && !(values.live && process.env.STRIPE_CATALOG_LIVE_CONFIRMED === "yes"))
    throw new Error("A live Stripe key is refused without --live and STRIPE_CATALOG_LIVE_CONFIRMED=yes");

  const stripe = new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "Customermates catalog" } });
  const catalog = desiredStripeCatalog(taxBehavior);
  if (!values.create) return check(stripe, catalog, livemode);

  const baseUrl = values["base-url"];
  if (!baseUrl || !/^https?:\/\/[^/]+$/.test(baseUrl)) throw new Error("--base-url must be an origin");

  const bound = [];
  for (const desired of catalog) {
    const result = await findOrCreate(stripe, desired, livemode);
    console.log(`${result.created ? "created" : "found"} ${desired.offer.id}`);
    bound.push({ offer: desired.offer, ...result });
  }
  const portalConfigurationId = await createPortalConfiguration(stripe, baseUrl, bound);

  console.log("\nBindings for the environment (IDs, not secrets):");
  for (const { offer, priceId, productId } of bound) {
    console.log(`${STRIPE_PRICE_ENV_KEYS[offer.id]}="${priceId}"`);
    console.log(`${STRIPE_PRODUCT_ENV_KEYS[offer.id]}="${productId}"`);
  }
  console.log(`STRIPE_PORTAL_CONFIGURATION_ID="${portalConfigurationId}"`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Stripe catalog check failed");
  process.exitCode = 1;
});
