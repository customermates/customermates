import { redirect } from "next/navigation";
import { appRedirectHref } from "@/features/auth/next/app-redirect";

import { SubscriptionExpiredView } from "./components/subscription-expired-view";

import { requireAccountState } from "@/features/auth/next/require";
import { isAwaitingFirstPlan, isSubscriptionLocked } from "@/ee/subscription/entitlements";
import { checkoutStateOf } from "@/ee/subscription/checkout-state";
import { billingProviderOf } from "@/ee/subscription/stripe-subscription";
import { env } from "@/env";
import { CenteredCardPage } from "@/components/shared/centered-card-page";
import { resolveSubscriptionRecoveryPath } from "@/features/auth/subscription-recovery";
import { settingsHref } from "@/core/navigation/settings-routes";
import { getGetWorkspaceDeletionInteractor, getGetWorkspaceLeaveInteractor } from "@/core/di";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

export default async function SubscriptionExpiredPage() {
  const resolution = await requireAccountState("subscription", settingsHref("billing"));
  const { subscription, user } = resolution;

  if (!user || !subscription || !isSubscriptionLocked(subscription))
    redirect(await appRedirectHref(settingsHref("billing")));

  const [deletion, leave] = await Promise.all([
    user.role?.isSystemRole ? unwrapPage(getGetWorkspaceDeletionInteractor().invoke()) : null,
    unwrapPage(getGetWorkspaceLeaveInteractor().invoke()),
  ]);

  return (
    <CenteredCardPage className="animate-page-result-in motion-reduce:animate-none">
      <SubscriptionExpiredView
        billingProvider={billingProviderOf(subscription.lemonSqueezyId, env.BILLING_PROVIDER)}
        checkout={checkoutStateOf(subscription.checkoutStartedAt)}
        deleteRefusal={deletion ? deletion.refusal : undefined}
        firstPlan={isAwaitingFirstPlan(subscription)}
        leaveRefusal={leave.refusal}
        recoveryPath={resolveSubscriptionRecoveryPath(user, subscription.plan)}
      />
    </CenteredCardPage>
  );
}
