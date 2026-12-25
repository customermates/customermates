import { randomUUID } from "node:crypto";
import { isObservable, observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RootStore } from "@/core/stores/root.store";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";
import type { RecordRow } from "@/features/records/record-presentation";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";

const mocks = vi.hoisted(() => ({
  mutateRecordAction: vi.fn(),
  getRecordPresentationAction: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("../../../actions", () => mocks);
vi.mock("@/app/actions", () => ({}));

import { RecordsStore } from "../records.store";

const companyId = randomUUID();
const id = (key: string) => presetId(companyId, key);
const model = createCrmPreset(companyId);
const root = {
  recordWorkspaceStore: { invalidate: mocks.invalidate },
  localeStore: { getTranslation: (key: string) => key },
} as unknown as RootStore;
const presentation = {
  model,
  linkColors: {},
  linkIcons: {},
  linkLabels: {},
  typeId: id("deal"),
  canManageSchema: true,
  permittedActions: ["readAll", "update"],
  result: { items: [] },
  query: {
    typeId: id("deal"),
    filters: [],
    relationships: [],
    sort: [],
    page: 1,
    pageSize: 25,
  },
  systemColumnLabels: {
    "system:createdAt": "Created at",
    "system:updatedAt": "Updated at",
    "system:assignedTo": "Assigned to",
  },
} as RecordPresentationResult;
const item: RecordRow = {
  id: randomUUID(),
  ref: { typeId: id("deal"), recordId: randomUUID() },
  version: 3,
  schemaRevision: 1,
  createdAt: "2026-09-29T00:00:00Z",
  updatedAt: "2026-09-29T00:00:00Z",
  fields: [],
  assignedUserIds: [],
  assignedUsers: [],
  memberUsers: [],
  relationships: [],
};
const params = {
  item,
  optimisticItem: item,
  fromGroupKey: `value:${id("deal.stage.new")}`,
  toGroupKey: `value:${id("deal.stage.qualified")}`,
  value: `value:${id("deal.stage.qualified")}`,
};
function store() {
  const store = new RecordsStore(root, presentation);
  store.setItems(presentation.result);
  mocks.getRecordPresentationAction.mockResolvedValue({ ok: true, data: { ...presentation, result: { items: [] } } });
  mocks.invalidate.mockImplementation(() => store.refresh());
  store.groupingResult = {
    grouping: { field: id("deal.stage") },
    kind: "customSingleSelect",
    columnId: id("deal.stage"),
    supportsDragWriteBack: true,
    total: 1,
    groups: [],
  };
  return store;
}
beforeEach(() => vi.resetAllMocks());

describe("record name column", () => {
  it("puts the record name first in saved orders that omit it without marking the layout as changed", () => {
    const records = new RecordsStore(root, presentation);
    const name = id("deal.name");
    const saved = records.orderedColumns.map((column) => column.uid);
    const withoutName = saved.filter((uid) => uid !== name);
    runInAction(() => (records.columnOrder = saved));
    const differs = records.differsFromDefaultLayout;
    runInAction(() => (records.columnOrder = withoutName));
    expect(records.orderedColumns[0]?.uid).toBe(name);
    expect(records.differsFromDefaultLayout).toBe(differs);
    runInAction(() => (records.columnOrder = [...withoutName, name]));
    expect(records.orderedColumns.at(-1)?.uid).toBe(name);
  });
});

describe("inline record assignments", () => {
  it("uses the versioned record mutation and invalidates the workspace after assigning members", async () => {
    const state = store();
    const assignedUserIds = [randomUUID(), randomUUID()];
    mocks.mutateRecordAction.mockResolvedValue({
      ok: true,
      data: { status: "completed", refs: [item.ref], schemaRevision: 1 },
    });

    expect(await state.updateRecordAssignees({ ...item, version: 7 }, assignedUserIds)).toEqual({ saved: true });

    expect(mocks.mutateRecordAction).toHaveBeenCalledExactlyOnceWith({
      expectedRevision: model.revision,
      idempotencyKey: expect.any(String),
      mutation: {
        action: "update",
        ref: item.ref,
        expectedVersion: 7,
        fields: [],
        assignedUserIds,
      },
    });
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });

  it("refuses assignment changes without update permission", async () => {
    const state = store();
    state.presentation = { ...presentation, permittedActions: ["readAll"] };

    expect(await state.updateRecordAssignees(item, [])).toEqual({ saved: false });
    expect(mocks.mutateRecordAction).not.toHaveBeenCalled();
  });

  it("keeps a rejected assignment unsaved and returns the server validation message", async () => {
    const state = store();
    mocks.mutateRecordAction.mockResolvedValue({
      ok: false,
      failure: { kind: "validation", issues: [{ message: "Choose an active workspace member." }] },
    });

    expect(await state.updateRecordAssignees(item, [randomUUID()])).toEqual({
      saved: false,
      invalid: ["Choose an active workspace member."],
    });
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });
});

describe("several saves in the same row", () => {
  function savedRow(state: RecordsStore) {
    const grouping = state.groupingResult;
    const row = { version: item.version, sent: [] as unknown[], answers: [] as (() => void)[] };
    mocks.getRecordPresentationAction.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        data: { ...presentation, result: { items: [{ ...item, version: row.version }], grouping } },
      }),
    );
    mocks.mutateRecordAction.mockImplementation(({ mutation }: { mutation: { expectedVersion: number } }) => {
      row.sent.push(mutation);
      return new Promise((resolve) => {
        row.answers.push(() => {
          if (mutation.expectedVersion !== row.version) {
            resolve({ ok: false, error: { errors: ["This record changed."] }, failure: { kind: "conflict" } });
            return;
          }
          row.version += 1;
          resolve({ ok: true, data: { status: "completed", refs: [item.ref], schemaRevision: 1 } });
        });
      });
    });
    state.setItems({ items: [item], grouping });
    return row;
  }
  const answer = async (row: ReturnType<typeof savedRow>, position: number) => {
    await vi.waitFor(() => expect(row.answers).toHaveLength(position + 1));
    row.answers[position]();
  };
  const stage = (key: string) => ({ kind: "select" as const, value: id(`deal.stage.${key}`) });

  it("sends each choice after the one before, with the version that one left behind", async () => {
    const state = store();
    const row = savedRow(state);
    const members = [randomUUID()];
    const saves = [
      state.updateRecordField(item, id("deal.stage"), stage("qualified")),
      state.updateRecordAssignees(item, members),
      state.updateRecordField(item, id("deal.name"), { kind: "text", value: "Renewal" }),
    ];

    await answer(row, 0);
    await answer(row, 1);
    await answer(row, 2);

    expect(await Promise.all(saves)).toEqual([{ saved: true }, { saved: true }, { saved: true }]);
    expect(row.sent).toEqual([
      expect.objectContaining({
        expectedVersion: 3,
        fields: [{ fieldId: id("deal.stage"), value: stage("qualified") }],
      }),
      expect.objectContaining({ expectedVersion: 4, fields: [], assignedUserIds: members }),
      expect.objectContaining({
        expectedVersion: 5,
        fields: [{ fieldId: id("deal.name"), value: { kind: "text", value: "Renewal" } }],
      }),
    ]);
  });

  it("saves a choice made on a card that is still being moved", async () => {
    const state = store();
    const row = savedRow(state);
    const moving = state.moveItemBetweenGroups(params);
    const saving = state.updateRecordAssignees(item, []);

    await answer(row, 0);
    await moving;
    await answer(row, 1);

    expect(await saving).toEqual({ saved: true });
    expect(row.sent).toEqual([
      expect.objectContaining({ expectedVersion: 3 }),
      expect.objectContaining({ expectedVersion: 4, assignedUserIds: [] }),
    ]);
  });

  it("saves the next choice when the one before is refused or gets no answer", async () => {
    const state = store();
    savedRow(state);
    mocks.mutateRecordAction
      .mockResolvedValueOnce({ ok: false, failure: { kind: "validation", issues: [{ message: "Not allowed." }] } })
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce({ ok: true, data: { status: "completed", refs: [item.ref], schemaRevision: 1 } });
    const outcomes = await Promise.allSettled([
      state.updateRecordField(item, id("deal.stage"), stage("won")),
      state.updateRecordField(item, id("deal.stage"), stage("lost")),
      state.updateRecordField(item, id("deal.stage"), stage("qualified")),
    ]);

    expect(outcomes).toEqual([
      { status: "fulfilled", value: { saved: false, invalid: ["Not allowed."] } },
      { status: "rejected", reason: new Error("Connection lost") },
      { status: "fulfilled", value: { saved: true } },
    ]);
  });
});

