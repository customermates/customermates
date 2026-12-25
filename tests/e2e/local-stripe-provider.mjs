import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const localStripeKey = "sk_test_e2e_local_stripe_no_network";
export const localStripeCheckoutOrigin = "https://checkout.stripe.com";
export const localStripePortalOrigin = "https://billing.stripe.com";
export const localStripePrices = {
  starter: "price_e2estarter",
  pro: "price_e2epro",
  business: "price_e2ebusiness",
  max: "price_e2emax",
};
export const localStripeProducts = {
  starter: "prod_e2estarter",
  pro: "prod_e2epro",
  business: "prod_e2ebusiness",
  max: "prod_e2emax",
};

export function localStripeWebhookSecret(authSecret) {
  if (!authSecret) throw new Error("The local Stripe webhook secret is derived from the local auth secret");
  return `whsec_${createHmac("sha256", authSecret).update("e2e-local-stripe-webhook").digest("hex")}`;
}

export function localStripeEnvironment(authSecret) {
  return {
    BILLING_PROVIDER: "stripe",
    STRIPE_SECRET_KEY: localStripeKey,
    STRIPE_WEBHOOK_SECRET: localStripeWebhookSecret(authSecret),
    STRIPE_PRICE_ID_STARTER: localStripePrices.starter,
    STRIPE_PRICE_ID_PRO: localStripePrices.pro,
    STRIPE_PRICE_ID_BUSINESS: localStripePrices.business,
    STRIPE_PRICE_ID_MAX: localStripePrices.max,
    STRIPE_PRODUCT_ID_STARTER: localStripeProducts.starter,
    STRIPE_PRODUCT_ID_PRO: localStripeProducts.pro,
    STRIPE_PRODUCT_ID_BUSINESS: localStripeProducts.business,
    STRIPE_PRODUCT_ID_MAX: localStripeProducts.max,
    STRIPE_PORTAL_CONFIGURATION_ID: "bpc_e2elocal",
    STRIPE_MANAGED_PAYMENTS: "false",
    STRIPE_AUTOMATIC_TAX: "true",
  };
}

function storeDirectory(providerDirectory, kind) {
  if (!providerDirectory) throw new Error("The local Stripe provider requires its run directory");
  const directory = join(providerDirectory, "stripe", kind);
  mkdirSync(directory, { recursive: true });
  return directory;
}

function writeJson(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2));
  renameSync(temporary, path);
}

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

function readAll(providerDirectory, kind) {
  const directory = storeDirectory(providerDirectory, kind);
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => readJson(join(directory, name)));
}

export function readLocalStripeCheckouts(providerDirectory) {
  return readAll(providerDirectory, "checkouts").sort((left, right) => left.created - right.created);
}

export function readLocalStripePortalSessions(providerDirectory) {
  return readAll(providerDirectory, "portal").sort((left, right) => left.created - right.created);
}

export function readLocalStripeSubscription(providerDirectory, subscriptionId) {
  return readJson(join(storeDirectory(providerDirectory, "subscriptions"), `${subscriptionId}.json`));
}

export function writeLocalStripeSubscription(providerDirectory, subscription) {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscription.id)) throw new Error("Local Stripe subscriptions use sub_ IDs");
  writeJson(join(storeDirectory(providerDirectory, "subscriptions"), `${subscription.id}.json`), subscription);
}

export function newLocalStripeId(prefix) {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

function json(status, body) {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
}

function notFound(id) {
  return json(404, { error: { type: "invalid_request_error", code: "resource_missing", message: `No such ${id}` } });
}

async function form(request) {
  return Object.fromEntries(new URLSearchParams(await request.text()));
}

function prefixed(fields, prefix) {
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([key]) => key.startsWith(`${prefix}[`))
      .map(([key, value]) => [key.slice(prefix.length + 1, -1), value]),
  );
}

