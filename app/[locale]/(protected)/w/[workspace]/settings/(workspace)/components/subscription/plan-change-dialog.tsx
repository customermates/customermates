"use client";

import type { BillingProvider } from "@/core/config/environment";

import { useTranslations } from "next-intl";

import { ConfirmDialog } from "@/components/modal/confirm-dialog";

type Props = {
  plan: string | null;
  provider?: BillingProvider;
  onCancel: () => void;
  onOpen: () => Promise<void>;
};

export function PlanChangeDialog({ plan, provider, onCancel, onOpen }: Props) {
  const t = useTranslations();
  const name = plan ?? "";

  if (provider === "stripe") {
    return (
      <ConfirmDialog
        anchorScope="settings-billing-plan-change-open"
        confirmLabel={t("Subscription.changeStripe.open")}
        confirmVariant="default"
        description={t("Subscription.changeStripe.where")}
        open={plan !== null}
        title={t("Subscription.changeStripe.title", { plan: name })}
        onCancel={onCancel}
        onConfirm={onOpen}
      >
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-foreground">
          <li>{t("Subscription.changeStripe.stepPlan")}</li>

          <li>{t("Subscription.changeStripe.stepSelect", { plan: name })}</li>

          <li>{t("Subscription.changeStripe.stepConfirm")}</li>
        </ol>

        <p className="text-sm text-muted-foreground">{t("Subscription.changeStripe.charge")}</p>
      </ConfirmDialog>
    );
  }

  return (
    <ConfirmDialog
      anchorScope="settings-billing-plan-change-open"
      confirmLabel={t("Subscription.change.open")}
      confirmVariant="default"
      description={t("Subscription.change.where")}
      open={plan !== null}
      title={t("Subscription.change.title", { plan: name })}
      onCancel={onCancel}
      onConfirm={onOpen}
    >
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-foreground">
        <li>{t("Subscription.change.stepMenu")}</li>

        <li>{t("Subscription.change.stepVariant", { plan: name })}</li>

        <li>{t("Subscription.change.stepSave")}</li>
      </ol>

      <p className="text-sm text-muted-foreground">{t("Subscription.change.charge")}</p>
    </ConfirmDialog>
  );
}
