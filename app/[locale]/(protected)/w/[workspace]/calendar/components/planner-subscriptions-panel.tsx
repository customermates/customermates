"use client";

import type { PlannerConfig, PlannerQuery } from "@/features/planner/planner.schema";
import type { SubscriptionList } from "@/features/planner/calendar-subscription.schema";
import type { TypedActionResult } from "@/core/utils/action-result";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Link, Trash2 } from "lucide-react";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { Alert } from "@/components/shared/alert";
import { useRecordValueFormat } from "@/components/records/record-value";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SectionRows } from "@/components/ui/section-rows";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CopyableCode } from "@/components/shared/copyable-code";
import { RetryNotice } from "@/components/shared/retry-notice";
import { actionData } from "@/core/utils/action-data";
import { captureApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { serializedFailureErrorTree } from "@/core/validation/validation.utils";
import { CALENDAR_SUBSCRIPTION_LIMIT } from "@/features/planner/calendar-subscription.schema";
import { calendarSubscriptionsAction, exportPlannerAction, getCalendarSubscriptionsAction } from "../actions";
import { PlannerSidePanel } from "./planner-side-panel";

function refused<T>(result: TypedActionResult<T>): result is Extract<TypedActionResult<T>, { ok: false }> {
  if (result.ok) return false;
  if (!notifyIfWorkspaceChanged(result.failure)) toastZodErrorTree(serializedFailureErrorTree(result.failure));
  return true;
}

export function PlannerSubscriptionsPanel({
  config,
  window,
  personalAvailable,
  truncated,
  onClose,
}: {
  config: PlannerConfig;
  window: PlannerQuery["window"];
  personalAvailable: boolean;
  truncated: boolean;
  onClose: () => void;
}) {
  const t = useTranslations();
  const format = useRecordValueFormat();
  const [includePersonalEvents, setIncludePersonalEvents] = useState(false);
  const [state, setState] = useState<SubscriptionList | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { showConfirmation } = useDeleteConfirmation();
  const createButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    setFailed(false);
    actionData(getCalendarSubscriptionsAction())
      .then((value) => {
        if (active) setState(value);
      })
      .catch((error: unknown) => {
        if (active) {
          setFailed(true);
          captureApplicationError(error);
        }
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  async function perform<T>(action: () => Promise<T>) {
    setBusy(true);
    try {
      return await action();
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    const result = await exportPlannerAction({ config, window, includePersonalEvents });
    if (refused(result)) return;
    const url = URL.createObjectURL(new Blob([result.data], { type: "text/calendar;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "customermates.ics";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function manage(input: Parameters<typeof calendarSubscriptionsAction>[0]) {
    const result = await calendarSubscriptionsAction(input);
    if (refused(result)) return false;
    setState(result.data);
    return true;
  }
  function createdAt(subscription: SubscriptionList["subscriptions"][number]) {
    return format.date(new Date(subscription.createdAt), { dateStyle: "medium", timeStyle: "short" });
  }
  function askToRevoke(subscription: SubscriptionList["subscriptions"][number], index: number) {
    showConfirmation({
      title: t("Planner.revokeConfirmTitle"),
      message: t("Planner.revokeConfirmDescription", { date: createdAt(subscription) }),
      confirmLabel: t("Planner.revokeSubscription"),
      successKey: "Planner.subscriptionRevoked",
      focusAfterConfirm: () => {
        const left = Array.from(list.current?.querySelectorAll("button") ?? []);
        const next = left[Math.min(index, left.length - 1)] ?? createButton.current;
        next?.focus({ preventScroll: true });
        return next !== null && next === document.activeElement;
      },
      onConfirm: () => perform(() => manage({ action: "revoke", id: subscription.id })),
    });
  }
  return (
    <PlannerSidePanel
      bodyClassName="gap-4 px-6 py-4"
      data-planner-subscriptions=""
      title={t("Planner.calendarSync")}
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">{t("Planner.syncDescription")}</p>

      {truncated && (
        <Alert className="px-3 py-2 text-xs" description={t("Planner.truncated")} role="status" variant="warning" />
      )}

      {personalAvailable && (
        <div className="flex items-start gap-2">
          <Checkbox
            checked={includePersonalEvents}
            id="planner-export-personal"
            onCheckedChange={(checked) => setIncludePersonalEvents(checked === true)}
          />

          <Label className="leading-snug" htmlFor="planner-export-personal">
            {t("Planner.includePersonal")}
          </Label>
        </div>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-medium">{t("Planner.snapshot")}</h3>

        <p className="text-sm text-muted-foreground">{t("Planner.snapshotDescription")}</p>

        <Button disabled={busy || truncated} variant="secondary" onClick={() => runUserAction(() => perform(download))}>
          <Download aria-hidden className="size-4" />

          {t("Planner.download")}
        </Button>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-medium">{t("Planner.subscription")}</h3>

        <p className="text-sm text-muted-foreground">{t("Planner.subscriptionDescription")}</p>

        {state?.created && (
          <div className="space-y-2 rounded-md border p-3">
            <Label>{t("Planner.privateUrl")}</Label>

            <CopyableCode id="planner-subscription-url" value={state.created.url} />

            <p className="text-xs text-muted-foreground">{t("Planner.privateUrlDescription")}</p>
          </div>
        )}

        {failed ? (
          <RetryNotice
            message={t("Planner.subscriptionsLoadFailed")}
            onRetry={() => setAttempt((value) => value + 1)}
          />
        ) : !state ? (
          <Skeleton className="h-9" />
        ) : (
          <>
            <Button
              ref={createButton}
              disabled={busy || truncated || state.subscriptions.length >= CALENDAR_SUBSCRIPTION_LIMIT}
              variant="secondary"
              onClick={() =>
                runUserAction(() => perform(() => manage({ action: "create", config, includePersonalEvents })))
              }
            >
              <Link aria-hidden className="size-4" />

              {t("Planner.createSubscription")}
            </Button>

            <SectionRows ref={list}>
              {state.subscriptions.map((subscription, index) => (
                <div key={subscription.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="text-sm">{t("Planner.subscriptionCreated", { date: createdAt(subscription) })}</span>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        aria-label={t("Planner.revokeSubscription")}
                        disabled={busy}
                        size="icon-sm"
                        variant="ghostDestructive"
                        onClick={() => askToRevoke(subscription, index)}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </TooltipTrigger>

                    <TooltipContent>{t("Planner.revokeSubscription")}</TooltipContent>
                  </Tooltip>
                </div>
              ))}
            </SectionRows>
          </>
        )}
      </section>
    </PlannerSidePanel>
  );
}
