"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { WebhookDto } from "@/features/webhook/webhook.schema";

import { useMemo } from "react";
import { useTranslations } from "next-intl";

import { AppChip } from "@/components/chip/app-chip";
import { AppChipStack } from "@/components/chip/app-chip-stack";
import { EmptyValue } from "@/components/shared/empty-value";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { eventLabel } from "@/features/event/event-label";

export function useWebhookColumns(): ColumnDef<WebhookDto>[] {
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();
  return useMemo<ColumnDef<WebhookDto>[]>(
    () => [
      {
        id: "name",
        header: t("Common.table.columns.url"),
        cell: ({ row }) => <span className="truncate text-sm">{row.original.url}</span>,
      },
      {
        id: "description",
        header: t("Common.table.columns.description"),
        cell: ({ row }) =>
          row.original.description ? (
            <span className="truncate text-sm">{row.original.description}</span>
          ) : (
            <EmptyValue />
          ),
      },
      {
        id: "events",
        header: t("Common.table.columns.events"),
        cell: ({ row }) => (
          <AppChipStack
            items={row.original.events.map((event) => ({
              id: event,
              label: eventLabel(t, event),
            }))}
            size="sm"
          />
        ),
      },
      {
        id: "status",
        header: t("Common.table.columns.status"),
        cell: ({ row }) =>
          row.original.enabled ? (
            <AppChip size="sm" variant="success">
              {t("WebhookModal.enabled")}
            </AppChip>
          ) : row.original.pausedReason ? (
            <AppChip size="sm" variant="warning">
              {t("WebhookModal.paused")}
            </AppChip>
          ) : (
            <AppChip size="sm" variant="destructive">
              {t("WebhookModal.disabled")}
            </AppChip>
          ),
      },
      {
        accessorKey: "createdAt",
        id: "createdAt",
        header: t("Common.table.columns.createdAt"),
        cell: ({ row }) => (
          <span className="text-sm">{intlStore.formatDescriptiveShortDateTime(row.original.createdAt)}</span>
        ),
      },
      {
        accessorKey: "updatedAt",
        id: "updatedAt",
        header: t("Common.table.columns.updatedAt"),
        cell: ({ row }) => (
          <span className="text-sm">{intlStore.formatDescriptiveShortDateTime(row.original.updatedAt)}</span>
        ),
      },
    ],
    [intlStore, t],
  );
}
