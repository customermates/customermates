import type { LemonSqueezySubscription, SubscriptionService } from "./subscription.service";
import type { StripeBillingService } from "./stripe-billing.service";
import type { FreePlanPauseService } from "./free-plan-pause.service";
import type { ProcessLemonSqueezyWebhookRepo, WorkspaceBilling } from "./process-lemon-squeezy-webhook.repo";
import type { DeleteAccountsForPlanInteractor } from "@/ee/messaging/connect/delete-accounts-for-plan.interactor";
import type { EmailService } from "@/features/email/email.service";
import type { OnboardingFunnelRepo } from "@/features/onboarding-funnel/onboarding-funnel.repo";

import React from "react";
import * as ErrorReporter from "@/core/observability/server";

import BillingWebhookAlert from "@/components/emails/billing-webhook-alert";
import {
  BILLING_WEBHOOK_ALERT_COPY,
  billingWebhookAlertCopy,
  type BillingWebhookAlertReason,
} from "@/components/emails/billing-webhook-alert-copy";

export type { BillingWebhookAlertReason };
import { DEFAULT_EMAIL_LAYOUT_COPY } from "@/components/emails/base/email-layout-copy";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { env } from "@/env";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";

import { isCheckoutWorkspaceSignature } from "./checkout-workspace-signature";
import { hasLiveSubscription } from "./entitlements";
import { acceptsUnsignedCheckoutClaim } from "./unsigned-checkout-claims";
import { subscriptionCreatedAt } from "./unrecorded-subscription-check";
import { isStripeSubscriptionId } from "./stripe-subscription";
import { awaitsStripeBinding, MIGRATED_EVENT, type LemonSqueezyMigrationEvent } from "./lemon-squeezy-migration";
import { isWorkspaceDeleting } from "@/features/workspace/workspace-deletion-marker";

type WorkspaceClaim = { companyId: string; signature: string | null };

export type LemonSqueezyWebhookEvent = {
  kind: "subscription" | "payment";
  eventName: string;
  subscriptionId: string;
  subscriptionCreatedAt: Date | null;
  claim: WorkspaceClaim | null;
};

export type LemonSqueezyWebhookOutcome = "applied" | "ignored" | "refused" | "deferred";

const LIVE_PROVIDER_STATUSES = new Set(["active", "on_trial", "past_due"]);
const PAYMENT_EVENTS = new Set(["subscription_created", "subscription_payment_success"]);

function isLive(subscription: LemonSqueezySubscription): boolean {
  return LIVE_PROVIDER_STATUSES.has(subscription.data.attributes.status);
}

function isForged(claim: WorkspaceClaim): boolean {
  return (
    claim.signature !== null && !isCheckoutWorkspaceSignature(claim.companyId, claim.signature, env.BETTER_AUTH_SECRET)
  );
}

@SystemInteractor
export class ProcessLemonSqueezyWebhookInteractor {
  constructor(
    private repo: ProcessLemonSqueezyWebhookRepo,
    private subscriptionService: SubscriptionService,
    private deleteAccountsForPlan: DeleteAccountsForPlanInteractor,
    private emailService: EmailService,
    private freePlan: Pick<FreePlanPauseService, "syncUnscoped">,
    private funnel: Pick<OnboardingFunnelRepo, "recordFunnelEventUnscoped">,
    private stripe: Pick<StripeBillingService, "getSubscriptionOrThrowUnscoped" | "syncSubscription"> | null = null,
  ) {}

