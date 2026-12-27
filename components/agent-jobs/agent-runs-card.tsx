"use client";

import type { AgentJobPage, AgentJobSummary } from "@/features/agent-jobs/agent-job.schema";

import { observer } from "mobx-react-lite";
import { useLayoutEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowUpRight } from "lucide-react";

import { agentRuntimeName } from "@/components/agent-keys/agent-labels";
import { AppChip } from "@/components/chip/app-chip";
import { SettingsPanel, SettingsPanelMessage } from "@/components/shared/settings-panel";
import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Spinner } from "@/components/ui/spinner";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { cn } from "@/core/utils/cn";
import { IntlLink } from "@/i18n/navigation";

import { AgentJobTranscript } from "./agent-job-transcript";
import { agentJobErrorLabel, agentJobStatusLabel } from "./agent-job-labels";
import { agentJobStatusDotClass } from "./agent-job-status-color";

type Props = { page: AgentJobPage; sourceKind?: string; sourceId?: string };

const AgentRunRow = observer(({ job }: { job: AgentJobSummary }) => {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const { agentRunsStore, agentRunnersStore } = useRootStore();
  const open = agentRunsStore.expandedId === job.id;
  const detail = open ? agentRunsStore.expanded : null;
  const panelId = `agent-run-${job.id}`;
  const failed = job.error !== null;
  const outcome = job.error ? agentJobErrorLabel(t, job.error) : (job.result?.text ?? null);
  const runnerName = job.runnerId
    ? agentRunnersStore.items.find((runner) => runner.id === job.runnerId)?.name
    : undefined;

  return (
    <li className="border-b last:border-b-0" data-agent-run={job.id} data-status={job.status}>
      <button
        aria-controls={panelId}
        aria-expanded={open}
        className={cn(
          "flex w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left hover:bg-accent/40",
          FOCUS_EDGE_CLASS,
        )}
        id={`${panelId}-trigger`}
        type="button"
        onClick={() => runUserAction(() => agentRunsStore.toggle(job.id))}
      >
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", agentJobStatusDotClass(job.status))} />

        <span className="sr-only">{agentJobStatusLabel(t, job.status)}</span>

        <span className="flex min-w-0 flex-1 flex-col">
          {job.rule ? (
            <span className="line-clamp-2 text-sm wrap-anywhere" data-agent-run-rule={job.rule.id}>
              {job.rule.name}
            </span>
          ) : (
            <span className="truncate text-sm">{agentRuntimeName(t, job.runtime)}</span>
          )}

          {outcome ? (
            <span
              className={cn(
                "text-xs",
                failed
                  ? "line-clamp-3 wrap-anywhere text-destructive-soft-foreground"
                  : "truncate text-muted-foreground",
              )}
            >
              {outcome}
            </span>
          ) : null}
        </span>

        <span className="flex max-w-[50%] shrink-0 flex-col items-end gap-1 lg:flex-row lg:items-center lg:gap-3">
          <AppChip size="sm" variant="secondary">
            {runnerName ?? agentRuntimeName(t, job.runtime)}
          </AppChip>

          <span className="hidden shrink-0 text-end text-xs text-muted-foreground sm:block lg:w-40">
            {intlStore.formatDescriptiveShortDateTime(new Date(job.createdAt))}
          </span>
        </span>
      </button>

      <div aria-labelledby={`${panelId}-trigger`} id={panelId} role="region">
        {open && agentRunsStore.loadingDetailId === job.id ? (
          <div className="px-4 pb-3">
            <Spinner aria-label={t("PageState.loading")} size="sm" />
          </div>
        ) : null}

        {detail ? (
          <div className="px-4 pb-3">
            <AgentJobTranscript job={detail} />
          </div>
        ) : null}
      </div>
    </li>
  );
});

export const AgentRunsCard = observer(({ page, sourceKind, sourceId }: Props) => {
  const t = useTranslations();
  const { agentRunsStore } = useRootStore();

  useState(() => agentRunsStore.setPage(page, { sourceKind, sourceId }));
  useLayoutEffect(
    () => agentRunsStore.setPage(page, { sourceKind, sourceId }),
    [agentRunsStore, page, sourceKind, sourceId],
  );

  return (
    <SettingsPanel
      action={
        <Button asChild size="sm" variant="ghost">
          <IntlLink data-agent-runs-all="" href="/automations">
            {t("AgentsPage.allRuns")}

            <ArrowUpRight aria-hidden />
          </IntlLink>
        </Button>
      }
      id="agent-runs"
      title={t("AgentJobs.title")}
    >
      {agentRunsStore.items.length === 0 ? (
        <SettingsPanelMessage>{t("AgentJobs.empty")}</SettingsPanelMessage>
      ) : (
        <ul>
          {agentRunsStore.items.map((job) => (
            <AgentRunRow key={job.id} job={job} />
          ))}
        </ul>
      )}
    </SettingsPanel>
  );
});
