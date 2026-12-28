"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { AutomationListItemDto } from "@/features/automation-rules/automations-list.schema";
import type { AutomationBuilderModel } from "./automation-builder-model";
import type { AutomationsStore } from "./automations.store";

import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { useTranslations } from "next-intl";

import { automationPausedReason } from "@/components/automations/automation-paused-reason";
import { AppChip } from "@/components/chip/app-chip";
import { EmptyValue } from "@/components/shared/empty-value";
import { Avatar } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { USER_STATUS_COLORS_MAP } from "@/constants/user-statuses";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { cn } from "@/core/utils/cn";
import { memberName } from "@/core/utils/member-name";
import { ROUTINE_RUN_STATUS_CHIP_COLOR } from "@/ee/routines/routine-run-chip-colors";

import { automationItemSentence } from "./automation-item-sentence";
import { automationItemShape } from "./automation-item-shape";
import { AutomationSwitch } from "./automation-switch";

const TWO_LINES_CLASS = "line-clamp-2 whitespace-normal wrap-anywhere max-sm:line-clamp-3";

type Options = {
  model: AutomationBuilderModel;
  store: AutomationsStore;
  canToggle: (item: AutomationListItemDto) => boolean;
};

export function useAutomationColumns({ model, store, canToggle }: Options): ColumnDef<AutomationListItemDto>[] {
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();

  return useMemo<ColumnDef<AutomationListItemDto>[]>(
    () => [
      {
        accessorKey: "name",
        id: "name",
        header: t("Common.table.columns.name"),
        cell: ({ row }) => (
          <span className={cn("block text-sm font-medium", TWO_LINES_CLASS)}>{row.original.name}</span>
        ),
      },
      {
        id: "starts",
        header: t("Automations.columns.starts"),
        cell: ({ row }) => {
          const shape = automationItemShape(row.original, model, t, intlStore);
          if (!shape) return <EmptyValue />;
          const Icon = shape.start.icon;
          return (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className="flex min-w-0 items-center gap-2"
                  data-automation-starts={shape.start.schedule ? "schedule" : "event"}
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />

                  <span className={cn("min-w-0 text-sm", TWO_LINES_CLASS)}>{shape.start.text}</span>
                </span>
              </TooltipTrigger>

              <TooltipContent className="max-w-80">
                {automationItemSentence(row.original, model, t, intlStore)}
              </TooltipContent>
            </Tooltip>
          );
        },
      },
      {
        id: "steps",
        header: t("Automations.columns.steps"),
        cell: ({ row }) => {
          const shape = automationItemShape(row.original, model, t, intlStore);
          if (!shape || shape.steps.length === 0) return <EmptyValue />;
          return (
            <span className="flex items-center gap-1" data-automation-steps={shape.steps.length}>
              {shape.steps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <span key={step.key} className="flex items-center gap-1">
                    {index > 0 && <ChevronRight aria-hidden className="size-3 text-muted-foreground/60" />}

                    <span className="flex size-6 items-center justify-center rounded-md border bg-card">
                      <Icon aria-hidden className={step.agent ? "size-3.5" : "size-3.5 text-muted-foreground"} />
                    </span>
                  </span>
                );
              })}
            </span>
          );
        },
      },
      {
        id: "runsOn",
        header: t("Automations.columns.runsOn"),
        cell: ({ row }) => (
          <AppChip size="sm" variant={row.original.runsOn === "free" ? "secondary" : "info"}>
            {t(`Automations.runsOn.${row.original.runsOn}`)}
          </AppChip>
        ),
      },
      {
        accessorKey: "lastRunAt",
        id: "lastRunAt",
        header: t("Common.table.columns.lastRunAt"),
        cell: ({ row }) => {
          const { lastRunAt, lastRunStatus } = row.original;
          if (!lastRunAt || !lastRunStatus)
            return <span className="text-subdued text-sm">{t("Automations.neverRun")}</span>;
          return (
            <span className="flex items-center gap-2">
              <AppChip size="sm" variant={ROUTINE_RUN_STATUS_CHIP_COLOR[lastRunStatus]}>
                {t(`RoutineRunStatus.${lastRunStatus}`)}
              </AppChip>

              <span className="text-xs text-muted-foreground">{intlStore.formatRelativeTime(lastRunAt)}</span>
            </span>
          );
        },
      },
      {
        accessorKey: "runs30d",
        id: "runs30d",
        header: t("Automations.columns.runs30d"),
        cell: ({ row }) => (
          <span className="text-sm tabular-nums">{t("Automations.runs30d", { count: row.original.runs30d })}</span>
        ),
      },
      {
        id: "enabled",
        header: t("Automations.columns.enabled"),
        cell: ({ row }) => {
          const item = row.original;
          const pausedReason = automationPausedReason(item);
          return (
            <span
              className="flex flex-col gap-0.5"
              data-row-control=""
              role="presentation"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <span className="flex items-center gap-2">
                <AutomationSwitch allowed={canToggle(item)} item={item} store={store} />

                <span className="text-xs text-muted-foreground">
                  {item.enabled ? t("Automations.builder.active") : t("Automations.builder.paused")}
                </span>
              </span>

              {pausedReason && pausedReason !== "disabledByUser" && (
                <span
                  className="max-w-40 text-xs text-wrap text-warning-soft-foreground"
                  data-automation-paused-reason={pausedReason}
                >
                  {item.kind === "routine" && pausedReason === "planPaused"
                    ? t("RoutineModal.planPaused")
                    : t(`Automations.pausedReason.${pausedReason}`)}
                </span>
              )}
            </span>
          );
        },
      },
      {
        id: "owner",
        header: t("Common.table.columns.owner"),
        cell: ({ row }) => {
          const owner = row.original.owner;
          if (!owner) return <EmptyValue />;
          return (
            <div className="flex min-w-0 items-center gap-2">
              <Avatar name={[owner.firstName, owner.lastName]} size="sm" src={owner.avatarUrl} />

              <span className="truncate text-sm">{memberName(owner)}</span>

              {owner.status !== "active" && (
                <AppChip size="sm" variant={USER_STATUS_COLORS_MAP[owner.status]}>
                  {t(`Common.userStatuses.${owner.status}`)}
                </AppChip>
              )}
            </div>
          );
        },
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
    [canToggle, intlStore, model, store, t],
  );
}
