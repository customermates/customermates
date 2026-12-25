import {
  createCheckout,
  getSubscription,
  lemonSqueezySetup,
  listSubscriptionItems,
  listSubscriptions,
  updateSubscriptionItem,
} from "@lemonsqueezy/lemonsqueezy.js";
import { SubscriptionStatus } from "@/generated/prisma";

import type { SubscriptionRepo } from "./subscription.repo";
import type { StripeBillingService } from "./stripe-billing.service";
import type { SyncedSubscription, SyncedWorkspace } from "./synced-subscription";

import { z } from "zod";

import { env } from "@/env";
import { CLOUD_TRIAL, type CommercialOffer } from "@/core/commercial/plan-catalog";

import { offerToVariant, variantToOffer } from "./lemon-squeezy-bindings";
import { isStripeSubscriptionId } from "./stripe-subscription";

export type { SyncedWorkspace } from "./synced-subscription";

const StripeCheckoutClaim = z.object({ company_id: z.string().min(1), company_signature: z.string().min(1) });

const ProviderSubscriptionSchema = z.looseObject({
  id: z.string().min(1),
  attributes: z.looseObject({
    status: z.enum(["on_trial", "active", "paused", "past_due", "unpaid", "cancelled", "expired"]),
    created_at: z.string().nullish(),
    renews_at: z.string().nullish(),
    ends_at: z.string().nullish(),
    trial_ends_at: z.string().nullish(),
    variant_id: z.number().nullish(),
    first_subscription_item: z.looseObject({ quantity: z.number().nullish() }).nullish(),
    urls: z.looseObject({ customer_portal: z.string().nullish() }).nullish(),
  }),
});

const ProviderSubscriptionPageSchema = z.looseObject({
  data: z.array(ProviderSubscriptionSchema),
  meta: z.looseObject({ page: z.looseObject({ lastPage: z.number().int().positive() }).nullish() }).nullish(),
});

const SUBSCRIPTION_PAGE_SIZE = 100;
const MAX_SUBSCRIPTION_PAGES = 10;

export type LemonSqueezySubscription = { data: z.infer<typeof ProviderSubscriptionSchema> };

export class SubscriptionService {
  private isConfigured = false;

  constructor(
    private subscriptionRepo: SubscriptionRepo,
    private stripe: StripeBillingService | null = null,
  ) {
    if (env.LEMONSQUEEZY_API_KEY) {
      lemonSqueezySetup({ apiKey: env.LEMONSQUEEZY_API_KEY });
      this.isConfigured = true;
    }
  }

  async createCheckoutOrThrow(options: {
    offer: CommercialOffer;
    quantity: number;
    email?: string;
    productName?: string;
    custom?: Record<string, unknown>;
    redirectUrl?: string;
    expiresAt: Date;
  }) {
    if (env.BILLING_PROVIDER === "stripe") return this.createStripeCheckoutOrThrow(options);
    this.ensureConfigured();

    const storeId = env.LEMONSQUEEZY_STORE_ID;
    if (!storeId) throw new Error("LEMONSQUEEZY_STORE_ID is not configured");
    const variantId = offerToVariant(options.offer);

    const result = await createCheckout(storeId, variantId, {
      checkoutData: {
        ...(options.email ? { email: options.email } : {}),
        custom: options.custom,
        variantQuantities: [{ variantId: Number(variantId), quantity: options.quantity }],
      },
      productOptions: {
        ...(options.productName ? { name: options.productName } : {}),
        redirectUrl: options.redirectUrl,
        enabledVariants: [Number(variantId)],
      },
      checkoutOptions: {
        skipTrial: CLOUD_TRIAL.owner === "application",
      },
      expiresAt: options.expiresAt.toISOString(),
    });

    if (result.error) throw new Error(result.error.message || "Failed to create checkout");

    return z
      .looseObject({
        data: z.looseObject({
          attributes: z.looseObject({ url: z.string().min(1) }),
        }),
      })
      .parse(result.data);
  }

  async getSubscriptionOrThrowUnscoped(subscriptionId: string) {
    this.ensureConfigured();

    const result = await getSubscription(subscriptionId);

    if (result.error) throw new Error(result.error.message || "Failed to get subscription");

    return z.looseObject({ data: ProviderSubscriptionSchema }).parse(result.data);
  }

  async getBillingPortalUrlOrThrowUnscoped(subscriptionId: string): Promise<string | null> {
    if (isStripeSubscriptionId(subscriptionId))
      return this.stripeOrThrow().getBillingPortalUrlOrThrowUnscoped(subscriptionId);
    const { urls } = (await this.getSubscriptionOrThrowUnscoped(subscriptionId)).data.attributes;

    return urls?.customer_portal || null;
  }

  async listStoreSubscriptionsByEmailOrThrowUnscoped(email: string): Promise<LemonSqueezySubscription[]> {
    this.ensureConfigured();

    const storeId = env.LEMONSQUEEZY_STORE_ID;
    if (!storeId) throw new Error("LEMONSQUEEZY_STORE_ID is not configured");

    const subscriptions: LemonSqueezySubscription[] = [];
    for (let page = 1; page <= MAX_SUBSCRIPTION_PAGES; page++) {
      const result = await listSubscriptions({
        filter: { storeId, userEmail: email },
        page: { number: page, size: SUBSCRIPTION_PAGE_SIZE },
      });
      if (result.error) throw new Error(result.error.message || "Failed to list subscriptions");

      const listed = ProviderSubscriptionPageSchema.parse(result.data);
      subscriptions.push(...listed.data.map((data) => ({ data })));
      if (page >= (listed.meta?.page?.lastPage ?? page)) return subscriptions;
    }

    throw new Error("Too many subscriptions to verify for one email address");
  }

