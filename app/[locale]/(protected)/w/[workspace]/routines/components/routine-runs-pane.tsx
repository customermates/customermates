"use client";

import type { RoutineRunDto } from "@/ee/routines/routine.schema";
import type { RoutineModalStore } from "./routine-modal.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { AppChip } from "@/components/chip/app-chip";
import { Alert } from "@/components/shared/alert";
import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { runUserAction } from "@/core/errors/report-application-error";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { cn } from "@/core/utils/cn";
import { ROUTINE_RUN_STATUS_CHIP_COLOR } from "@/ee/routines/routine-run-chip-colors";
import { routineRunDetail, routineRunStopReason } from "@/ee/routines/routine-run-outcome";

import { RoutineEmptyState } from "./routine-empty-state";
import { eventLabel } from "@/features/event/event-label";

function RoutineRunRow({ run, store }: { run: RoutineRunDto; store: RoutineModalStore }) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const transcriptRestricted = Boolean(run.conversationId) && !store.canOpenRun(run);
  const chatSwitchRestricted = store.isRunSelectionBlockedByActiveChat(run);
  const selectionRestricted = transcriptRestricted || chatSwitchRestricted;
  const detail = routineRunDetail(run, t) || routineRunStopReason(run, t);
  const content = (
    <span className="flex w-full min-w-0 items-start gap-3">
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-sm font-medium">
            {run.triggerEvent ? eventLabel(t, run.triggerEvent) : t(`RoutineTriggerKind.${run.triggerKind}`)}
          </span>

          {run.chargedPct !== null && run.chargedPct > 0 && (
            <span className="text-subdued shrink-0 text-xs font-normal tabular-nums">
              {t("RoutineDetail.usageShare", { used: intlStore.formatAllowanceShare(run.chargedPct) })}
            </span>
          )}
        </span>

        <span className="text-subdued mt-0.5 block text-xs font-normal">
          {t("RoutineDetail.ranAs", { owner: run.executedByName })}
        </span>

        {detail && <p className="text-subdued mt-0.5 line-clamp-2 text-xs font-normal">{detail}</p>}

        {run.wikiProposalCount > 0 && (
          <p className="mt-0.5 text-xs font-normal text-foreground" data-routine-run-wiki-proposals="">
            {t("RoutineDetail.wikiProposals", { count: run.wikiProposalCount })}
          </p>
        )}
      </span>

      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <time suppressHydrationWarning className="text-subdued text-xs font-normal whitespace-nowrap">
          {intlStore.formatRelativeTime(run.createdAt)}
        </time>

        <AppChip size="sm" variant={ROUTINE_RUN_STATUS_CHIP_COLOR[run.status]}>
          {t(`RoutineRunStatus.${run.status}`)}
        </AppChip>
      </span>
    </span>
  );

  return (
    <div className="group flex items-center gap-1 overflow-hidden rounded-lg border" role="listitem">
      {selectionRestricted ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              aria-disabled="true"
              className={cn(
                "flex h-auto w-full min-w-0 flex-1 cursor-not-allowed justify-start rounded-lg px-3 py-2.5 text-left opacity-50",
                FOCUS_EDGE_CLASS,
              )}
              id={`routine-run-${run.id}`}
              role="button"
              tabIndex={0}
            >
              {content}
            </span>
          </TooltipTrigger>

          <TooltipContent>
            {transcriptRestricted
              ? t("RoutineDetail.transcriptOwnerOnly", {
                  owner: run.executedByName,
                })
              : t("AgentChat.ui.assistantWorking")}
          </TooltipContent>
        </Tooltip>
      ) : (
        <Button
          className="h-auto w-full min-w-0 flex-1 justify-start rounded-lg px-3 py-2.5 text-left"
          id={`routine-run-${run.id}`}
          type="button"
          variant="ghost"
          onClick={() => runUserAction(() => store.openRun(run))}
        >
          {content}
        </Button>
      )}
    </div>
  );
}

export const RoutineRunsPane = observer(({ store }: { store: RoutineModalStore }) => {
  const t = useTranslations();

  return (
    <section aria-labelledby="routine-runs-heading" className="min-w-0 space-y-3">
      <div>
        <h3 className="text-sm font-semibold outline-none" id="routine-runs-heading" tabIndex={-1}>
          {t("RoutineDetail.runs")}
        </h3>
      </div>

      {store.runsRequestState === "idle" || store.runsRequestState === "loading" ? (
        <div aria-busy="true" className="flex min-h-64 items-center justify-center" role="status">
          <Spinner aria-label={t("PageState.loading")} />
        </div>
      ) : store.runsRequestState === "error" ? (
        <Alert
          description={t("RoutineDetail.runsLoadErrorDescription")}
          title={t("RoutineDetail.runsLoadErrorTitle")}
          variant="destructive"
        >
          <Button
            className="mt-2"
            size="sm"
            type="button"
            variant="secondary"
            onClick={() => runUserAction(store.retryLoadRuns)}
          >
            {t("ErrorCard.retry")}
          </Button>
        </Alert>
      ) : store.runs.length === 0 ? (
        <RoutineEmptyState store={store} />
      ) : (
        <>
          <div className="space-y-1" role="list">
            {store.runs.map((run) => (
              <RoutineRunRow key={run.id} run={run} store={store} />
            ))}
          </div>

          {store.runsNextCursor && (
            <Button
              className="mb-2 w-full"
              disabled={store.isLoadingMoreRuns}
              id="routine-runs-load-more"
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => runUserAction(store.loadMoreRuns)}
            >
              {store.isLoadingMoreRuns && <Loader2 className="size-3.5 animate-spin" />}

              {t("Common.actions.loadMore")}
            </Button>
          )}
        </>
      )}
    </section>
  );
});
