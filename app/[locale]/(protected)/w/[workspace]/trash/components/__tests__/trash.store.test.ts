import type { RootStore } from "@/core/stores/root.store";

import { beforeEach, describe, expect, it, vi } from "vitest";

const trashActions = vi.hoisted(() => ({
  deleteTrashPermanentlyAction: vi.fn(),
  emptyTrashAction: vi.fn(),
  getTrashAction: vi.fn(),
  previewTrashDeletionAction: vi.fn(),
  restoreTrashAction: vi.fn(),
}));

vi.mock("../../actions", () => trashActions);

const recordActions = vi.hoisted(() => ({ getRecordOperationAction: vi.fn() }));

vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => recordActions);

const sonner = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => "toast-1"), dismiss: vi.fn() },
}));

vi.mock("sonner", () => sonner);

const notice = vi.hoisted(() => ({ changed: false, notify: vi.fn() }));

vi.mock("@/core/errors/workspace-changed-notice", async () => {
  const { isWorkspaceChangedError, isWorkspaceChangedFailure } = await import("@/core/errors/workspace-changed");
  const notifyWorkspaceChanged = () => {
    notice.changed = true;
    notice.notify();
  };
  return {
    hasWorkspaceChanged: () => notice.changed,
    notifyWorkspaceChanged,
    notifyIfWorkspaceChanged: (value: unknown) => {
      const changed = isWorkspaceChangedFailure(value) || isWorkspaceChangedError(value);
      if (changed) notifyWorkspaceChanged();
      return changed;
    },
    registerWorkspaceChangedHandler: () => () => undefined,
  };
});

import { TrashStore } from "../trash.store";

const BATCH_ID = "40000000-0000-4000-8000-000000000001";
const ITEM_ID = "40000000-0000-4000-8000-000000000002";
const SECOND_ITEM_ID = "40000000-0000-4000-8000-000000000003";
const TYPE_ID = "40000000-0000-4000-8000-000000000004";
const WORKSPACE_CHANGED = {
  ok: false,
  code: "workspaceChanged",
  error: { errors: [], digest: "CUSTOMERMATES_WORKSPACE_CHANGED" },
};