  async invoke(event: LemonSqueezyWebhookEvent): Promise<LemonSqueezyWebhookOutcome> {
    const bound = await this.repo.findWorkspaceBillingBySubscriptionIdUnscoped(event.subscriptionId);
    if (event.kind === "payment") return bound ? "ignored" : this.notePayment(event);
    if (bound) return this.apply(event, bound, () => this.provider(event.subscriptionId));

    const { claim } = event;
    if (!claim) return this.refuse("unclaimed", event, null);

    const workspace = await this.repo.findWorkspaceBillingUnscoped(claim.companyId);
    if (workspace?.lemonSqueezyId === event.subscriptionId)
      return this.apply(event, workspace, () => this.provider(event.subscriptionId));
    if (isStripeSubscriptionId(workspace?.lemonSqueezyId)) return "ignored";
    if (isForged(claim)) return this.refuse("forged", event, workspace);
    if (!workspace) return this.acknowledgeMissingWorkspace(event, claim);
    if (isWorkspaceDeleting(workspace.deletingAt)) return "deferred";
    const signed = claim.signature !== null;
    if (!signed && !acceptsUnsignedCheckoutClaim(event.subscriptionCreatedAt))
      return this.refuse("unsigned", event, workspace);

    const [incoming, current] = await Promise.all([
      this.provider(event.subscriptionId),
      workspace.lemonSqueezyId ? this.provider(workspace.lemonSqueezyId) : null,
    ]);
    const newer = !current || subscriptionCreatedAt(incoming) > subscriptionCreatedAt(current);
    if (!newer && !isLive(incoming)) return "ignored";
    const live = hasLiveSubscription(workspace);
    if (newer && !live) return this.apply(event, workspace, () => Promise.resolve(incoming));
    if (!signed) return this.refuse("unsigned", event, workspace);
    if (newer && isLive(incoming)) {
      return this.apply(
        event,
        workspace,
        () => Promise.resolve(incoming),
        () => this.alertAfterChange("replaced", event, workspace, workspace.lemonSqueezyId),
      );
    }

    const keepsLiveSubscription = newer || (current !== null && isLive(current));
    return this.refuse(keepsLiveSubscription ? "duplicate" : "olderLive", event, workspace, workspace.lemonSqueezyId);
  }

  async migrate(event: LemonSqueezyMigrationEvent): Promise<LemonSqueezyWebhookOutcome> {
    const bound = await this.repo.findWorkspaceBillingBySubscriptionIdUnscoped(event.subscriptionId);
    const notice = {
      kind: "subscription" as const,
      eventName: MIGRATED_EVENT,
      subscriptionCreatedAt: null,
      claim: null,
    };

    if (!bound) {
      if (event.stripeSubscriptionId) {
        const moved = await this.repo.findWorkspaceBillingBySubscriptionIdUnscoped(event.stripeSubscriptionId);
        if (moved) return "ignored";
      }
      ErrorReporter.captureMessage("Lemon Squeezy reported a moved subscription that no workspace holds", {
        level: "info",
        tags: { subscriptionId: event.subscriptionId },
      });
      return "ignored";
    }
    if (!event.stripeSubscriptionId || !this.stripe) {
      return this.refuse(
        "migrationUnbound",
        { ...notice, subscriptionId: event.subscriptionId },
        bound,
        event.stripeSubscriptionId,
      );
    }
    if (isWorkspaceDeleting(bound.deletingAt)) return "deferred";

    const stripe = this.stripe;
    const moved = await stripe.getSubscriptionOrThrowUnscoped(event.stripeSubscriptionId);
    const synced = await stripe.syncSubscription(bound, moved);
    if (!synced) {
      const current = await this.repo.findWorkspaceBillingUnscoped(bound.companyId);
      if (current && isWorkspaceDeleting(current.deletingAt)) return "deferred";
      if (!current || current.lemonSqueezyId === event.stripeSubscriptionId) return "ignored";
      throw new Error("The workspace's billing binding changed while the moved subscription was bound");
    }

    if (synced.changedPlan)
      await this.deleteAccountsForPlan.invoke({ companyId: synced.companyId, plan: synced.changedPlan });
    await this.freePlan.syncUnscoped(synced.companyId).catch((error: unknown) => {
      ErrorReporter.captureException(error, { tags: { kind: "free-plan-pause-sync", companyId: synced.companyId } });
    });
    return "applied";
  }

  private provider(subscriptionId: string) {
    return this.subscriptionService.getSubscriptionOrThrowUnscoped(subscriptionId);
  }

  private async notePayment(event: LemonSqueezyWebhookEvent) {
    const { claim } = event;
    if (!claim || isForged(claim)) return "ignored" as const;
    if (await this.repo.findWorkspaceBillingUnscoped(claim.companyId)) return "ignored" as const;

    return this.acknowledgeMissingWorkspace(event, claim);
  }

  private async acknowledgeMissingWorkspace(event: LemonSqueezyWebhookEvent, claim: WorkspaceClaim) {
    if (PAYMENT_EVENTS.has(event.eventName)) {
      await this.alertOrThrow("workspaceMissing", event, null, null);
      return "ignored" as const;
    }

    ErrorReporter.captureMessage("Lemon Squeezy event for a missing workspace acknowledged without changes", {
      level: "info",
      tags: { eventName: event.eventName, subscriptionId: event.subscriptionId, companyId: claim.companyId },
    });
    return "ignored" as const;
  }

