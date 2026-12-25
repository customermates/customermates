"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { z } from "zod";
import type { RecordOperationStatusSchema } from "@/features/records/record-operation.schema";
import { Button } from "@/components/ui/button";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { useRootStore } from "@/core/stores/root-store.provider";

export function RecordOperationProgress({
  operationId,
  onCompleted,
  onStopped,
}: {
  operationId: string;
  onCompleted: () => Promise<void>;
  onStopped: () => void;
}) {
  const t = useTranslations();
  const { recordActions } = useRootStore();
  const [status, setStatus] = useState<z.infer<typeof RecordOperationStatusSchema> | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (error: unknown) => {
      if (cancelled || notifyIfWorkspaceChanged(error)) return;
      reportApplicationError(error);
      setFailed(true);
    };
    const poll = async () => {
      try {
        const result = await recordActions.getRecordOperationAction(operationId);
        if (cancelled) return;
        if (!result.ok) {
          if (!notifyIfWorkspaceChanged(result)) setFailed(true);
          return;
        }
        setStatus(result.data);
        setFailed(false);
        if (result.data.state === "completed") {
          await onCompleted();
          return;
        }
        if (result.data.state === "pending" || result.data.state === "staging") {
          timer = setTimeout(() => {
            void poll().catch(fail);
          }, 2000);
        }
      } catch (error) {
        fail(error);
      }
    };
    void poll().catch(fail);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [operationId, onCompleted, recordActions, retry]);
  const perform = async (action: "cancel" | "resume") => {
    setBusy(true);
    try {
      const result = await (action === "cancel"
        ? recordActions.cancelRecordOperationAction(operationId)
        : recordActions.resumeRecordOperationAction(operationId));
      if (!result.ok) {
        if (!notifyIfWorkspaceChanged(result)) setFailed(true);
        return;
      }
      setRetry((value) => value + 1);
    } catch (error) {
      if (notifyIfWorkspaceChanged(error)) return;
      reportApplicationError(error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const stopped = status?.state === "failed" || status?.state === "cancelled";
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <p className="text-sm" role={failed || status?.state === "failed" ? "alert" : "status"}>
        {failed
          ? t("RecordModel.progressUnavailable")
          : stopped
            ? t(status.state === "failed" ? "RecordModel.operationFailed" : "RecordModel.operationCancelled")
            : t("RecordModel.operationPending")}
      </p>

      {status && status.total > 0 && !stopped && (
        <p className="text-xs text-muted-foreground">
          {t("RecordModel.operationProgress", { processed: status.processed, total: status.total })}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {failed && (
          <Button size="sm" type="button" variant="secondary" onClick={() => setRetry((value) => value + 1)}>
            {t("RecordModel.retry")}
          </Button>
        )}

        {stopped ? (
          <Button size="sm" type="button" variant="secondary" onClick={onStopped}>
            {t("RecordModel.returnToDraft")}
          </Button>
        ) : (
          <>
            <Button
              disabled={busy}
              size="sm"
              type="button"
              variant="secondary"
              onClick={() => {
                runUserAction(() => perform("resume"));
              }}
            >
              {t("RecordModel.resume")}
            </Button>

            <Button
              disabled={busy}
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                runUserAction(() => perform("cancel"));
              }}
            >
              {t("RecordModel.cancelOperation")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
