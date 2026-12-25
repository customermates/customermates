import type { ProcessLemonSqueezyWebhookRepo } from "./process-lemon-squeezy-webhook.repo";
import type { StripeBillingService } from "./stripe-billing.service";

export type MovedSubscriptionRebindResult = {
  outcome: "unknownSubscription" | "unknownProduct" | "planned" | "bound" | "changedMeanwhile";
  line: string;
};

export async function rebindMovedSubscription(
  repo: Pick<ProcessLemonSqueezyWebhookRepo, "findWorkspaceBillingBySubscriptionIdUnscoped">,
  stripe: Pick<StripeBillingService, "getSubscriptionOrThrowUnscoped" | "offerOf" | "syncSubscription">,
  move: { lemonSqueezyId: string; stripeId: string; apply: boolean },
): Promise<MovedSubscriptionRebindResult> {
  const { lemonSqueezyId, stripeId, apply } = move;
  const workspace = await repo.findWorkspaceBillingBySubscriptionIdUnscoped(lemonSqueezyId);
  if (!workspace) {
    return {
      outcome: "unknownSubscription",
      line: `skip ${lemonSqueezyId} -> ${stripeId}: no workspace holds the Lemon Squeezy subscription`,
    };
  }

  const subscription = await stripe.getSubscriptionOrThrowUnscoped(stripeId);
  const offer = stripe.offerOf(subscription);
  if (!offer) {
    return {
      outcome: "unknownProduct",
      line: `skip ${workspace.companyId}: ${stripeId} is on product ${subscription.productId ?? "none"}, no plan product`,
    };
  }

  const change = `${workspace.companyId}: ${lemonSqueezyId} -> ${stripeId}, ${workspace.plan} -> ${offer.plan}, ${subscription.status}, ${subscription.quantity ?? "?"} seats`;
  if (!apply) return { outcome: "planned", line: `would bind ${change}` };

  const synced = await stripe.syncSubscription(workspace, subscription);
  return synced
    ? { outcome: "bound", line: `bound ${change}` }
    : { outcome: "changedMeanwhile", line: `changed meanwhile or being deleted, skipped ${change}` };
}
