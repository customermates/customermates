"use client";

import { useMemo } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Action, Resource, SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";
import type { FileStorageUsageDto } from "@/features/record-files/record-file.schema";
import type { PlanUsageDto } from "@/ee/subscription/get-plan-usage.interactor";
import type { PurchasablePlanId } from "@/core/commercial/plan-catalog";

import { useRootStore } from "@/core/stores/root-store.provider";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { TopBarActionButtons } from "@/components/shared/top-bar-action-buttons";

import { SubscriptionPanel } from "./subscription-panel";
import { SubscribeManageButton } from "./subscribe-manage-button";
import { BillingNoticeDialog } from "./billing-notice-dialog";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";

type Props = {
  initialSubscription: SubscriptionDto | null;
  storage: FileStorageUsageDto | null;
  usage?: PlanUsageDto | null;
  focusPlan?: PurchasablePlanId;
  recommendedPlan?: PurchasablePlanId | null;
};

const SubscriptionViewContent = observer((props: Props) => {
  const { initialSubscription, storage, usage = null, focusPlan, recommendedPlan = null } = props;
  const t = useTranslations();
  const { subscriptionStore, userStore } = useRootStore();

  const subscription = subscriptionStore.subscription ?? initialSubscription;
  const showRefresh =
    userStore.can(Resource.company, Action.update) &&
    subscription?.hasActiveSubscription === true &&
    subscription.plan !== SubscriptionPlan.enterprise &&
    subscription.status !== SubscriptionStatus.trial;

  const topBarActions = useMemo(
    () => (
      <div className="flex items-center gap-1">
        {showRefresh && (
          <TopBarActionButtons
            actions={[
              {
                id: "refresh",
                anchorId: "settings-billing-refresh",
                icon: RefreshCw,
                label: t("Common.actions.refresh"),
                onClick: () => subscriptionStore.handleRefresh(),
              },
            ]}
          />
        )}

        <SubscribeManageButton />
      </div>
    ),
    [showRefresh, subscriptionStore, t],
  );
  useSetTopBarActions(topBarActions);

  return (
    <div className="animate-page-result-in flex w-full max-w-3xl flex-col gap-4 motion-reduce:animate-none">
      <SubscriptionPanel
        focusPlan={focusPlan}
        initialSubscription={initialSubscription}
        recommendedPlan={recommendedPlan}
        storage={storage}
        usage={usage}
      />

      <BillingNoticeDialog />
    </div>
  );
});

export const SubscriptionView = serverRenderedClient(SubscriptionViewContent);