describe("generic board persistence", () => {
  it("constructs the inherited MobX store and preserves a bound generic mutation handler", async () => {
    const state = store();
    mocks.mutateRecordAction.mockResolvedValue({
      ok: true,
      data: { status: "completed", refs: [item.ref], schemaRevision: 1 },
    });
    const move = Reflect.get(state, "moveItemBetweenGroups");
    await move({ ...params, item: observable(item) });
    expect(isObservable(mocks.mutateRecordAction.mock.calls[0][0].mutation.ref)).toBe(false);
    expect(mocks.mutateRecordAction).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedRevision: 1,
        mutation: {
          action: "update",
          ref: item.ref,
          expectedVersion: 3,
          fields: [
            {
              fieldId: id("deal.stage"),
              value: { kind: "select", value: id("deal.stage.qualified") },
            },
          ],
        },
      }),
    );
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });

  it("retries an uncertain board move with the same idempotency key", async () => {
    const state = store();
    mocks.mutateRecordAction.mockRejectedValue(new Error("Response lost after commit"));
    await expect(state.moveItemBetweenGroups(params)).rejects.toThrow("Response lost");
    await expect(state.moveItemBetweenGroups(params)).rejects.toThrow("Response lost");
    expect(mocks.mutateRecordAction.mock.calls[0][0]).toEqual(mocks.mutateRecordAction.mock.calls[1][0]);
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it("retains an asynchronous operation and prevents another move until it completes", async () => {
    const state = store();
    const operationId = randomUUID();
    mocks.mutateRecordAction.mockResolvedValue({
      ok: true,
      data: { status: "pending", operationId, schemaRevision: 1 },
    });
    await state.moveItemBetweenGroups(params);
    expect(state.pendingBoardOperation).toBe(operationId);
    await state.moveItemBetweenGroups(params);
    expect(mocks.mutateRecordAction).toHaveBeenCalledOnce();
    await state.boardOperationCompleted();
    expect(state.pendingBoardOperation).toBeNull();
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });
});

