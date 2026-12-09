"use client";

import { useEffect } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { ConfirmDialog } from "@/components/modal/confirm-dialog";
import { useRootStore } from "@/core/stores/root-store.provider";

export const PlanChangeDialog = observer(() => {
  const t = useTranslations();
  const { subscriptionStore } = useRootStore();
  const plan = subscriptionStore.planChangeTarget;

  useEffect(() => () => subscriptionStore.setPlanChangeTarget(null), [subscriptionStore]);

  if (!plan) return null;

  return (
    <ConfirmDialog
      open
      anchorScope="settings-billing-plan-change-open"
      confirmLabel={t("Subscription.change.open")}
      confirmVariant="ink"
      description={t("Subscription.change.where")}
      title={t("Subscription.change.title", { plan })}
      onCancel={() => subscriptionStore.setPlanChangeTarget(null)}
      onConfirm={() => subscriptionStore.handleManageBilling()}
    >
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-foreground">
        <li>{t("Subscription.change.stepMenu")}</li>

        <li>{t("Subscription.change.stepVariant", { plan })}</li>

        <li>{t("Subscription.change.stepSave")}</li>
      </ol>

      <p className="text-sm text-muted-foreground">{t("Subscription.change.charge")}</p>
    </ConfirmDialog>
  );
});
