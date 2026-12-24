import type { AppMode } from "@/core/config/environment";
import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";

export function trialCardVisible(input: {
  appMode: AppMode;
  restricted: boolean;
  subscription: Pick<SubscriptionDto, "status" | "hasActiveSubscription" | "checkout" | "onFreePlan"> | null;
  trialDaysLeft: number | null;
  onBillingPage: boolean;
  canOpenBilling: boolean;
}): boolean {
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
