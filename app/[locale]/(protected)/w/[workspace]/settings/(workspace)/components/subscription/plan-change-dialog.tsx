"use client";

import { useTranslations } from "next-intl";

import { ConfirmDialog } from "@/components/modal/confirm-dialog";

type Props = {
  plan: string | null;
  onCancel: () => void;
  onOpen: () => Promise<void>;
};

export function PlanChangeDialog({ plan, onCancel, onOpen }: Props) {
  const t = useTranslations();
  const name = plan ?? "";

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