function makeStore({ isSystemRole = true } = {}) {
  const invalidate = vi.fn(() => Promise.resolve());
  const refreshNavigation = vi.fn(() => Promise.resolve());
  const form = {} as { successKey?: string };
  const deleteConfirmation = {
    onInitOrRefresh: vi.fn(),
    open: vi.fn(),
    form,
    setSuccessKey: (successKey: string) => {
      form.successKey = successKey;
    },
  };
  const store = new TrashStore({
    localeStore: {
      getTranslation: (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${JSON.stringify(values)}` : key,
    },
    userStore: { user: { role: { isSystemRole } } },
    recordWorkspaceStore: { invalidate, refreshNavigation },
    deleteConfirmationModalStore: deleteConfirmation,
  } as unknown as RootStore);
  return { store, invalidate, deleteConfirmation };
}

beforeEach(() => {
  vi.clearAllMocks();
  notice.changed = false;
});

describe("TrashStore", () => {
  it("offers Empty trash only to admins and only while something is in Trash", () => {
    const admin = makeStore().store;
    expect(admin.canEmpty).toBe(false);
    admin.pagination = { page: 1, pageSize: 25, total: 2, totalPages: 1 };
    expect(admin.canEmpty).toBe(true);
    const member = makeStore({ isSystemRole: false }).store;
    member.pagination = { page: 1, pageSize: 25, total: 2, totalPages: 1 };
    expect(member.canEmpty).toBe(false);
  });

  it("offers no moving and hiding of columns, because Trash has no place to bring one back", () => {
    expect(makeStore().store.canArrangeColumns).toBe(false);
  });

  it("restores the batch behind Undo and tells the deleting surface", async () => {
    const { store, invalidate } = makeStore();
    trashActions.restoreTrashAction.mockResolvedValue({
      ok: true,
      data: { status: "completed", restoredItemIds: [ITEM_ID], blocked: [], restoredRecords: 1, droppedLinks: 0 },
    });
    const onRestored = vi.fn();
    store.announceMovedToTrash({ trashBatchId: BATCH_ID }, onRestored);
    const [message, options] = sonner.toast.success.mock.calls[0] as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(message).toBe("Trash.movedToTrash");
    expect(options.action.label).toBe("Trash.undo");

    options.action.onClick();

    await vi.waitFor(() => expect(onRestored).toHaveBeenCalledOnce());
    expect(trashActions.restoreTrashAction).toHaveBeenCalledExactlyOnceWith({ batchId: BATCH_ID });
    expect(invalidate).toHaveBeenCalledOnce();
    expect(sonner.toast.success).toHaveBeenLastCalledWith('Trash.restored:{"count":1}', expect.anything());
  });

  it("says what the deleting surface moved when it names it", () => {
    const { store } = makeStore();

    store.announceMovedToTrash({ trashBatchId: BATCH_ID, message: "2 examples removed" });

    expect(sonner.toast.success).toHaveBeenCalledExactlyOnceWith(
      "2 examples removed",
      expect.objectContaining({ action: expect.objectContaining({ label: "Trash.undo" }) }),
    );
  });

  it("says why nothing came back and reports dropped links", async () => {
    const { store } = makeStore();
    trashActions.restoreTrashAction.mockResolvedValueOnce({
      ok: true,
      data: {
        status: "completed",
        restoredItemIds: [],
        blocked: [{ itemId: ITEM_ID, reason: "listDeleted", typeId: null }],
        restoredRecords: 0,
        droppedLinks: 0,
      },
    });
    expect(await store.restoreItems([ITEM_ID])).toBe(false);
    expect(sonner.toast.error).toHaveBeenCalledWith('Trash.restoreBlocked.listDeleted:{"count":1}', expect.anything());

    trashActions.restoreTrashAction.mockResolvedValueOnce({
      ok: true,
      data: { status: "completed", restoredItemIds: [ITEM_ID], blocked: [], restoredRecords: 1, droppedLinks: 2 },
    });
    expect(await store.restoreItems([ITEM_ID])).toBe(true);
    expect(sonner.toast.success).toHaveBeenLastCalledWith(
      'Trash.restoredWithDroppedLinks:{"count":2}',
      expect.anything(),
    );
  });

  it("reports filters, columns, sort and grouping removed from a restored view", async () => {
    const { store } = makeStore();
    trashActions.restoreTrashAction.mockResolvedValueOnce({
      ok: true,
      data: {
        status: "completed",
        restoredItemIds: [ITEM_ID],
        blocked: [],
        restoredRecords: 0,
        droppedLinks: 0,
        droppedViewReferences: [{ viewId: ITEM_ID, filters: 2, columns: 1, sort: true, grouping: false }],
      },
    });
    expect(await store.restoreItems([ITEM_ID])).toBe(true);
    expect(sonner.toast.success).toHaveBeenLastCalledWith(
      'Trash.restoredWithDroppedViewReferences:{"filters":2,"columns":1,"sorts":1,"groupings":0}',
      expect.anything(),
    );
  });

  it("shows an error toast when a restore fails without a message or the request throws", async () => {
    const { store } = makeStore();
    trashActions.restoreTrashAction.mockResolvedValueOnce({ ok: false, error: {} });
    expect(await store.restoreItems([ITEM_ID])).toBe(false);
    expect(sonner.toast.error).toHaveBeenLastCalledWith("Trash.restoreFailed", expect.anything());

    sonner.toast.error.mockClear();
    trashActions.restoreTrashAction.mockRejectedValueOnce(new Error("Transaction already closed"));
    expect(await store.restoreItems([ITEM_ID])).toBe(false);
    expect(sonner.toast.error).toHaveBeenLastCalledWith("Trash.restoreFailed", expect.anything());
    expect(store.isMutating).toBe(false);
  });

  it("confirms a permanent delete with the exact impact and sends its hash", async () => {
    const { store, deleteConfirmation } = makeStore();
    trashActions.previewTrashDeletionAction.mockResolvedValue({
      ok: true,
      data: {
        items: [{ itemId: ITEM_ID, kind: "record", label: "Acme", surfaceKey: null }],
        removedRecords: [{ typeId: BATCH_ID, label: "Services", count: 1 }],
        removedLinks: 3,
        impactHash: "a".repeat(64),
      },
    });
    trashActions.deleteTrashPermanentlyAction.mockResolvedValue({
      ok: true,
      data: { deletedItemIds: [ITEM_ID], pendingItemIds: [], failedItemIds: [] },
    });
    trashActions.getTrashAction.mockResolvedValue({ ok: true, data: { items: [] } });

    await store.requestPermanentDelete([ITEM_ID], "Acme");

    const confirmation = deleteConfirmation.onInitOrRefresh.mock.calls[0][0];
    expect(confirmation.title).toBe('Trash.deletePermanentlyTitle:{"name":"Acme"}');
    expect(confirmation.details).toEqual([
      'Trash.permanentRecords:{"list":"Services","count":1}',
      'RecordModel.deletionLinks:{"count":3}',
      "Trash.permanentIrreversible",
    ]);
    expect(confirmation.confirmationText).toBeUndefined();
    expect(await confirmation.onConfirm()).toBe(true);
    expect(trashActions.deleteTrashPermanentlyAction).toHaveBeenCalledExactlyOnceWith({
      itemIds: [ITEM_ID],
      expectedImpactHash: "a".repeat(64),
    });
    expect(deleteConfirmation.form.successKey).toBe("Trash.deletedPermanently");
  });

  it("warns that permanently deleting a dashboard view also deletes its widgets", async () => {
    const { store, deleteConfirmation } = makeStore();
    trashActions.previewTrashDeletionAction.mockResolvedValue({
      ok: true,
      data: {
        items: [{ itemId: ITEM_ID, kind: "view", label: "Board", surfaceKey: "dashboard" }],
        removedRecords: [],
        removedLinks: 0,
        impactHash: "c".repeat(64),
      },
    });

    await store.requestPermanentDelete([ITEM_ID], "Board");

    expect(deleteConfirmation.onInitOrRefresh.mock.calls[0][0].details).toEqual([
      "Trash.permanentViewWidgets",
      "Trash.permanentIrreversible",
    ]);
  });

  it("does not mention widgets for a saved view of a list", async () => {
    const { store, deleteConfirmation } = makeStore();
    trashActions.previewTrashDeletionAction.mockResolvedValue({
      ok: true,
      data: {
        items: [{ itemId: ITEM_ID, kind: "view", label: "My contacts", surfaceKey: `records:${TYPE_ID}` }],
        removedRecords: [],
        removedLinks: 0,
        impactHash: "c".repeat(64),
      },
    });

    await store.requestPermanentDelete([ITEM_ID], "My contacts");

    expect(deleteConfirmation.onInitOrRefresh.mock.calls[0][0].details).toEqual(["Trash.permanentIrreversible"]);
  });

  it("mentions widgets once when a dashboard view is among several selected views", async () => {
    const { store, deleteConfirmation } = makeStore();
    trashActions.previewTrashDeletionAction.mockResolvedValue({
      ok: true,
      data: {
        items: [
          { itemId: ITEM_ID, kind: "view", label: "My contacts", surfaceKey: `records:${TYPE_ID}` },
          { itemId: SECOND_ITEM_ID, kind: "view", label: "Board", surfaceKey: "dashboard" },
        ],
        removedRecords: [],
        removedLinks: 0,
        impactHash: "c".repeat(64),
      },
    });

    await store.requestPermanentDelete([ITEM_ID, SECOND_ITEM_ID]);

    expect(deleteConfirmation.onInitOrRefresh.mock.calls[0][0].details).toEqual([
      "Trash.permanentViewWidgets",
      "Trash.permanentIrreversible",
    ]);
  });

  it("does not report a permanent delete that continues in the background as done", async () => {
    const { store, deleteConfirmation } = makeStore();
    trashActions.previewTrashDeletionAction.mockResolvedValue({
      ok: true,
      data: {
        items: [{ itemId: ITEM_ID, kind: "list", label: "Projects", surfaceKey: null }],
        removedRecords: [],
        removedLinks: 0,
        impactHash: "b".repeat(64),
      },
    });
    trashActions.deleteTrashPermanentlyAction.mockResolvedValue({
      ok: true,
      data: { deletedItemIds: [], pendingItemIds: [ITEM_ID], failedItemIds: [] },
    });
    trashActions.getTrashAction.mockResolvedValue({ ok: true, data: { items: [] } });

    await store.requestPermanentDelete([ITEM_ID], "Projects");

    expect(await deleteConfirmation.onInitOrRefresh.mock.calls[0][0].onConfirm()).toBe(true);
    expect(deleteConfirmation.form.successKey).toBe("Trash.deletionPending");
  });

  it("shows one toast for a background delete and turns it into Undo when the move completes", async () => {
    const { store, invalidate } = makeStore();
    recordActions.getRecordOperationAction.mockResolvedValue({
      ok: true,
      data: {
        id: BATCH_ID,
        state: "completed",
        processed: 2,
        total: 2,
        errorCode: null,
        result: { status: "completed", refs: [], schemaRevision: 1, trashBatchId: BATCH_ID },
      },
    });

    store.announceMovedToTrash({ trashOperationId: BATCH_ID, count: 2 });

    expect(sonner.toast.loading).toHaveBeenCalledExactlyOnceWith('Trash.moving:{"count":2}');
    await vi.waitFor(() => expect(sonner.toast.success).toHaveBeenCalledOnce());
    const [message, options] = sonner.toast.success.mock.calls[0] as [
      string,
      { id: string; action: { label: string } },
    ];
    expect(message).toBe("Trash.movedToTrash");
    expect(options.id).toBe("toast-1");
    expect(options.action.label).toBe("Trash.undo");
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it("keeps items restoring until a background restore completes", async () => {
    vi.useFakeTimers();
    try {
      const { store, invalidate } = makeStore();
      trashActions.restoreTrashAction.mockResolvedValue({
        ok: true,
        data: { status: "pending", operationId: BATCH_ID },
      });
      recordActions.getRecordOperationAction
        .mockResolvedValueOnce({ ok: true, data: { state: "staging", result: null } })
        .mockResolvedValueOnce({
          ok: true,
          data: { state: "completed", result: { status: "completed", refs: [], schemaRevision: 1 } },
        });
      const onRestored = vi.fn();

      expect(await store.restore({ itemIds: [ITEM_ID] }, onRestored)).toBe("pending");
      expect(store.isRestoring(ITEM_ID)).toBe(true);
      expect(sonner.toast.success).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(2500);

      await vi.waitFor(() => expect(onRestored).toHaveBeenCalledOnce());
      expect(store.isRestoring(ITEM_ID)).toBe(false);
      expect(invalidate).toHaveBeenCalledOnce();
      expect(sonner.toast.success).toHaveBeenCalledWith("Trash.restoredInBackground", { id: "toast-1" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("says which items a background restore leaves in Trash and shows only the others restoring", async () => {
    const { store } = makeStore();
    trashActions.restoreTrashAction.mockResolvedValue({
      ok: true,
      data: {
        status: "pending",
        operationId: BATCH_ID,
        blocked: [{ itemId: SECOND_ITEM_ID, reason: "operationPending", typeId: TYPE_ID }],
      },
    });
    recordActions.getRecordOperationAction.mockReturnValueOnce(new Promise(() => undefined));

    expect(await store.restore({ itemIds: [ITEM_ID, SECOND_ITEM_ID] })).toBe("pending");
    expect(store.isRestoring(ITEM_ID)).toBe(true);
    expect(store.isRestoring(SECOND_ITEM_ID)).toBe(false);
    expect(sonner.toast.error).toHaveBeenCalledWith(
      'Trash.restoreBlocked.operationPending:{"count":1}',
      expect.anything(),
    );
  });

  it("reports saved view references after a background field restore completes", async () => {
    vi.useFakeTimers();
    try {
      const { store } = makeStore();
      trashActions.restoreTrashAction.mockResolvedValue({
        ok: true,
        data: {
          status: "pending",
          operationId: BATCH_ID,
          droppedViewReferences: [{ viewId: ITEM_ID, filters: 1, columns: 0, sort: false, grouping: false }],
        },
      });
      recordActions.getRecordOperationAction.mockResolvedValue({
        ok: true,
        data: { state: "completed", result: { status: "completed", refs: [], schemaRevision: 1 } },
      });

      expect(await store.restore({ itemIds: [ITEM_ID] })).toBe("pending");
      await vi.advanceTimersByTimeAsync(2500);
      await vi.waitFor(() =>
        expect(sonner.toast.success).toHaveBeenCalledWith(
          'Trash.restoredWithDroppedViewReferences:{"filters":1,"columns":0,"sorts":0,"groupings":0}',
          expect.anything(),
        ),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the moving toast without an error toast when the workspace changed during a background delete", async () => {
    const { store } = makeStore();
    recordActions.getRecordOperationAction.mockResolvedValue(WORKSPACE_CHANGED);

    store.announceMovedToTrash({ trashOperationId: BATCH_ID, count: 2 });

    await vi.waitFor(() => expect(sonner.toast.dismiss).toHaveBeenCalledExactlyOnceWith("toast-1"));
    expect(notice.notify).toHaveBeenCalledOnce();
    expect(recordActions.getRecordOperationAction).toHaveBeenCalledOnce();
    expect(sonner.toast.error).not.toHaveBeenCalled();
    expect(sonner.toast.success).not.toHaveBeenCalled();
  });

  it("stops polling a background restore without an error toast when the workspace changed", async () => {
    vi.useFakeTimers();
    try {
      const { store, invalidate } = makeStore();
      trashActions.restoreTrashAction.mockResolvedValue({
        ok: true,
        data: { status: "pending", operationId: BATCH_ID },
      });
      recordActions.getRecordOperationAction
        .mockResolvedValueOnce({ ok: true, data: { state: "staging", result: null } })
        .mockResolvedValue(WORKSPACE_CHANGED);

      expect(await store.restore({ itemIds: [ITEM_ID] })).toBe("pending");
      await vi.advanceTimersByTimeAsync(2500);
      await vi.waitFor(() => expect(sonner.toast.dismiss).toHaveBeenCalledExactlyOnceWith("toast-1"));
      await vi.advanceTimersByTimeAsync(10_000);

      expect(recordActions.getRecordOperationAction).toHaveBeenCalledTimes(2);
      expect(notice.notify).toHaveBeenCalledOnce();
      expect(store.isRestoring(ITEM_ID)).toBe(false);
      expect(invalidate).not.toHaveBeenCalled();
      expect(sonner.toast.error).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops polling an operation once another request found the workspace changed", async () => {
    vi.useFakeTimers();
    try {
      const { store } = makeStore();
      trashActions.restoreTrashAction.mockResolvedValue({
        ok: true,
        data: { status: "pending", operationId: BATCH_ID },
      });
      recordActions.getRecordOperationAction.mockImplementation(() => {
        notice.changed = true;
        return Promise.resolve({ ok: true, data: { state: "staging", result: null } });
      });

      expect(await store.restore({ itemIds: [ITEM_ID] })).toBe("pending");
      await vi.advanceTimersByTimeAsync(10_000);

      expect(recordActions.getRecordOperationAction).toHaveBeenCalledOnce();
      expect(sonner.toast.dismiss).toHaveBeenCalledExactlyOnceWith("toast-1");
      expect(sonner.toast.error).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("queues a second restore behind a running one instead of dropping it", async () => {
    const { store } = makeStore();
    let finishFirst = (_value: unknown) => {};
    trashActions.restoreTrashAction
      .mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValueOnce({
        ok: true,
        data: { status: "completed", restoredItemIds: [ITEM_ID], blocked: [], restoredRecords: 1, droppedLinks: 0 },
      });

    const first = store.restore({ batchId: BATCH_ID });
    const second = store.restore({ itemIds: [ITEM_ID] });
    finishFirst({
      ok: true,
      data: { status: "completed", restoredItemIds: [ITEM_ID], blocked: [], restoredRecords: 1, droppedLinks: 0 },
    });

    expect(await first).toBe("restored");
    expect(await second).toBe("restored");
    expect(trashActions.restoreTrashAction).toHaveBeenCalledTimes(2);
  });
});
