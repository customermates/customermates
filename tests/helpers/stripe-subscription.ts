import { createHmac, randomBytes } from "node:crypto";

import { signCheckoutWorkspace } from "@/ee/subscription/checkout-workspace-signature";

export const stripeTestBindings = {
  STRIPE_PRICE_ID_STARTER: "price_starter0001",
  STRIPE_PRICE_ID_PRO: "price_pro0001",
  STRIPE_PRICE_ID_BUSINESS: "price_business0001",
  STRIPE_PRICE_ID_MAX: "price_max0001",
  STRIPE_PRODUCT_ID_STARTER: "prod_starter",
  STRIPE_PRODUCT_ID_PRO: "prod_pro",
  STRIPE_PRODUCT_ID_BUSINESS: "prod_business",
  STRIPE_PRODUCT_ID_MAX: "prod_max",
};

export type StripeTestPlan = "starter" | "pro" | "business" | "max";

export function newStripeSubscriptionId(): string {
  return `sub_${randomBytes(12).toString("hex")}`;
}

export function stripeSubscriptionObject(input: {
  id?: string;
  status?: string;
  plan?: StripeTestPlan;
  priceId?: string;
  productId?: string;
  quantity?: number;
  createdAt?: Date;
  periodEnd?: Date;
  cancelAtPeriodEnd?: boolean;
  endedAt?: Date | null;
  trialEnd?: Date | null;
  metadata?: Record<string, string>;
  customer?: string;
}) {
  const plan = input.plan ?? "pro";
  const key = plan.toUpperCase() as "STARTER" | "PRO" | "BUSINESS" | "MAX";
  const created = Math.floor((input.createdAt ?? new Date("2027-01-20T10:00:00Z")).getTime() / 1000);
  const periodEnd = Math.floor((input.periodEnd ?? new Date("2027-02-20T10:00:00Z")).getTime() / 1000);
  return {
    id: input.id ?? newStripeSubscriptionId(),
    object: "subscription",
    status: input.status ?? "active",
    created,
    customer: input.customer ?? "cus_test0001",
    cancel_at_period_end: input.cancelAtPeriodEnd ?? false,
    cancel_at: input.cancelAtPeriodEnd ? periodEnd : null,
    ended_at: input.endedAt ? Math.floor(input.endedAt.getTime() / 1000) : null,
    trial_end: input.trialEnd ? Math.floor(input.trialEnd.getTime() / 1000) : null,
    livemode: false,
    metadata: input.metadata ?? {},
    items: {
      object: "list",
      data: [
        {
          id: "si_test0001",
          object: "subscription_item",
          quantity: input.quantity ?? 2,
          current_period_start: created,
          current_period_end: periodEnd,
          price: {
            id: input.priceId ?? stripeTestBindings[`STRIPE_PRICE_ID_${key}`],
            object: "price",
            product: input.productId ?? stripeTestBindings[`STRIPE_PRODUCT_ID_${key}`],
          },
        },
      ],
    },
  };
}

export function stripeWorkspaceMetadata(companyId: string, authSecret: string) {
  return { company_id: companyId, company_signature: signCheckoutWorkspace(companyId, authSecret) };
}

export function stripeEvent(type: string, object: Record<string, unknown>, livemode = false) {
  return {
    id: `evt_${randomBytes(12).toString("hex")}`,
    object: "event",
    api_version: "2026-11-18.endive",
    created: Math.floor(Date.now() / 1000),
    livemode,
    type,
    data: { object },
  };
}

export function stripeSignatureHeader(secret: string, payload: string, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return `t=${timestamp},v1=${signature}`;
}
