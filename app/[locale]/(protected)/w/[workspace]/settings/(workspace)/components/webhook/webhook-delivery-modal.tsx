"use client";

import type { WebhookDeliveryModalStore } from "./webhook-delivery-modal.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Action, WebhookDeliveryStatus } from "@/generated/prisma";

import { WEBHOOK_DELIVERY_QUEUE_STATUS_CHIP_COLOR } from "@/features/webhook/webhook-delivery-chip-colors";
import { AppModal, AppModalTitle } from "@/components/modal/app-modal";
import { APP_MODAL_TITLE_CLASS } from "@/components/modal/app-modal-heading";
import { cn } from "@/core/utils/cn";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";
import { InfoRow } from "@/components/shared/info-row";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { AppChip } from "@/components/chip/app-chip";
import { CodeBlockAccordion } from "@/components/shared/code-block-accordion";
import { eventLabel } from "@/features/event/event-label";

type Props = {
  store: WebhookDeliveryModalStore;
};

export const WebhookDeliveryModal = observer(({ store }: Props) => {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const delivery = store.form;

  return (
    <AppModal
      titleInContent
      actions={
        store.allows(Action.create) &&
        delivery.event.startsWith("record.") &&
        Boolean(delivery.requestBody) &&
        !delivery.nextAttemptAt &&
        (delivery.status === WebhookDeliveryStatus.success || delivery.status === WebhookDeliveryStatus.failed)
          ? [
              {
                id: "resend-webhook-delivery",
                anchorId: "webhook-delivery-modal-resend",
                label: t("WebhookDeliveryModal.resend"),
                icon: RefreshCw,
                busy: store.isResending,
                onClick: () => store.resend(),
              },
            ]
          : []
      }
      size="xl"
      store={store}
      title={t("WebhookDeliveryModal.title")}
    >
      <AppCard>
        <AppCardHeader>
          <div className="flex min-w-0 items-center gap-2">
            <AppModalTitle className={cn("grow truncate", APP_MODAL_TITLE_CLASS)}>
              {t("WebhookDeliveryModal.title")}
            </AppModalTitle>

            <AppChip size="sm" variant={WEBHOOK_DELIVERY_QUEUE_STATUS_CHIP_COLOR[delivery.status]}>
              {t(`WebhookDeliveryModal.deliveryStatus.${delivery.status}`)}
            </AppChip>
          </div>
        </AppCardHeader>

        <AppCardBody>
          <InfoRow label={t("WebhookDeliveryModal.url")}>{delivery.url}</InfoRow>

          {delivery.event && (
            <InfoRow label={t("WebhookDeliveryModal.event")}>
              <AppChip size="sm" variant="secondary">
                {eventLabel(t, delivery.event)}
              </AppChip>
            </InfoRow>
          )}

          {delivery.event && (
            <InfoRow label={t("WebhookDeliveryModal.entity")}>
              {delivery.event.startsWith("record.") && delivery.requestBody ? t("RecordModel.record") : "-"}
            </InfoRow>
          )}

          <InfoRow label={t("WebhookDeliveryModal.createdAt")}>
            {intlStore.formatDescriptiveShortDateTime(delivery.createdAt)}
          </InfoRow>

          <InfoRow label={t("WebhookDeliveryModal.statusCode")}>{delivery.statusCode?.toString() ?? "-"}</InfoRow>

          <InfoRow label={t("WebhookDeliveryModal.responseMessage")}>{delivery.responseMessage ?? "-"}</InfoRow>

          {delivery.requestBody ? (
            <CodeBlockAccordion
              code={JSON.stringify(delivery.requestBody, null, 2)}
              title={t("WebhookDeliveryModal.eventPayload")}
            />
          ) : (
            <InfoRow label={t("WebhookDeliveryModal.eventPayload")}>-</InfoRow>
          )}
        </AppCardBody>
      </AppCard>
    </AppModal>
  );
});
