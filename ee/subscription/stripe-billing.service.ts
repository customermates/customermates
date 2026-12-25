import type { CommercialOffer } from "@/core/commercial/plan-catalog";
import type { SubscriptionRepo } from "./subscription.repo";
import type { StripeClient } from "./stripe-client";
import type { StripeBindings } from "./stripe-binding-contract";
import type { SyncedSubscription, SyncedWorkspace } from "./synced-subscription";

import { SubscriptionStatus } from "@/generated/prisma";
import { MINUTE_MS } from "@/core/utils/date";

import { stripeOfferOf } from "./stripe-binding-contract";
import { stripeSubscriptionState, type StripeSubscriptionState } from "./stripe-subscription";

export type StripeBillingSettings = {
  managedPayments: boolean;
  automaticTax: boolean;
  portalConfigurationId: string | undefined;
};

export type StripeCheckoutOptions = {
  offer: CommercialOffer;
  quantity: number;
  email?: string;
  workspaceName?: string;
  companyId: string;
  companySignature: string;
  returnUrl: string;
  expiresAt: Date;
  idempotencyKey: string;
};

export const STRIPE_MINIMUM_CHECKOUT_LIFETIME_MS = 31 * MINUTE_MS;

const COMPANY_ID_FOR_SEARCH = /^[A-Za-z0-9_-]{1,200}$/;
const SEARCH_PAGE_SIZE = 100;
const MAX_SEARCH_PAGES = 10;

export class StripeBillingService {
  constructor(
    private readonly subscriptionRepo: SubscriptionRepo,
    private readonly client: StripeClient | null,
    private readonly settings: StripeBillingSettings,
    private readonly bindings: () => StripeBindings,
  ) {}

  get isConfigured(): boolean {
    return this.client !== null;
  }

  async createCheckoutUrlOrThrow(options: StripeCheckoutOptions): Promise<string> {
    const stripe = this.clientOrThrow();
    const price = this.bindings().byOffer[options.offer.id].checkoutPriceId;
    const metadata = { company_id: options.companyId, company_signature: options.companySignature };
    const expiresAt = Math.max(options.expiresAt.getTime(), Date.now() + STRIPE_MINIMUM_CHECKOUT_LIFETIME_MS);

    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        line_items: [{ price, quantity: options.quantity }],
        client_reference_id: options.companyId,
        ...(options.email ? { customer_email: options.email } : {}),
        success_url: options.returnUrl,
        cancel_url: options.returnUrl,
        expires_at: Math.ceil(expiresAt / 1000),
        metadata,
        subscription_data: {
          metadata,
          ...(options.workspaceName ? { description: options.workspaceName } : {}),
        },
        ...this.sellerOptions(),
      },
      { idempotencyKey: options.idempotencyKey },
    );

    if (!session.url) throw new Error("Stripe returned a Checkout Session without a URL");
    return session.url;
  }

  async getSubscriptionOrThrowUnscoped(subscriptionId: string): Promise<StripeSubscriptionState> {
    return stripeSubscriptionState(await this.clientOrThrow().subscriptions.retrieve(subscriptionId));
  }

  async getBillingPortalUrlOrThrowUnscoped(subscriptionId: string): Promise<string | null> {
    const subscription = await this.getSubscriptionOrThrowUnscoped(subscriptionId);
    const session = await this.clientOrThrow().billingPortal.sessions.create({
      customer: subscription.customerId,
      ...(this.settings.portalConfigurationId ? { configuration: this.settings.portalConfigurationId } : {}),
    });

    return session.url || null;
  }

  async updateSubscriptionQuantityOrThrow(subscriptionId: string, quantity: number): Promise<void> {
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Seat quantity must be a positive integer");
    const subscription = await this.getSubscriptionOrThrowUnscoped(subscriptionId);
    if (!subscription.itemId) throw new Error("No subscription items found");
    if (subscription.quantity === quantity) return;

    await this.clientOrThrow().subscriptions.update(subscriptionId, {
      items: [{ id: subscription.itemId, quantity }],
      proration_behavior: "create_prorations",
    });
  }

  async listWorkspaceSubscriptionsOrThrowUnscoped(companyId: string): Promise<StripeSubscriptionState[]> {
    if (!COMPANY_ID_FOR_SEARCH.test(companyId)) throw new Error("Workspace ID cannot be used in a Stripe search");
    const stripe = this.clientOrThrow();

    const subscriptions: StripeSubscriptionState[] = [];
    let page: string | undefined;
    for (let index = 0; index < MAX_SEARCH_PAGES; index++) {
      const result = await stripe.subscriptions.search({
        query: `metadata['company_id']:'${companyId}'`,
        limit: SEARCH_PAGE_SIZE,
        ...(page ? { page } : {}),
      });
      subscriptions.push(...result.data.map((subscription) => stripeSubscriptionState(subscription)));
      if (!result.has_more || !result.next_page) return subscriptions;
      page = result.next_page;
    }

    throw new Error("Too many subscriptions to verify for one workspace");
  }

  offerOf(subscription: Pick<StripeSubscriptionState, "priceId" | "productId">): CommercialOffer | null {
    return stripeOfferOf(this.bindings(), subscription);
  }

  async syncSubscription(
    workspace: SyncedWorkspace,
    subscription: StripeSubscriptionState,
  ): Promise<SyncedSubscription | null> {
    const syncedPlan = this.offerOf(subscription)?.plan ?? null;
    const settlesCheckout =
      workspace.lemonSqueezyId !== subscription.id ||
      subscription.status === SubscriptionStatus.active ||
      subscription.status === SubscriptionStatus.trial;

    const written = await this.subscriptionRepo.writeSubscriptionUnscoped({
      companyId: workspace.companyId,
      expectedLemonSqueezyId: workspace.lemonSqueezyId,
      lemonSqueezyId: subscription.id,
      ...(subscription.priceId ? { lemonSqueezyVariantId: subscription.priceId } : {}),
      status: subscription.status,
      plan: syncedPlan ?? workspace.plan,
      quantity: subscription.quantity,
      trialEndDate: subscription.trialEndsAt,
      currentPeriodEnd: subscription.currentPeriodEnd,
      checkoutStartedAt: settlesCheckout ? null : undefined,
    });
    if (!written) return null;

    return {
      companyId: workspace.companyId,
      changedPlan: syncedPlan !== null && syncedPlan !== workspace.plan ? syncedPlan : null,
      active: subscription.status === SubscriptionStatus.active,
      becameActive:
        subscription.status === SubscriptionStatus.active &&
        workspace.status !== undefined &&
        workspace.status !== SubscriptionStatus.active,
      plan: syncedPlan ?? workspace.plan,
    };
  }

  private sellerOptions() {
    if (this.settings.managedPayments) return { managed_payments: { enabled: true } };
    if (!this.settings.automaticTax) return {};

    return {
      automatic_tax: { enabled: true },
      tax_id_collection: { enabled: true },
      billing_address_collection: "required" as const,
    };
  }

  private clientOrThrow(): StripeClient {
    if (!this.client) throw new Error("STRIPE_SECRET_KEY is not configured");
    return this.client;
  }
}
