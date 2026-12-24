import type { AppMode } from "@/core/config/environment";
import type { PlanFitUsage } from "@/core/commercial/plan-fit";
import type { PlanUsageDto } from "@/ee/subscription/get-plan-usage.interactor";
import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";

import { lostOnFree, TRIAL_END_WINDOW_DAYS } from "@/core/commercial/plan-fit";

export type PlanCard =
  | { kind: "trial"; daysLeft: number; fit: PlanFitUsage | null }
  | { kind: "free"; usage: PlanUsageDto | null };

type WorkspacePlan = {
  appMode: AppMode;
  subscription: Pick<SubscriptionDto, "status" | "hasActiveSubscription" | "checkout" | "onFreePlan"> | null;
  trialDaysLeft: number | null;
  canOpenBilling: boolean;
};

export function trialCardVisible(input: WorkspacePlan & { restricted: boolean; onBillingPage: boolean }): boolean {
  return (
    input.appMode === "cloud" &&
    !input.restricted &&
    input.subscription?.status === "trial" &&
    !input.subscription.onFreePlan &&
    !input.subscription.hasActiveSubscription &&
    input.subscription.checkout !== "pending" &&
    input.trialDaysLeft !== null &&
    !input.onBillingPage &&
    input.canOpenBilling
  );
}

export function planCardFor(plan: WorkspacePlan): PlanCard | null {
  const { appMode, subscription, trialDaysLeft, canOpenBilling } = plan;
  const inTrial = trialCardVisible({ ...plan, restricted: false, onBillingPage: false });
  if (inTrial && trialDaysLeft !== null && trialDaysLeft <= TRIAL_END_WINDOW_DAYS)
    return { kind: "trial", daysLeft: trialDaysLeft, fit: null };
  if (appMode === "cloud" && canOpenBilling && subscription?.onFreePlan) return { kind: "free", usage: null };
  return null;
}

export function isOnLastTrialDay(card: PlanCard): boolean {
  return card.kind === "trial" && card.daysLeft <= 1;
}

export function planCardDismissedCookieName(card: PlanCard, workspaceKey: string): string {
  if (card.kind === "free") return `free_card_dismissed_${workspaceKey}`;
  const comesBack = isOnLastTrialDay(card) && card.fit !== null && lostOnFree(card.fit).length > 0;
  return `trial_card_dismissed_${workspaceKey}${comesBack ? "_last_day" : ""}`;
}
