import Stripe from "stripe";

export type StripeClient = Pick<Stripe, "checkout" | "subscriptions" | "billingPortal">;

export function createStripeClient(secretKey: string | undefined): Stripe | null {
  const key = secretKey?.trim();
  if (!key) return null;

  return new Stripe(key, {
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: "Customermates" },
  });
}
