"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { ConfirmDialog } from "@/components/modal/confirm-dialog";
import { useRootStore } from "@/core/stores/root-store.provider";

/** Tells an admin who does not pay the subscription why Lemon Squeezy only offers them the card page. */
export const BillingNoticeDialog = observer(() => {
  const t = useTranslations();
  const { subscriptionStore } = useRootStore();
  const notice = subscriptionStore.billingNotice;
  const close = () => subscriptionStore.setBillingNotice(null);

  if (notice?.kind === "payerOnly") {
    return (
      <ConfirmDialog
        open
        anchorScope="settings-billing-payer-only"
        description={
          notice.payer
            ? t("Subscription.payerOnly.description", { payer: notice.payer })
            : t("Subscription.payerOnly.descriptionUnknownPayer")
        }
        title={t("Subscription.payerOnly.title")}
        onCancel={close}
      />
    );
  }

  return (
    <ConfirmDialog
      anchorScope="settings-billing-card-only"
      confirmLabel={t("Subscription.cardOnly.open")}
      confirmVariant="ink"
      description={
        notice?.payer
          ? t("Subscription.cardOnly.description", { payer: notice.payer })
          : t("Subscription.cardOnly.descriptionUnknownPayer")
      }
      open={notice?.kind === "cardOnly"}
      title={t("Subscription.cardOnly.title")}
      onCancel={close}
      onConfirm={() => subscriptionStore.openCardPage()}
    />
  );
});