async function createCheckoutSession(request, providerDirectory) {
  const fields = await form(request);
  const price = fields["line_items[0][price]"];
  if (!Object.values(localStripePrices).includes(price))
    return json(400, { error: { type: "invalid_request_error", message: `No such price: '${price}'` } });
  const id = newLocalStripeId("cs_test");
  const session = {
    id,
    object: "checkout.session",
    created: Date.now(),
    mode: fields.mode,
    price,
    quantity: Number(fields["line_items[0][quantity]"]),
    clientReferenceId: fields.client_reference_id ?? null,
    customerEmail: fields.customer_email ?? null,
    successUrl: fields.success_url ?? null,
    cancelUrl: fields.cancel_url ?? null,
    expiresAt: Number(fields.expires_at),
    metadata: prefixed(fields, "metadata"),
    subscriptionMetadata: prefixed(fields, "subscription_data[metadata]"),
    subscriptionDescription: fields["subscription_data[description]"] ?? null,
    automaticTax: fields["automatic_tax[enabled]"] ?? null,
    taxIdCollection: fields["tax_id_collection[enabled]"] ?? null,
    managedPayments: fields["managed_payments[enabled]"] ?? null,
    idempotencyKey: request.headers.get("Idempotency-Key"),
    url: `${localStripeCheckoutOrigin}/c/pay/${id}`,
  };
  writeJson(join(storeDirectory(providerDirectory, "checkouts"), `${id}.json`), session);
  return json(200, { id, object: "checkout.session", url: session.url });
}

async function createPortalSession(request, providerDirectory) {
  const fields = await form(request);
  const id = newLocalStripeId("bps");
  const session = {
    id,
    object: "billing_portal.session",
    created: Date.now(),
    customer: fields.customer,
    configuration: fields.configuration ?? null,
    url: `${localStripePortalOrigin}/p/session/test_${id}`,
  };
  writeJson(join(storeDirectory(providerDirectory, "portal"), `${id}.json`), session);
  return json(200, session);
}

async function updateSubscription(request, providerDirectory, subscriptionId) {
  const subscription = readLocalStripeSubscription(providerDirectory, subscriptionId);
  if (!subscription) return notFound(subscriptionId);
  const fields = await form(request);
  const itemId = fields["items[0][id]"];
  const quantity = Number(fields["items[0][quantity]"]);
  if (itemId !== subscription.items.data[0].id || !Number.isInteger(quantity) || quantity < 1)
    return json(400, { error: { type: "invalid_request_error", message: "Invalid item update" } });
  const updated = {
    ...subscription,
    items: { ...subscription.items, data: [{ ...subscription.items.data[0], quantity }] },
    quantityUpdates: [...(subscription.quantityUpdates ?? []), { quantity, proration: fields.proration_behavior }],
  };
  writeLocalStripeSubscription(providerDirectory, updated);
  return json(200, updated);
}

function searchSubscriptions(providerDirectory, url) {
  const match = url.searchParams.get("query")?.match(/^metadata\['company_id'\]:'([A-Za-z0-9_-]+)'$/);
  if (!match) return json(400, { error: { type: "invalid_request_error", message: "Unsupported search" } });
  const data = readAll(providerDirectory, "subscriptions").filter(
    (subscription) => subscription.metadata?.company_id === match[1],
  );
  return json(200, { object: "search_result", data, has_more: false, next_page: null });
}

export function localStripeRequest(input, init) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.origin !== "https://api.stripe.com" || process.env.STRIPE_SECRET_KEY !== localStripeKey) return null;
  const request = new Request(input, init);
  if (request.headers.get("Authorization") !== `Bearer ${localStripeKey}`) return null;
  const providerDirectory = process.env.CRM_E2E_PROVIDER_DIRECTORY;

  if (request.method === "POST" && url.pathname === "/v1/checkout/sessions")
    return createCheckoutSession(request, providerDirectory);
  if (request.method === "POST" && url.pathname === "/v1/billing_portal/sessions")
    return createPortalSession(request, providerDirectory);
  if (request.method === "GET" && url.pathname === "/v1/subscriptions/search")
    return searchSubscriptions(providerDirectory, url);
  const subscription = url.pathname.match(/^\/v1\/subscriptions\/(sub_[A-Za-z0-9]+)$/);
  if (subscription && request.method === "GET") {
    const stored = readLocalStripeSubscription(providerDirectory, subscription[1]);
    return stored ? json(200, stored) : notFound(subscription[1]);
  }
  if (subscription && request.method === "POST") return updateSubscription(request, providerDirectory, subscription[1]);
  return json(404, { error: { type: "invalid_request_error", message: `Unrecognized request URL ${url.pathname}` } });
}