  private async apply(
    event: LemonSqueezyWebhookEvent,
    workspace: WorkspaceBilling,
    subscription: () => Promise<LemonSqueezySubscription>,
    announce?: () => Promise<void>,
  ): Promise<LemonSqueezyWebhookOutcome> {
    if (isWorkspaceDeleting(workspace.deletingAt)) return "deferred";

    const incoming = await subscription();
    if (awaitsStripeBinding(workspace, incoming.data.attributes.status)) {
      ErrorReporter.captureMessage("Lemon Squeezy ended a subscription that waits for its move to Stripe", {
        level: "warning",
        tags: { eventName: event.eventName, subscriptionId: event.subscriptionId, companyId: workspace.companyId },
      });
      return "deferred";
    }

    const synced = await this.subscriptionService.syncSubscription(workspace, incoming);
    if (!synced) {
      const current = await this.repo.findWorkspaceBillingUnscoped(workspace.companyId);
      if (!current) {
        return this.acknowledgeMissingWorkspace(event, {
          companyId: workspace.companyId,
          signature: event.claim?.signature ?? null,
        });
      }
      if (isWorkspaceDeleting(current.deletingAt)) return "deferred";
      throw new Error("The workspace's billing binding changed while the event was processed");
    }

    await announce?.();
    if (synced.active) {
      await this.funnel
        .recordFunnelEventUnscoped({ companyId: synced.companyId, type: "paid", occurredAt: new Date() })
        .catch((error: unknown) => {
          ErrorReporter.captureException(error, { tags: { kind: "funnel-paid", companyId: synced.companyId } });
        });
    }
    const planInForce = synced.changedPlan ?? (synced.becameActive ? synced.plan : null);
    if (planInForce) await this.deleteAccountsForPlan.invoke({ companyId: synced.companyId, plan: planInForce });
    await this.freePlan.syncUnscoped(synced.companyId).catch((error: unknown) => {
      ErrorReporter.captureException(error, { tags: { kind: "free-plan-pause-sync", companyId: synced.companyId } });
    });

    return "applied" as const;
  }

  private async refuse(
    reason: BillingWebhookAlertReason,
    event: LemonSqueezyWebhookEvent,
    workspace: WorkspaceBilling | null,
    otherSubscriptionId: string | null = null,
  ) {
    await this.alertOrThrow(reason, event, workspace, otherSubscriptionId);
    return "refused" as const;
  }

  private async alertOrThrow(...args: Parameters<ProcessLemonSqueezyWebhookInteractor["alert"]>) {
    if (!(await this.alert(...args)))
      throw new Error("The billing webhook alert could not be sent; the provider retries the event");
  }

  private async alertAfterChange(...args: Parameters<ProcessLemonSqueezyWebhookInteractor["alert"]>) {
    const [reason, event, workspace, otherSubscriptionId] = args;
    const context = {
      level: "error" as const,
      tags: { reason, eventName: event.eventName, subscriptionId: event.subscriptionId },
      extra: { companyId: workspace?.companyId ?? null, otherSubscriptionId },
    };
    try {
      if (!(await this.alert(...args)))
        ErrorReporter.captureMessage("Billing webhook alert could not be sent", context);
    } catch (error) {
      ErrorReporter.captureException(error, context);
    }
  }

  static operatorAlert(input: {
    reason: BillingWebhookAlertReason;
    provider: "Lemon Squeezy" | "Stripe";
    eventName: string;
    subscriptionId: string;
    workspaceId: string | null;
    workspaceName: string | null;
    otherSubscriptionId: string | null;
  }) {
    return {
      to: env.RESEND_OPERATOR_EMAIL,
      subject: billingWebhookAlertCopy(input.reason, input.provider).subject,
      react: React.createElement(BillingWebhookAlert, {
        ...input,
        layoutCopy: DEFAULT_EMAIL_LAYOUT_COPY,
        locale: DEFAULT_LOCALE,
      }),
    };
  }

  private async alert(
    reason: BillingWebhookAlertReason,
    event: LemonSqueezyWebhookEvent,
    workspace: WorkspaceBilling | null,
    otherSubscriptionId: string | null,
  ): Promise<boolean> {
    return this.emailService.send({
      to: env.RESEND_OPERATOR_EMAIL,
      subject: BILLING_WEBHOOK_ALERT_COPY[reason].subject,
      react: React.createElement(BillingWebhookAlert, {
        reason,
        eventName: event.eventName,
        subscriptionId: event.subscriptionId,
        workspaceId: workspace?.companyId ?? event.claim?.companyId ?? null,
        workspaceName: workspace?.name ?? null,
        otherSubscriptionId,
        layoutCopy: DEFAULT_EMAIL_LAYOUT_COPY,
        locale: DEFAULT_LOCALE,
      }),
    });
  }
}
