"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { WebhookDeliveryDto } from "@/features/webhook/get-webhook-deliveries.interactor";

import { useMemo } from "react";
import { useTranslations } from "next-intl";

import { AppChip } from "@/components/chip/app-chip";
import { EmptyValue } from "@/components/shared/empty-value";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { WEBHOOK_DELIVERY_QUEUE_STATUS_CHIP_COLOR } from "@/features/webhook/webhook-delivery-chip-colors";
import { eventLabel } from "@/features/event/event-label";

export function useWebhookDeliveryColumns(): ColumnDef<WebhookDeliveryDto>[] {
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();
  return useMemo<ColumnDef<WebhookDeliveryDto>[]>(
    () => [
      {
        id: "name",
        header: t("Common.table.columns.url"),
        cell: ({ row }) => <span className="truncate text-sm">{row.original.url}</span>,
      },
      {
        id: "event",
        header: t("Common.table.columns.event"),
        cell: ({ row }) => (
          <AppChip size="sm" variant="secondary">
            {eventLabel(t, row.original.event)}
          </AppChip>
        ),
      },
      {
        id: "entity",
        header: t("Common.table.columns.entity"),
        cell: ({ row }) => (
          <span className="text-sm">
            {row.original.event.startsWith("record.") && row.original.requestBody ? t("RecordModel.record") : "-"}
          </span>
        ),
      },
      {
        id: "status",
        header: t("Common.table.columns.status"),
        cell: ({ row }) => (
          <AppChip size="sm" variant={WEBHOOK_DELIVERY_QUEUE_STATUS_CHIP_COLOR[row.original.status]}>
            {t(`WebhookDeliveryModal.deliveryStatus.${row.original.status}`)}
          </AppChip>
        ),
      },
      {
        id: "statusCode",
        header: t("Common.table.columns.statusCode"),
        cell: ({ row }) =>
          row.original.statusCode ? <span className="text-sm">{row.original.statusCode}</span> : <EmptyValue />,
      },
      {
        accessorKey: "createdAt",
        id: "createdAt",
        header: t("Common.table.columns.createdAt"),
        cell: ({ row }) => (
          <span className="text-sm">{intlStore.formatDescriptiveShortDateTime(row.original.createdAt)}</span>
        ),
      },
    ],
    [intlStore, t],
  );
}
