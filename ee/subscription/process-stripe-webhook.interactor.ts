import type { StripeBillingService } from "./stripe-billing.service";
import type { StripeSubscriptionState } from "./stripe-subscription";
import type { FreePlanPauseService } from "./free-plan-pause.service";
import type { ProcessLemonSqueezyWebhookRepo, WorkspaceBilling } from "./process-lemon-squeezy-webhook.repo";
import type { DeleteAccountsForPlanInteractor } from "@/ee/messaging/connect/delete-accounts-for-plan.interactor";
import type { EmailService } from "@/features/email/email.service";
import type { OnboardingFunnelRepo } from "@/features/onboarding-funnel/onboarding-funnel.repo";

import * as ErrorReporter from "@/core/observability/server";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { env } from "@/env";
import { isWorkspaceDeleting } from "@/features/workspace/workspace-deletion-marker";

import {
  ProcessLemonSqueezyWebhookInteractor,
  type BillingWebhookAlertReason,
} from "./process-lemon-squeezy-webhook.interactor";

import { isCheckoutWorkspaceSignature } from "./checkout-workspace-signature";
import { hasLiveSubscription } from "./entitlements";
import { isStripeSubscriptionId } from "./stripe-subscription";

type WorkspaceClaim = { companyId: string; signature: string | null };

export type StripeWebhookEvent = {
  kind: "subscription" | "payment";
  eventType: string;
  subscriptionId: string;
  claim: WorkspaceClaim | null;
};

export type StripeWebhookOutcome = "applied" | "ignored" | "refused" | "deferred";

type Provider = Pick<StripeBillingService, "getSubscriptionOrThrowUnscoped" | "syncSubscription" | "offerOf">;

@SystemInteractor
export class ProcessStripeWebhookInteractor {
  constructor(
    private repo: ProcessLemonSqueezyWebhookRepo,
    private stripe: Provider,
    private deleteAccountsForPlan: Pick<DeleteAccountsForPlanInteractor, "invoke">,
    private mail: Pick<EmailService, "send">,
    private freePlan: Pick<FreePlanPauseService, "syncUnscoped">,
    private funnel: Pick<OnboardingFunnelRepo, "recordFunnelEventUnscoped">,
  ) {}

  async invoke(event: StripeWebhookEvent): Promise<StripeWebhookOutcome> {
    const bound = await this.repo.findWorkspaceBillingBySubscriptionIdUnscoped(event.subscriptionId);
    if (bound) return this.apply(event, bound, await this.provider(event.subscriptionId));
    if (event.kind === "payment") return "ignored";

    const incoming = await this.provider(event.subscriptionId);
    if (!this.stripe.offerOf(incoming)) return "ignored";

    const { claim } = event;
    if (!claim) {
      ErrorReporter.captureMessage("Stripe subscription of a Customermates product names no workspace", {
        level: "warning",
        tags: { eventType: event.eventType, subscriptionId: event.subscriptionId },
      });
      return "ignored";
    }
    if (claim.signature === null) return this.refuse("unsigned", event, null);
    if (!isCheckoutWorkspaceSignature(claim.companyId, claim.signature, env.BETTER_AUTH_SECRET))
      return this.refuse("forged", event, null);

    const workspace = await this.repo.findWorkspaceBillingUnscoped(claim.companyId);
    if (!workspace) return this.acknowledgeMissingWorkspace(event, claim, incoming);
    if (isWorkspaceDeleting(workspace.deletingAt)) return "deferred";
    if (!incoming.live) return "ignored";
    if (!hasLiveSubscription(workspace)) return this.apply(event, workspace, incoming);

    const current = isStripeSubscriptionId(workspace.lemonSqueezyId)
      ? await this.provider(workspace.lemonSqueezyId)
      : null;
    if (current === null || incoming.createdAt.getTime() > current.createdAt.getTime()) {
      return this.apply(event, workspace, incoming, () =>
        this.alertAfterChange("replaced", event, workspace, workspace.lemonSqueezyId),
      );
    }

    return this.refuse("duplicate", event, workspace, workspace.lemonSqueezyId);
  }

  private provider(subscriptionId: string) {
    return this.stripe.getSubscriptionOrThrowUnscoped(subscriptionId);
  }

  private async acknowledgeMissingWorkspace(
    event: StripeWebhookEvent,
    claim: WorkspaceClaim,
    subscription: StripeSubscriptionState,
  ): Promise<StripeWebhookOutcome> {
    if (subscription.live) {
      await this.alertOrThrow("workspaceMissing", event, null, null, claim.companyId);
      return "ignored";
    }

    ErrorReporter.captureMessage("Stripe event for a missing workspace acknowledged without changes", {
      level: "info",
      tags: { eventType: event.eventType, subscriptionId: event.subscriptionId, companyId: claim.companyId },
    });
    return "ignored";
  }

  private async apply(
    event: StripeWebhookEvent,
    workspace: WorkspaceBilling,
    subscription: StripeSubscriptionState,
    announce?: () => Promise<void>,
  ): Promise<StripeWebhookOutcome> {
    if (isWorkspaceDeleting(workspace.deletingAt)) return "deferred";

    const synced = await this.stripe.syncSubscription(workspace, subscription);
    if (!synced) {
      const current = await this.repo.findWorkspaceBillingUnscoped(workspace.companyId);
      if (!current) return "ignored";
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

    return "applied";
  }

  private async refuse(
    reason: BillingWebhookAlertReason,
    event: StripeWebhookEvent,
    workspace: WorkspaceBilling | null,
    otherSubscriptionId: string | null = null,
  ): Promise<StripeWebhookOutcome> {
    await this.alertOrThrow(reason, event, workspace, otherSubscriptionId, event.claim?.companyId ?? null);
    return "refused";
  }

  private async alertOrThrow(...args: Parameters<ProcessStripeWebhookInteractor["alert"]>) {
    if (!(await this.alert(...args)))
      throw new Error("The billing webhook alert could not be sent; Stripe retries the event");
  }

  private async alertAfterChange(
    reason: BillingWebhookAlertReason,
    event: StripeWebhookEvent,
    workspace: WorkspaceBilling,
    otherSubscriptionId: string | null,
  ) {
    const context = {
      level: "error" as const,
      tags: { reason, eventType: event.eventType, subscriptionId: event.subscriptionId },
      extra: { companyId: workspace.companyId, otherSubscriptionId },
    };
    try {
      if (!(await this.alert(reason, event, workspace, otherSubscriptionId, workspace.companyId)))
        ErrorReporter.captureMessage("Billing webhook alert could not be sent", context);
    } catch (error) {
      ErrorReporter.captureException(error, context);
    }
  }

  private async alert(
    reason: BillingWebhookAlertReason,
    event: StripeWebhookEvent,
    workspace: WorkspaceBilling | null,
    otherSubscriptionId: string | null,
    claimedCompanyId: string | null,
  ): Promise<boolean> {
    return this.mail.send(
      ProcessLemonSqueezyWebhookInteractor.operatorAlert({
        reason,
        provider: "Stripe",
        eventName: event.eventType,
        subscriptionId: event.subscriptionId,
        workspaceId: workspace?.companyId ?? claimedCompanyId,
        workspaceName: workspace?.name ?? null,
        otherSubscriptionId,
      }),
    );
  }
}
