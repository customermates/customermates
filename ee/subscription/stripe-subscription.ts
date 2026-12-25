import { z } from "zod";

import { SubscriptionStatus } from "@/generated/prisma";

const STRIPE_SUBSCRIPTION_ID = /^sub_[A-Za-z0-9]{1,250}$/;

export function isStripeSubscriptionId(value: string | null | undefined): value is string {
  return typeof value === "string" && STRIPE_SUBSCRIPTION_ID.test(value);
}

export function billingProviderOf(
  subscriptionId: string | null,
  forNewCheckouts: "lemonsqueezy" | "stripe",
): "lemonsqueezy" | "stripe" {
  if (!subscriptionId) return forNewCheckouts;
  return isStripeSubscriptionId(subscriptionId) ? "stripe" : "lemonsqueezy";
}

const ExpandableId = z.union([z.string().min(1), z.looseObject({ id: z.string().min(1) })]);

function idOf(value: z.infer<typeof ExpandableId>): string {
  return typeof value === "string" ? value : value.id;
}

export const StripeSubscriptionSchema = z.looseObject({
  id: z.string().regex(STRIPE_SUBSCRIPTION_ID),
  status: z.enum([
    "incomplete",
    "incomplete_expired",
    "trialing",
    "active",
    "past_due",
    "canceled",
    "unpaid",
    "paused",
  ]),
  created: z.number().int().positive(),
  customer: ExpandableId,
  cancel_at_period_end: z.boolean().nullish(),
  cancel_at: z.number().int().nullish(),
  ended_at: z.number().int().nullish(),
  trial_end: z.number().int().nullish(),
  metadata: z.record(z.string(), z.string()).nullish(),
  items: z.looseObject({
    data: z.array(
      z.looseObject({
        id: z.string().min(1),
        quantity: z.number().int().nonnegative().nullish(),
        current_period_end: z.number().int().nullish(),
        price: z.looseObject({ id: z.string().min(1), product: ExpandableId }),
      }),
    ),
  }),
});

export type StripeProviderStatus = z.infer<typeof StripeSubscriptionSchema>["status"];

export type StripeSubscriptionState = {
  id: string;
  customerId: string;
  providerStatus: StripeProviderStatus;
  status: SubscriptionStatus;
  live: boolean;
  createdAt: Date;
  currentPeriodEnd: Date | undefined;
  trialEndsAt: Date | undefined;
  itemId: string | null;
  priceId: string | null;
  productId: string | null;
  quantity: number | undefined;
  metadata: Record<string, string>;
};

const LIVE_STATUSES = new Set<StripeProviderStatus>(["trialing", "active", "past_due"]);

function fromSeconds(value: number | null | undefined): Date | undefined {
  return typeof value === "number" && value > 0 ? new Date(value * 1000) : undefined;
}

export function stripeStatusToSubscriptionStatus(
  status: StripeProviderStatus,
  cancelling: boolean,
): SubscriptionStatus {
  switch (status) {
    case "trialing":
      return SubscriptionStatus.trial;
    case "active":
      return cancelling ? SubscriptionStatus.cancelled : SubscriptionStatus.active;
    case "past_due":
      return SubscriptionStatus.pastDue;
    case "unpaid":
    case "paused":
    case "incomplete":
      return SubscriptionStatus.unPaid;
    case "canceled":
    case "incomplete_expired":
      return SubscriptionStatus.expired;
  }
}

export function stripeSubscriptionState(raw: unknown): StripeSubscriptionState {
  const subscription = StripeSubscriptionSchema.parse(raw);
  if (subscription.items.data.length > 1)
    throw new Error("A Customermates Stripe subscription must have exactly one item");

  const item = subscription.items.data[0] ?? null;
  const cancelling = Boolean(subscription.cancel_at_period_end) || typeof subscription.cancel_at === "number";
  const periodEnd = fromSeconds(item?.current_period_end);
  const endsAt = fromSeconds(subscription.ended_at) ?? fromSeconds(subscription.cancel_at);

  return {
    id: subscription.id,
    customerId: idOf(subscription.customer),
    providerStatus: subscription.status,
    status: stripeStatusToSubscriptionStatus(subscription.status, cancelling),
    live: LIVE_STATUSES.has(subscription.status),
    createdAt: new Date(subscription.created * 1000),
    currentPeriodEnd: subscription.status === "canceled" ? (endsAt ?? periodEnd) : (periodEnd ?? endsAt),
    trialEndsAt: fromSeconds(subscription.trial_end),
    itemId: item?.id ?? null,
    priceId: item?.price.id ?? null,
    productId: item ? idOf(item.price.product) : null,
    quantity: item?.quantity ?? undefined,
    metadata: subscription.metadata ?? {},
  };
}
