import type { TableColumn } from "@/core/base/base-data-view.store";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { RootStore } from "@/core/stores/root.store";
import type { ConfirmationSentence } from "@/components/modal/confirmation-sentence";
import type { MovedToTrash } from "@/features/trash/moved-to-trash";
import type {
  DroppedViewReferences,
  RestoreTrashData,
  TrashDeletionPreview,
  TrashDeletionResult,
  TrashItemDto,
  TrashKind,
  TrashRestoreBlocker,
} from "@/features/trash/trash.schema";

import { action, makeObservable, observable } from "mobx";
import { toast } from "sonner";

import { BaseDataViewStore } from "@/core/base/base-data-view.store";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { hasWorkspaceChanged, notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { getRecordOperationAction } from "@/app/[locale]/(protected)/w/[workspace]/records/actions";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

import {
  deleteTrashPermanentlyAction,
  emptyTrashAction,
  getTrashAction,
  previewTrashDeletionAction,
  restoreTrashAction,
} from "../actions";

import { trashKindLabelKey } from "./trash-page-model";
import { actionData } from "@/core/utils/action-data";

const RESTORE_BLOCKED_KEYS: Record<TrashRestoreBlocker["reason"], string> = {
  listDeleted: "Trash.restoreBlocked.listDeleted",
  parentDeleted: "Trash.restoreBlocked.parentDeleted",
  notFound: "Trash.restoreBlocked.notFound",
  requiresRestore: "Trash.restoreBlocked.requiresRestore",
  nameTaken: "Trash.restoreBlocked.nameTaken",
  routineLimitReached: "Trash.restoreBlocked.routineLimitReached",
  incompatible: "Trash.restoreBlocked.incompatible",
  operationPending: "Trash.restoreBlocked.operationPending",
};

const countBy = <T>(values: T[]) =>
  values.reduce((counts, value) => counts.set(value, (counts.get(value) ?? 0) + 1), new Map<T, number>());

const UNDO_TOAST_DURATION_MS = 8000;
const OPERATION_POLL_MS = 2000;
const FINISHED_OPERATION_STATES = new Set(["completed", "failed", "cancelled"]);

const CONFIGURATION_TRASH_KINDS: readonly TrashKind[] = ["list", "field", "relationship"];

export class TrashStore extends BaseDataViewStore<TrashItemDto> {
  isMutating = false;
  restoringItemIds = observable.set<string>();
  private restoreQueue: Promise<unknown> = Promise.resolve();

  constructor(rootStore: RootStore) {
    super(rootStore);
    makeObservable<TrashStore, "setMutating" | "setRestoring">(this, {
      isMutating: observable,
      setMutating: action,
      setRestoring: action,
    });
    this.viewSyncToUrl = false;
  }

  get columnsDefinition(): TableColumn[] {
    return [
      { uid: "name", sortable: false },
      { uid: "kind", sortable: false, label: this.t("Trash.columns.kind") },
      {
        uid: "deletedBy",
        sortable: false,
        label: this.t("Trash.columns.deletedBy"),
      },
      {
        uid: "deletedAt",
        sortable: true,
        label: this.t("Trash.columns.deletedAt"),
      },
      {
        uid: "expiresAt",
        sortable: false,
        label: this.t("Trash.columns.expiresAt"),
      },
    ];
  }

  override get supportsSelection() {
    return true;
  }

  override get canArrangeColumns() {
    return false;
  }

  override itemName(item: TrashItemDto) {
    return item.label.trim() || null;
  }

  get isAdmin() {
    return Boolean(this.rootStore.userStore.user?.role?.isSystemRole);
  }

  get canEmpty() {
    return this.isAdmin && (this.pagination?.total ?? this.items.length) > 0;
  }

  protected async refreshAction(params?: GetQueryParams) {
    return actionData(getTrashAction(params));
  }

  private setMutating(value: boolean) {
    this.isMutating = value;
  }

  private async whileMutating<T>(work: () => Promise<T>): Promise<T> {
    this.setMutating(true);
    try {
      return await work();
    } finally {
      this.setMutating(false);
    }
  }

  private setRestoring(itemIds: string[], restoring: boolean) {
    for (const itemId of itemIds) {
      if (restoring) this.restoringItemIds.add(itemId);
      else this.restoringItemIds.delete(itemId);
    }
  }

  isRestoring = (itemId: string) => this.restoringItemIds.has(itemId);

  private afterRestore = async () => {
    this.clearSelection();
    await Promise.all([
      this.isReady ? this.refreshQuery() : undefined,
      this.rootStore.recordWorkspaceStore.invalidate(),
      this.rootStore.recordWorkspaceStore.refreshNavigation(),
    ]);
  };

  private async finishedOperation(operationId: string) {
    for (;;) {
      const result = await getRecordOperationAction(operationId);
      if (notifyIfWorkspaceChanged(result) || !result.ok) return null;
      if (FINISHED_OPERATION_STATES.has(result.data.state)) return result.data;
      if (hasWorkspaceChanged()) return null;
      await new Promise((resolve) => setTimeout(resolve, OPERATION_POLL_MS));
    }
  }

  private offerUndo(
    trashBatchId: string,
    message = this.t("Trash.movedToTrash"),
    onRestored?: () => unknown,
    toastId?: string | number,
  ) {
    toast.success(message, {
      id: toastId,
      duration: UNDO_TOAST_DURATION_MS,
      action: {
        label: this.t("Trash.undo"),
        onClick: () => runUserAction(() => this.restore({ batchId: trashBatchId }, onRestored)),
      },
    });
  }

  announceMovedToTrash = (receipt: MovedToTrash, onRestored?: () => unknown) => {
    if ("trashBatchId" in receipt) {
      this.offerUndo(receipt.trashBatchId, receipt.message, onRestored);
      return;
    }
    const toastId = toast.loading(this.t("Trash.moving", { count: receipt.count }));
    this.finishedOperation(receipt.trashOperationId)
      .then(async (status) => {
        const completed = status?.state === "completed" ? status.result : null;
        if (completed?.status === "completed" && completed.trashBatchId) {
          this.offerUndo(completed.trashBatchId, receipt.message, onRestored, toastId);
          await this.rootStore.recordWorkspaceStore.invalidate();
        } else if (hasWorkspaceChanged()) toast.dismiss(toastId);
        else toast.error(this.t("RecordModel.operationFailed"), { id: toastId });
      })
      .catch(reportApplicationError);
  };

  restore = (data: RestoreTrashData, onRestored?: () => unknown): Promise<"restored" | "pending" | false> => {
    const run = this.restoreQueue.then(() => this.runRestore(data, onRestored));
    this.restoreQueue = run.catch(() => undefined);
    return run;
  };

  private runRestore = async (
    data: RestoreTrashData,
    onRestored?: () => unknown,
  ): Promise<"restored" | "pending" | false> => {
    this.setMutating(true);
    try {
      const result = await restoreTrashAction(data).catch((error: unknown) => {
        reportApplicationError(error);
        return null;
      });
      if (!result?.ok) {
        if (!result || !toastZodErrorTree(result.error)) this.toastError("Trash.restoreFailed");
        return false;
      }
      const outcome = result.data;
      if (outcome.status === "pending") {
        const blocked = outcome.blocked ?? [];
        this.toastBlocked(blocked);
        this.awaitBackgroundRestore(
          outcome.operationId,
          ("itemIds" in data ? data.itemIds : []).filter((itemId) => !blocked.some((entry) => entry.itemId === itemId)),
          onRestored,
          outcome.droppedViewReferences ?? [],
        );
        return "pending";
      }
      const restoredCount = outcome.restoredItemIds.length;
      const viewReferences = outcome.droppedViewReferences ?? [];
      if (restoredCount > 0 && outcome.droppedLinks > 0) {
        this.toastSuccess("Trash.restoredWithDroppedLinks", {
          values: { count: outcome.droppedLinks },
        });
      } else if (restoredCount > 0) {
        this.toastSuccess("Trash.restored", {
          values: { count: restoredCount },
        });
      }
      if (viewReferences.length) this.showDroppedViewReferences(viewReferences);
      this.toastBlocked(outcome.blocked);
      if (restoredCount === 0 && outcome.blocked.length === 0) this.toastError("Trash.restoreFailed");
      if (restoredCount === 0) return false;
      await this.afterRestore();
      await onRestored?.();
      return "restored";
    } finally {
      this.setMutating(false);
    }
  };

  private toastBlocked(blocked: TrashRestoreBlocker[]) {
    for (const [reason, count] of countBy(blocked.map((blocker) => blocker.reason)))
      this.toastError(RESTORE_BLOCKED_KEYS[reason], { values: { count } });
  }

  private showDroppedViewReferences(viewReferences: DroppedViewReferences[]) {
    this.toastSuccess("Trash.restoredWithDroppedViewReferences", {
      values: {
        filters: viewReferences.reduce((count, entry) => count + entry.filters, 0),
        columns: viewReferences.reduce((count, entry) => count + entry.columns, 0),
        sorts: viewReferences.filter((entry) => entry.sort).length,
        groupings: viewReferences.filter((entry) => entry.grouping).length,
      },
    });
  }

  private awaitBackgroundRestore(
    operationId: string,
    itemIds: string[],
    onRestored?: () => unknown,
    viewReferences: DroppedViewReferences[] = [],
  ) {
    this.setRestoring(itemIds, true);
    const toastId = toast.loading(this.t("Trash.restoring"));
    this.finishedOperation(operationId)
      .then(async (status) => {
        this.setRestoring(itemIds, false);
        if (status?.state !== "completed") {
          if (hasWorkspaceChanged()) toast.dismiss(toastId);
          else toast.error(this.t("RecordModel.operationFailed"), { id: toastId });
          return;
        }
        toast.success(this.t("Trash.restoredInBackground"), { id: toastId });
        if (viewReferences.length) this.showDroppedViewReferences(viewReferences);
        await this.afterRestore();
        await onRestored?.();
      })
      .catch(reportApplicationError);
  }

  restoreItems = async (itemIds: string[], onRestored?: () => unknown) =>
    (await this.restore({ itemIds }, onRestored)) !== false;

  private previewSentences(preview: TrashDeletionPreview): Array<string | ConfirmationSentence> {
    return [
      ...preview.removedRecords.map((list) =>
        this.t("Trash.permanentRecords", {
          list: list.label,
          count: list.count,
        }),
      ),
      ...(preview.items.some((item) => trashKindLabelKey(item) === "dashboardView")
        ? [this.t("Trash.permanentViewWidgets")]
        : []),
      ...(preview.removedLinks === null
        ? [this.t("RecordModel.deletionRestrictedLinks")]
        : preview.removedLinks > 0
          ? [
              this.t("RecordModel.deletionLinks", {
                count: preview.removedLinks,
              }),
            ]
          : []),
      this.t("Trash.permanentIrreversible"),
    ];
  }

  private confirmPermanent(
    preview: TrashDeletionPreview,
    title: string,
    onConfirm: () => Promise<boolean>,
    confirmationText?: string,
  ) {
    const store = this.rootStore.deleteConfirmationModalStore;
    store.onInitOrRefresh({
      title,
      message: this.t("Trash.permanentMessage", {
        count: preview.items.length,
      }),
      details: this.previewSentences(preview),
      confirmLabel: this.t("Trash.deletePermanently"),
      confirmVariant: "destructive",
      successKey: "Trash.deletedPermanently",
      confirmationText,
      onConfirm,
    });
    store.open();
  }

  private reportDeletion(result: TrashDeletionResult) {
    let successKey = "Trash.deletedPermanently";
    if (result.pendingItemIds.length) successKey = "Trash.deletionPending";
    if (result.failedItemIds.length) successKey = "Trash.deletionPartlyFailed";
    this.rootStore.deleteConfirmationModalStore.setSuccessKey(successKey);
  }

  private afterPermanentDelete = async () => {
    this.clearSelection();
    await Promise.all([
      this.isReady ? this.refreshQuery() : undefined,
      this.rootStore.recordWorkspaceStore.refreshNavigation(),
    ]);
  };

  requestPermanentDelete = async (itemIds: string[], name?: string, onDeleted?: () => unknown) => {
    if (itemIds.length === 0 || this.isMutating) return;
    const result = await this.whileMutating(() => previewTrashDeletionAction({ itemIds }));
    if (!result.ok) {
      toastZodErrorTree(result.error);
      return;
    }
    const preview = result.data;
    const title =
      name !== undefined
        ? this.t("Trash.deletePermanentlyTitle", { name })
        : this.t("Trash.deletePermanentlyManyTitle", { count: itemIds.length });
    const configuration =
      preview.items.length === 1 && CONFIGURATION_TRASH_KINDS.includes(preview.items[0].kind) ? name : undefined;
    this.confirmPermanent(
      preview,
      title,
      async () => {
        const deleted = await deleteTrashPermanentlyAction({
          itemIds: preview.items.map((item) => item.itemId),
          expectedImpactHash: preview.impactHash,
        });
        if (!deleted.ok) {
          toastZodErrorTree(deleted.error);
          return false;
        }
        this.reportDeletion(deleted.data);
        await this.afterPermanentDelete();
        await onDeleted?.();
        return true;
      },
      configuration,
    );
  };

  requestEmpty = async () => {
    if (!this.canEmpty || this.isMutating) return;
    const result = await this.whileMutating(() => previewTrashDeletionAction({ all: true }));
    if (!result.ok) {
      toastZodErrorTree(result.error);
      return;
    }
    const preview = result.data;
    this.confirmPermanent(
      preview,
      this.t("Trash.emptyTitle"),
      async () => {
        const emptied = await emptyTrashAction({
          expectedImpactHash: preview.impactHash,
        });
        if (!emptied.ok) {
          toastZodErrorTree(emptied.error);
          return false;
        }
        this.reportDeletion(emptied.data);
        await this.afterPermanentDelete();
        return true;
      },
      this.t("Trash.emptyConfirmation"),
    );
  };

  get selectedItemIds() {
    return [...this.selectedIds];
  }
}
