"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Action, Resource } from "@/generated/prisma";

import { TopBarPrimaryButton } from "@/components/shared/top-bar-action-buttons";
import { ThemedImage } from "@/components/shared/themed-image";
import { useRootStore } from "@/core/stores/root-store.provider";
import { runUserAction } from "@/core/errors/report-application-error";

export const SubscribeManageButton = observer(() => {
  const t = useTranslations();
  const { subscriptionStore, userStore } = useRootStore();

  if (!userStore.can(Resource.company, Action.update)) return null;

  const subscription = subscriptionStore.subscription;
  const stripe = subscription?.billingProvider === "stripe";
  const icon = stripe ? undefined : (
    <ThemedImage
      alt="Lemon Squeezy"
      className="rounded-none object-contain"
      height={14}
      src="lemonsqueezy.svg"
      width={14}
    />
  );

  if (!subscription?.hasBillingPortal) return null;

  return (
    <TopBarPrimaryButton
      anchorId="settings-billing-manage"
      label={stripe ? t("Subscription.manageBilling") : t("Subscription.manageWithLemonSqueezy")}
      leading={icon}
      onClick={() => runUserAction(() => subscriptionStore.handleManageBilling())}
    />
  );
});
