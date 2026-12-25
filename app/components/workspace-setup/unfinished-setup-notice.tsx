"use client";

import type { UnfinishedSetup } from "@/ee/workspace-setup/unfinished-setup";
import type { WorkspaceSetupPhase } from "@/ee/workspace-setup/workspace-setup.schema";

import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { retryWorkspaceSetupPhaseAction } from "@/app/[locale]/(protected)/onboarding/wizard/workspace-setup-actions";
import { Alert } from "@/components/shared/alert";
import { Button } from "@/components/ui/button";
import { ButtonSpinner } from "@/components/ui/spinner";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { actionData } from "@/core/utils/action-data";
import { startBackgroundPoll } from "@/core/utils/background-poll";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { serializedFailureErrorTree } from "@/core/validation/validation.utils";
import { useApplyOnChange } from "@/hooks/use-apply-on-change";
import { useRouter } from "@/i18n/navigation";

import { getUnfinishedSetupAction } from "./actions";
import { SetupSupportButton, useSetupFailureMessage, useSetupPhaseLabels } from "./setup-phase-text";

const BUILD_POLL_INTERVAL_MS = 5_000;

type Props = {
  initial: UnfinishedSetup | null;
  className?: string;
};

export function UnfinishedSetupNotice({ initial, className }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const labels = useSetupPhaseLabels();
  const failureMessage = useSetupFailureMessage();
  const [setup, setSetup] = useState(initial);
  const [retrying, setRetrying] = useState<WorkspaceSetupPhase | null>(null);
  const [restarted, setRestarted] = useState(false);
  const notice = useRef<HTMLDivElement>(null);
  const building = setup?.building ?? false;
  useApplyOnChange(initial, setSetup);

  const refresh = useCallback(async () => {
    const next = await actionData(getUnfinishedSetupAction());
    setSetup(next);
    if (!next?.building) router.refresh();
  }, [router]);

  useEffect(() => {
    if (!building) return;
    return startBackgroundPoll({ refresh, intervalMs: BUILD_POLL_INTERVAL_MS, onError: reportApplicationError });
  }, [building, refresh]);

  if (!setup || (!setup.failedPhases.length && !restarted)) return null;

  const retry = async (phase: WorkspaceSetupPhase) => {
    setRetrying(phase);
    try {
      const result = await retryWorkspaceSetupPhaseAction({ setupId: setup.setupId, phase });
      if (result.ok) setRestarted(true);
      else if (notifyIfWorkspaceChanged(result)) return;
      else toastZodErrorTree(serializedFailureErrorTree(result.failure));
      await refresh();
      notice.current?.focus({ preventScroll: true });
    } finally {
      setRetrying(null);
    }
  };

  if (!setup.failedPhases.length) {
    return (
      <Alert
        ref={notice}
        className={className}
        data-unfinished-setup="building"
        description={t("WorkspaceSetup.build.keepsRunning")}
        icon={<ButtonSpinner />}
        role="status"
        tabIndex={-1}
        title={t("WorkspaceSetup.build.title")}
        variant="info"
      />
    );
  }

  return (
    <Alert
      ref={notice}
      stacked
      className={className}
      data-unfinished-setup="failed"
      description={t("WorkspaceSetup.build.failedBody")}
      tabIndex={-1}
      title={t("WorkspaceSetup.build.failedTitle")}
      variant="warning"
    >
      <ul className="mt-2 flex flex-col gap-3">
        {setup.failedPhases.map(({ key, error }) => (
          <li key={key} className="flex flex-col gap-2" data-phase={key}>
            <span>
              <span className="font-medium text-foreground">{labels[key]}</span>

              <span className="block">{failureMessage(error)}</span>
            </span>

            <span className="flex flex-wrap gap-2">
              <Button
                aria-label={`${t("WorkspaceSetup.build.retry")}: ${labels[key]}`}
                disabled={retrying !== null}
                size="xs"
                type="button"
                variant="secondary"
                onClick={() => runUserAction(() => retry(key))}
              >
                {retrying === key ? <ButtonSpinner /> : <RotateCcw />}

                {t("WorkspaceSetup.build.retry")}
              </Button>

              {error === "spendCap" ? <SetupSupportButton size="xs" /> : null}
            </span>
          </li>
        ))}
      </ul>
    </Alert>
  );
}