  async syncSubscription(
    workspace: SyncedWorkspace,
    subscription: LemonSqueezySubscription,
  ): Promise<SyncedSubscription | null> {
    const attributes = subscription.data.attributes;
    const status = this.mapLemonSqueezyStatusToSubscriptionStatus(attributes.status);
    const renewsAt = attributes.renews_at ? new Date(attributes.renews_at) : undefined;
    const endsAt = attributes.ends_at ? new Date(attributes.ends_at) : undefined;
    const trialEndsAt = attributes.trial_ends_at ? new Date(attributes.trial_ends_at) : undefined;
    const quantity = attributes.first_subscription_item?.quantity ?? undefined;
    const variantId = attributes.variant_id?.toString();

    const syncedPlan = variantId ? (variantToOffer(variantId)?.plan ?? null) : null;
    const settlesCheckout =
      workspace.lemonSqueezyId !== subscription.data.id ||
      status === SubscriptionStatus.active ||
      status === SubscriptionStatus.trial;

    const written = await this.subscriptionRepo.writeSubscriptionUnscoped({
      companyId: workspace.companyId,
      expectedLemonSqueezyId: workspace.lemonSqueezyId,
      lemonSqueezyId: subscription.data.id,
      lemonSqueezyVariantId: variantId,
      status,
      plan: syncedPlan ?? workspace.plan,
      quantity,
      trialEndDate: trialEndsAt,
      currentPeriodEnd: renewsAt || endsAt,
      checkoutStartedAt: settlesCheckout ? null : undefined,
    });
    if (!written) return null;

    return {
      companyId: workspace.companyId,
      changedPlan: syncedPlan !== null && syncedPlan !== workspace.plan ? syncedPlan : null,
      active: status === SubscriptionStatus.active,
      becameActive:
        status === SubscriptionStatus.active &&
        workspace.status !== undefined &&
        workspace.status !== SubscriptionStatus.active,
      plan: syncedPlan ?? workspace.plan,
    };
  }

  async syncStripeSubscriptionUnscoped(workspace: SyncedWorkspace & { lemonSqueezyId: string }) {
    const stripe = this.stripeOrThrow();
    return stripe.syncSubscription(workspace, await stripe.getSubscriptionOrThrowUnscoped(workspace.lemonSqueezyId));
  }

  async updateSubscriptionQuantityOrThrow(subscriptionId: string, quantity: number): Promise<void> {
    if (isStripeSubscriptionId(subscriptionId))
      return this.stripeOrThrow().updateSubscriptionQuantityOrThrow(subscriptionId, quantity);
    this.ensureConfigured();

    const subscriptionItemsResult = await listSubscriptionItems({
      filter: { subscriptionId },
    });

    if (subscriptionItemsResult.error)
      throw new Error(subscriptionItemsResult.error.message || "Failed to list subscription items");

    const items = z
      .looseObject({
        data: z.array(z.looseObject({ id: z.union([z.number(), z.string()]) })),
      })
      .parse(subscriptionItemsResult.data).data;

    if (items.length === 0) throw new Error("No subscription items found");

    const subscriptionItem = items[0];

    const updateResult = await updateSubscriptionItem(subscriptionItem.id, {
      quantity,
    });

    if (updateResult.error) throw new Error(updateResult.error.message || "Failed to update subscription quantity");
  }

  private mapLemonSqueezyStatusToSubscriptionStatus(
    lemonSqueezyStatus: LemonSqueezySubscription["data"]["attributes"]["status"],
  ): SubscriptionStatus {
    switch (lemonSqueezyStatus) {
      case "active":
        return SubscriptionStatus.active;
      case "on_trial":
        return SubscriptionStatus.trial;
      case "cancelled":
        return SubscriptionStatus.cancelled;
      case "expired":
        return SubscriptionStatus.expired;
      case "past_due":
        return SubscriptionStatus.pastDue;
      case "paused":
      case "unpaid":
        return SubscriptionStatus.unPaid;
    }
  }

  private async createStripeCheckoutOrThrow(options: Parameters<SubscriptionService["createCheckoutOrThrow"]>[0]) {
    const claim = StripeCheckoutClaim.parse(options.custom);
    if (!options.redirectUrl) throw new Error("A Stripe checkout needs the URL the payer returns to");

    const url = await this.stripeOrThrow().createCheckoutUrlOrThrow({
      offer: options.offer,
      quantity: options.quantity,
      ...(options.email ? { email: options.email } : {}),
      ...(options.productName ? { workspaceName: options.productName } : {}),
      companyId: claim.company_id,
      companySignature: claim.company_signature,
      returnUrl: options.redirectUrl,
      expiresAt: options.expiresAt,
      idempotencyKey: `checkout:${claim.company_id}:${options.expiresAt.getTime()}`,
    });

    return { data: { attributes: { url } } };
  }

  private stripeOrThrow(): StripeBillingService {
    if (!this.stripe?.isConfigured) throw new Error("STRIPE_SECRET_KEY is not configured");
    return this.stripe;
  }

  private ensureConfigured(): void {
    if (!this.isConfigured) throw new Error("LEMONSQUEEZY_API_KEY is not configured");
  }
}