describe("generic selection persistence", () => {
  it("keeps the selected version through refresh and captures the new version after re-selection", () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    state.items = [{ ...item, version: 4 }];
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 3 }]);
    state.clearSelection();
    state.toggleItemSelection(item.id);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 4 }]);
    state.items = [];
    expect(state.selectedOffViewCount).toBe(1);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 4 }]);
    state.keepSelectionInView();
    state.items = [{ ...item, version: 5 }];
    state.toggleItemSelection(item.id);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 5 }]);
  });

  it("sends the refreshed version for a still-selected record after the list reloads", async () => {
    const state = store();
    state.setItems({ items: [item] });
    state.toggleItemSelection(item.id);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 3 }]);
    mocks.getRecordPresentationAction.mockResolvedValue({
      ok: true,
      data: {
        ...presentation,
        result: { items: [{ ...item, version: 4 }] },
      },
    });
    await state.refresh();
    expect(state.selectedIds.has(item.id)).toBe(true);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 4 }]);
    mocks.mutateRecordAction.mockResolvedValue({
      ok: true,
      data: { status: "pending", operationId: randomUUID() },
    });
    await state.bulkUpdateField(id("deal.stage"), null);
    expect(mocks.mutateRecordAction.mock.calls[0][0].mutation.targets).toEqual([{ ref: item.ref, expectedVersion: 4 }]);
  });

  it("derives export availability from read permission", () => {
    expect(new RecordsStore(root, presentation).canExport).toBe(true);
    expect(new RecordsStore(root, { ...presentation, permittedActions: ["readOwn"] }).canExport).toBe(true);
    expect(new RecordsStore(root, { ...presentation, permittedActions: ["create", "update"] }).canExport).toBe(false);
  });

  it("ignores a presentation computed against an older data model revision", () => {
    const state = new RecordsStore(root, { ...presentation, model: { ...model, revision: 5 } });
    const older = { ...presentation, model: { ...model, revision: 4 } };
    state.setPresentation(older);
    expect(state.presentation.model.revision).toBe(5);
    const newer = { ...presentation, model: { ...model, revision: 6 } };
    state.setPresentation(newer);
    expect(state.presentation).toBe(newer);
  });

  it("reuses the exact request after an uncertain bulk response and clears selection only after completion", async () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    mocks.mutateRecordAction.mockRejectedValueOnce(new Error("Response lost after commit"));
    await expect(
      state.bulkUpdateField(id("deal.stage"), {
        kind: "select",
        value: id("deal.stage.new"),
      }),
    ).rejects.toThrow("Response lost");
    expect(state.selectedCount).toBe(1);
    expect(state.isBulkMutating).toBe(false);
    mocks.mutateRecordAction.mockResolvedValue({
      ok: true,
      data: { status: "completed", refs: [item.ref], schemaRevision: 1 },
    });
    await state.bulkUpdateField(id("deal.stage"), {
      kind: "select",
      value: id("deal.stage.new"),
    });
    expect(mocks.mutateRecordAction.mock.calls[0][0]).toEqual(mocks.mutateRecordAction.mock.calls[1][0]);
    expect(state.selectedCount).toBe(0);
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });

  it("keeps selection disabled until a completed bulk update has refreshed record versions", async () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    const refresh = Promise.withResolvers<{ ok: true; data: RecordPresentationResult }>();
    mocks.getRecordPresentationAction.mockReturnValue(refresh.promise);
    mocks.mutateRecordAction.mockResolvedValue({
      ok: true,
      data: { status: "completed", refs: [item.ref], schemaRevision: 1 },
    });
    const saving = state.bulkUpdateField(id("deal.stage"), {
      kind: "select",
      value: id("deal.stage.new"),
    });
    await vi.waitFor(() => expect(mocks.invalidate).toHaveBeenCalledOnce());
    expect(state.isBulkMutating).toBe(true);
    expect(state.isItemSelectable(item)).toBe(false);
    expect(state.selectedCount).toBe(1);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 3 }]);
    refresh.resolve({ ok: true, data: { ...presentation, result: { items: [{ ...item, version: 4 }] } } });
    await saving;
    expect(state.isBulkMutating).toBe(false);
    expect(state.selectedCount).toBe(0);
    state.toggleItemSelection(item.id);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 4 }]);
  });

  it("keeps completed writes locked through refresh failures and accepts a retry without repeating the mutation", async () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    mocks.mutateRecordAction.mockResolvedValue({ ok: true, data: { status: "completed", refs: [item.ref] } });
    mocks.getRecordPresentationAction.mockRejectedValue(new Error("Refresh unavailable"));
    mocks.invalidate.mockImplementation(() => Promise.allSettled([state.refresh()]));
    await expect(state.bulkUpdateField(id("deal.stage"), null)).resolves.toBe(true);
    expect(state.isBulkMutating).toBe(true);
    expect(state.canRetryBulkRefresh).toBe(true);
    expect(state.isItemSelectable(item)).toBe(false);
    expect(state.selectedCount).toBe(1);
    await state.bulkUpdateField(id("deal.stage"), null);
    expect(mocks.mutateRecordAction).toHaveBeenCalledOnce();
    mocks.getRecordPresentationAction.mockResolvedValue({
      ok: true,
      data: {
        ...presentation,
        result: { items: [{ ...item, version: 4 }] },
      },
    });
    await state.retryBulkRefresh();
    expect(state.isBulkMutating).toBe(false);
    expect(state.canRetryBulkRefresh).toBe(false);
    expect(state.selectedCount).toBe(0);
    state.toggleItemSelection(item.id);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 4 }]);
  });

  it("does not unlock when a newer query discards the completion refresh", async () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    const first = Promise.withResolvers<{ ok: true; data: RecordPresentationResult }>();
    const next = Promise.withResolvers<{ ok: true; data: RecordPresentationResult }>();
    mocks.getRecordPresentationAction.mockReturnValueOnce(first.promise).mockReturnValue(next.promise);
    mocks.mutateRecordAction.mockResolvedValue({ ok: true, data: { status: "completed", refs: [item.ref] } });
    const saving = state.bulkUpdateField(id("deal.stage"), null);
    await vi.waitFor(() => expect(mocks.getRecordPresentationAction).toHaveBeenCalledOnce());
    const newer = state.refresh();
    first.resolve({ ok: true, data: { ...presentation, result: { items: [{ ...item, version: 4 }] } } });
    await vi.waitFor(() => expect(mocks.getRecordPresentationAction).toHaveBeenCalledTimes(3));
    expect(state.isBulkMutating).toBe(true);
    expect(state.items[0].version).toBe(3);
    next.resolve({ ok: true, data: { ...presentation, result: { items: [{ ...item, version: 5 }] } } });
    await Promise.all([saving, newer]);
    expect(state.isBulkMutating).toBe(false);
    expect(state.selectedCount).toBe(0);
    state.toggleItemSelection(item.id);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 5 }]);
  });

  it("ignores a pre-completion refresh while workspace invalidation is waiting", async () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    const earlier = Promise.withResolvers<{ ok: true; data: RecordPresentationResult }>();
    mocks.getRecordPresentationAction.mockReturnValueOnce(earlier.promise);
    const refreshing = state.refresh();
    const invalidating = Promise.withResolvers<undefined>();
    mocks.invalidate.mockReturnValue(invalidating.promise);
    mocks.mutateRecordAction.mockResolvedValue({ ok: true, data: { status: "completed", refs: [item.ref] } });
    const saving = state.bulkUpdateField(id("deal.stage"), null);
    await vi.waitFor(() => expect(mocks.invalidate).toHaveBeenCalledOnce());
    earlier.resolve({ ok: true, data: { ...presentation, result: { items: [item] } } });
    await refreshing;
    expect(state.isBulkMutating).toBe(true);
    expect(state.selectedCount).toBe(1);
    mocks.getRecordPresentationAction.mockResolvedValue({
      ok: true,
      data: {
        ...presentation,
        result: { items: [{ ...item, version: 4 }] },
      },
    });
    invalidating.resolve(undefined);
    await saving;
    expect(state.isBulkMutating).toBe(false);
    state.toggleItemSelection(item.id);
    expect(state.selectionTargets).toEqual([{ ref: item.ref, expectedVersion: 4 }]);
  });

  it("offers a retry when incoming hydration discards the completion refresh without an error", async () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    mocks.invalidate.mockResolvedValue(undefined);
    mocks.mutateRecordAction.mockResolvedValue({ ok: true, data: { status: "completed", refs: [item.ref] } });
    const fresh = Promise.withResolvers<{ ok: true; data: RecordPresentationResult }>();
    mocks.getRecordPresentationAction.mockReturnValueOnce(fresh.promise);
    const saving = state.bulkUpdateField(id("deal.stage"), null);
    await vi.waitFor(() => expect(mocks.getRecordPresentationAction).toHaveBeenCalledOnce());
    state.setItems({ items: [item] });
    fresh.resolve({ ok: true, data: { ...presentation, result: { items: [{ ...item, version: 4 }] } } });
    await saving;
    expect(state.dataRequest.status).toBe("ready");
    expect(state.isBulkMutating).toBe(true);
    expect(state.canRetryBulkRefresh).toBe(true);
    expect(state.isItemSelectable(item)).toBe(false);
    mocks.getRecordPresentationAction.mockResolvedValue({
      ok: true,
      data: {
        ...presentation,
        result: { items: [{ ...item, version: 4 }] },
      },
    });
    await state.retryBulkRefresh();
    expect(state.canRetryBulkRefresh).toBe(false);
    expect(state.isBulkMutating).toBe(false);
    expect(mocks.mutateRecordAction).toHaveBeenCalledOnce();
  });

  it("retains a staged bulk operation and prevents another mutation until publication", async () => {
    const state = store();
    state.items = [item];
    state.toggleItemSelection(item.id);
    const operationId = randomUUID();
    mocks.mutateRecordAction.mockResolvedValue({
      ok: true,
      data: { status: "pending", operationId, schemaRevision: 1 },
    });
    await state.bulkUpdateField(id("deal.stage"), {
      kind: "select",
      value: id("deal.stage.new"),
    });
    expect(state.pendingBulkOperation).toBe(operationId);
    expect(state.selectedCount).toBe(1);
    expect(state.isItemSelectable(item)).toBe(false);
    await state.bulkUpdateField(id("deal.stage"), {
      kind: "select",
      value: id("deal.stage.new"),
    });
    expect(mocks.mutateRecordAction).toHaveBeenCalledOnce();
    await state.bulkCompleted();
    expect(state.pendingBulkOperation).toBeNull();
    expect(state.selectedCount).toBe(0);
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });
});
