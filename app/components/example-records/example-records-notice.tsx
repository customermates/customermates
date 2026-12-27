"use client";

import type { ExampleRecordsNotice as Notice } from "@/ee/workspace-setup/example-record.schema";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { Alert } from "@/components/shared/alert";
import { Button } from "@/components/ui/button";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { actionData } from "@/core/utils/action-data";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { movedToTrashOr, movingToTrash } from "@/features/trash/moved-to-trash";
import { useApplyOnChange } from "@/hooks/use-apply-on-change";

import { getExampleRecordsNoticeAction, removeExampleRecordsAction } from "./actions";

type Props = {
  initial: Notice | null;
  className?: string;
  onChanged?: () => unknown;
};

function focusFirstControl(page: Element | null | undefined) {
  return Array.from(page?.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]") ?? []).some((control) => {
    control.focus({ preventScroll: true });
    return document.activeElement === control;
  });
}

export function ExampleRecordsNotice({ initial, className, onChanged }: Props) {
  const t = useTranslations();
  const { recordWorkspaceStore, deleteConfirmationModalStore } = useRootStore();
  const { showConfirmation } = useDeleteConfirmation();
  const [removable, setRemovable] = useState(initial?.removable ?? 0);
  const shown = useRef(removable);
  const reading = useRef(0);
  const notice = useRef<HTMLDivElement>(null);
  const hasExamples = initial !== null;

  const show = useCallback((count: number) => {
    shown.current = count;
    setRemovable(count);
  }, []);
  useApplyOnChange(
    initial,
    useCallback((next) => show(next?.removable ?? 0), [show]),
  );

  const refresh = useCallback(async () => {
    const read = ++reading.current;
    const next = await actionData(getExampleRecordsNoticeAction());
    if (read !== reading.current) return;
    const count = next?.removable ?? 0;
    const changed = count !== shown.current;
    show(count);
    if (changed) await onChanged?.();
  }, [onChanged, show]);

  useEffect(() => {
    if (!hasExamples) return;
    if (recordWorkspaceStore.hasInvalidated) refresh().catch(reportApplicationError);
    return recordWorkspaceStore.subscribe(refresh);
  }, [hasExamples, recordWorkspaceStore, refresh]);

  if (!removable) return null;

  const confirm = () => {
    const page = notice.current?.closest("#scroll-container");
    showConfirmation({
      title: t("ExampleRecords.confirmTitle"),
      message: t("ExampleRecords.confirmMessage", { count: removable }),
      confirmLabel: t("ExampleRecords.remove"),
      focusAfterConfirm: () => focusFirstControl(page),
      onConfirm: async () => {
        const result = await removeExampleRecordsAction();
        if (!result.ok) {
          toastZodErrorTree(result.error);
          return false;
        }
        await recordWorkspaceStore.invalidate();
        const { removed, operationId } = result.data;
        if (removed === 0) {
          deleteConfirmationModalStore.close();
          return false;
        }
        const moved = operationId ? movingToTrash(operationId, removed) : movedToTrashOr(result.data);
        return typeof moved === "object"
          ? { ...moved, message: t("ExampleRecords.removed", { count: removed }) }
          : moved;
      },
    });
  };

  return (
    <Alert
      ref={notice}
      action={
        <Button size="sm" type="button" variant="secondary" onClick={confirm}>
          {t("ExampleRecords.remove")}
        </Button>
      }
      className={className}
      data-example-records=""
      role="status"
      title={t("ExampleRecords.notice", { count: removable })}
      variant="info"
    />
  );
}
