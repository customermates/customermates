import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RootStore } from "@/core/stores/root.store";
import type { RecordEditorContext } from "@/features/records/get-record-editor.interactor";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { relationshipColumnKey } from "@/features/records/record-column.schema";
import { recordColumns } from "@/features/records/record-columns";
import { readSublistColumns } from "@/features/p13n/sublist-columns.schema";

const mocks = vi.hoisted(() => ({
  mutateRecordAction: vi.fn(),
  getRecordAction: vi.fn(),
  getRecordPresentationAction: vi.fn(),
  queryRecordsAction: vi.fn(),
  resetRecordViewAction: vi.fn(),
}));
const p13n = vi.hoisted(() => ({ getP13nAction: vi.fn(), upsertP13nAction: vi.fn() }));
vi.mock("../../../actions", () => mocks);
vi.mock("@/app/actions", () => p13n);
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
const workspace = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("@/core/errors/workspace-changed-notice", async () => {
  const { isWorkspaceChangedError, isWorkspaceChangedFailure } = await import("@/core/errors/workspace-changed");
  return {
    hasWorkspaceChanged: () => false,
    notifyIfWorkspaceChanged: (value: unknown) => {
      const changed = isWorkspaceChangedFailure(value) || isWorkspaceChangedError(value);
      if (changed) workspace.notify();
      return changed;
    },
    notifyWorkspaceChanged: workspace.notify,
    registerWorkspaceChangedHandler: () => () => undefined,
  };
});

import { embeddedColumnLayout } from "@/features/records/embedded-sublist";

import { EmbeddedRecordsStore, embeddedPresentation } from "../embedded-records.store";

const companyId = randomUUID();
const id = (key: string) => presetId(companyId, key);
const model = createCrmPreset(companyId);
const root = {
  recordWorkspaceStore: { invalidate: vi.fn() },
  localeStore: { getTranslation: (key: string) => key },
} as unknown as RootStore;
const parentColumnId = relationshipColumnKey(id("lineItem.deal"), "outgoing");
const serviceColumnId = relationshipColumnKey(id("lineItem.service"), "outgoing");
const systemColumns = ["system:assignedTo", "system:createdAt", "system:updatedAt"];
const editor: RecordEditorContext = {
  model,
  typeId: id("deal"),
  linkColors: {},
  linkIcons: {},
  linkLabels: {},
  canManageSchema: true,
  permittedActions: ["readAll", "update"],
};
const lineFields = model.fields.filter((field) => field.typeId === id("lineItem") && !field.archived);
const formatted = lineFields.filter((field) => field.valueType === "richText").map((field) => field.id);
const ownFields = lineFields.filter((field) => field.valueType !== "richText").map((field) => field.id);
const layout = (chosen: string[] | null, columns = recordColumns(id("lineItem"), model)) =>
  embeddedColumnLayout({
    columns,
    parentColumnId,
    defaultHidden: formatted,
    chosen,
  });
const visibleOf = ({ columnOrder, hiddenColumns }: ReturnType<typeof layout>) =>
  columnOrder.filter((column) => !hiddenColumns.includes(column));

const WORKSPACE_CHANGED = {
  ok: false,
  code: "workspaceChanged",
  error: { errors: [], digest: "CUSTOMERMATES_WORKSPACE_CHANGED" },
};

function createStore(onChanged = async () => {}, appMode: RootStore["appMode"] = "self-hosted") {
  const presentation = embeddedPresentation(editor, id("lineItem"), {
    "system:createdAt": "Created at",
    "system:updatedAt": "Updated at",
    "system:assignedTo": "Assigned to",
  });
  const store = new EmbeddedRecordsStore(
    { ...root, appMode } as RootStore,
    presentation,
    id("lineItem.deal"),
    () => true,
    onChanged,
  );
  store.setParent({ typeId: id("deal"), recordId: randomUUID() });
  return store;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queryRecordsAction.mockResolvedValue({
    ok: true,
    data: {
      records: [{ ref: { typeId: id("lineItem"), recordId: randomUUID() }, fields: [], relationships: [] }],
      total: 1,
      page: 1,
    },
  });
  p13n.getP13nAction.mockResolvedValue({ ok: true, data: undefined });
  p13n.upsertP13nAction.mockResolvedValue({ ok: true, data: { p13nId: "stored" } });
});

describe("sub-list columns", () => {
  it("preserves a legacy implicit name column but respects an explicit new choice to hide it", () => {
    const name = id("lineItem.name");
    const columns = [id("lineItem.quantity")];
    expect(readSublistColumns({ columns }, name)?.columns).toEqual([name, ...columns]);
    expect(readSublistColumns({ columns, version: 2 }, name)?.columns).toEqual(columns);
  });
  it("shows the sub-list's own fields in field order and hides system columns, formatted text and the parent", () => {
    expect(formatted).toHaveLength(1);
    const quiet = layout(null);
    expect(visibleOf(quiet)).toEqual([...ownFields, serviceColumnId]);
    expect(quiet.hiddenColumns).toEqual([...formatted, ...systemColumns, parentColumnId]);
  });

  it("keeps the name as an ordinary visible field when it is the only own field", () => {
    const columns = recordColumns(id("lineItem"), model).filter(
      (column) => column.kind === "system" || column.id === id("lineItem.name") || column.id === parentColumnId,
    );
    expect(visibleOf(layout(null, columns))).toEqual([id("lineItem.name")]);
  });

  it("keeps a stored choice in its order, ignores stale ids and hides fields added after the choice", () => {
    const quantity = id("lineItem.quantity");
    const amount = id("lineItem.amount");
    const chosen = layout([amount, randomUUID(), quantity, amount, "system:createdAt"]);
    expect(visibleOf(chosen)).toEqual([amount, quantity, "system:createdAt"]);
    expect(chosen.columnOrder.slice(0, 3)).toEqual([amount, quantity, "system:createdAt"]);
    expect(chosen.hiddenColumns).toContain(parentColumnId);

    const added = { ...lineFields[1], id: randomUUID(), label: "Added later" };
    const grown = recordColumns(id("lineItem"), { ...model, fields: [...model.fields, added] });
    expect(visibleOf(layout([amount, quantity], grown))).toEqual([amount, quantity]);
    expect(visibleOf(layout(null, grown))).toContain(added.id);
  });

  it("lets the name column be reordered or hidden like any other field", () => {
    const chosen = layout([id("lineItem.quantity"), id("lineItem.name")]);
    expect(chosen.columnOrder.slice(0, 2)).toEqual([id("lineItem.quantity"), id("lineItem.name")]);
    expect(layout([id("lineItem.quantity")]).hiddenColumns).toContain(id("lineItem.name"));
  });

  it("loads the quiet default when nothing is stored", async () => {
    const store = createStore();
    await store.refresh();
    expect(p13n.getP13nAction).toHaveBeenCalledWith({ p13nId: `sublist-columns:${id("lineItem")}` });
    const visible = store.visibleColumns.map((column) => column.uid);
    expect(visible).toEqual([...ownFields, serviceColumnId]);
    expect(store.columnChoice).toBeNull();
  });

  it("applies the stored choice, saves a new one immediately and resets to the default", async () => {
    const quantity = id("lineItem.quantity");
    const amount = id("lineItem.amount");
    p13n.getP13nAction.mockResolvedValue({
      ok: true,
      data: { p13nId: `sublist-columns:${id("lineItem")}`, settings: { columns: [amount, quantity] } },
    });
    const store = createStore();
    await store.refresh();
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([id("lineItem.name"), amount, quantity]);

    const saving = store.setColumnChoice([quantity]);
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([quantity]);
    await saving;
    expect(p13n.upsertP13nAction).toHaveBeenLastCalledWith({
      p13nId: `sublist-columns:${id("lineItem")}`,
      settings: { columns: [quantity], version: 2 },
    });
    await store.refresh();
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([quantity]);

    await store.setColumnChoice(null);
    expect(p13n.upsertP13nAction).toHaveBeenLastCalledWith({
      p13nId: `sublist-columns:${id("lineItem")}`,
      settings: null,
    });
    expect(store.columnChoice).toBeNull();
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([...ownFields, serviceColumnId]);
  });

  it("keeps the choice in the shared demo without asking the server, which would refuse", async () => {
    const store = createStore(undefined, "demo");
    await store.refresh();
    await store.setColumnChoice([id("lineItem.quantity")]);
    expect(p13n.upsertP13nAction).not.toHaveBeenCalled();
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([id("lineItem.quantity")]);
  });

  it("saves a column that is moved or hidden from its head as the choice of this list", async () => {
    const store = createStore();
    await store.refresh();
    const [name, second, third, ...others] = store.visibleColumns.map((column) => column.uid);
    const saved = (columns: string[]) => ({
      p13nId: `sublist-columns:${id("lineItem")}`,
      settings: { columns, version: 2 },
    });

    store.arrangeColumns({ columnOrder: [name, third, second, ...others] });
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([name, third, second, ...others]);
    await vi.waitFor(() =>
      expect(p13n.upsertP13nAction).toHaveBeenLastCalledWith(saved([name, third, second, ...others])),
    );

    store.arrangeColumns({ hiddenColumns: [...store.hiddenColumns, third] });
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([name, second, ...others]);
    await vi.waitFor(() => expect(p13n.upsertP13nAction).toHaveBeenLastCalledWith(saved([name, second, ...others])));
  });

  it("rolls the choice back when it cannot be saved", async () => {
    p13n.upsertP13nAction.mockResolvedValue({ ok: false, error: { formErrors: ["Denied"], fieldErrors: {} } });
    const store = createStore();
    await store.refresh();
    await store.setColumnChoice([id("lineItem.quantity")]);
    expect(store.columnChoice).toBeNull();
    expect(store.visibleColumns.map((column) => column.uid)).toEqual([...ownFields, serviceColumnId]);
  });

  it.each([
    { outcome: "the second one when only the first cannot be saved", second: true, kept: [id("lineItem.amount")] },
    { outcome: "the stored one when neither can be saved", second: false, kept: null },
  ])("keeps, of two choices made in a row, $outcome", async ({ second, kept }) => {
    const denied = { ok: false, error: { formErrors: ["Denied"], fieldErrors: {} } };
    p13n.upsertP13nAction
      .mockResolvedValueOnce(denied)
      .mockResolvedValueOnce(second ? { ok: true, data: { p13nId: "stored" } } : denied);
    const store = createStore();
    await store.refresh();

    await Promise.all([
      store.setColumnChoice([id("lineItem.quantity")]),
      store.setColumnChoice([id("lineItem.amount")]),
    ]);

    expect(store.columnChoice).toEqual(kept);
  });

  const saved = () => Promise.resolve({ ok: true, data: { p13nId: "stored" } });
  const denied = () => Promise.resolve({ ok: false, error: { formErrors: ["Denied"], fieldErrors: {} } });
  const lost = () => Promise.reject(new Error("lost"));
  it.each([
    { outcome: "the choice that first showed it is refused", answers: [denied, saved], hidesAgain: false },
    { outcome: "hiding it again is refused", answers: [saved, denied], hidesAgain: true },
    { outcome: "hiding it again gets no answer", answers: [saved, lost], hidesAgain: true },
  ])("fetches the values of a linked list that stays visible when $outcome", async ({ answers, hidesAgain }) => {
    const quantity = id("lineItem.quantity");
    p13n.getP13nAction.mockResolvedValue({ ok: true, data: { settings: { columns: [quantity], version: 2 } } });
    for (const answer of answers) p13n.upsertP13nAction.mockImplementationOnce(answer);
    const store = createStore();
    await store.refresh();
    const asksForServices = () =>
      mocks.queryRecordsAction.mock.calls.some((call) => JSON.stringify(call).includes(id("lineItem.service")));
    expect(asksForServices()).toBe(false);

    await Promise.allSettled([
      store.setColumnChoice([quantity, serviceColumnId]),
      store.setColumnChoice(hidesAgain ? [quantity] : [serviceColumnId, id("lineItem.amount")]),
    ]);

    expect(store.columnChoice).toContain(serviceColumnId);
    expect(asksForServices()).toBe(true);
  });

  it("fetches the values of a linked list again when the answer that held them arrived too late", async () => {
    const quantity = id("lineItem.quantity");
    const rows = { records: [], total: 0, page: 1, pageSize: 5, schemaRevision: 1 };
    const store = createStore();
    store.hydrate({ columns: [quantity], rows, totals: [] });
    const answers: ((answer: unknown) => void)[] = [];
    mocks.queryRecordsAction.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const shown = store.setColumnChoice([quantity, serviceColumnId]);
    await vi.waitFor(() => expect(answers).not.toHaveLength(0));

    store.hydrate({ columns: [quantity], rows, totals: [] });
    for (const answer of answers) answer({ ok: true, data: rows });
    await shown;
    mocks.queryRecordsAction.mockReset().mockResolvedValue({ ok: true, data: rows });
    await store.setColumnChoice([quantity, serviceColumnId]);

    expect(mocks.queryRecordsAction).toHaveBeenCalled();
  });

  it("keeps a saved choice when the values cannot be fetched afterwards", async () => {
    p13n.getP13nAction.mockResolvedValue({
      ok: true,
      data: { settings: { columns: [id("lineItem.quantity")], version: 2 } },
    });
    const store = createStore();
    await store.refresh();
    mocks.queryRecordsAction.mockResolvedValue({ ok: false, error: { errors: [] } });

    await expect(store.setColumnChoice([serviceColumnId])).rejects.toThrow();

    expect(store.columnChoice).toEqual([serviceColumnId]);
  });
});

describe("two changes of the same row of a sub-list", () => {
  it("saves the second one once the sub-list has been read again after the first", async () => {
    const ref = { typeId: id("lineItem"), recordId: randomUUID() };
    let version = 3;
    mocks.queryRecordsAction.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        data: { records: [{ ref, version, fields: [], relationships: [] }], total: 1, page: 1 },
      }),
    );
    mocks.mutateRecordAction.mockImplementation(({ mutation }) => {
      if (mutation.expectedVersion !== version) return Promise.resolve({ ok: false, error: { errors: [] } });
      version += 1;
      return Promise.resolve({ ok: true, data: { status: "completed", refs: [ref], schemaRevision: 1 } });
    });
    const store: EmbeddedRecordsStore = createStore(() => store.refresh());
    await store.refresh();
    const [row] = store.items;

    const changes = [
      store.updateRecordField(row, id("lineItem.name"), { kind: "text", value: "Setup" }),
      store.updateRecordField(row, id("lineItem.notes"), { kind: "text", value: "On site" }),
    ];

    expect(await Promise.all(changes)).toEqual([{ saved: true }, { saved: true }]);
    expect(store.items[0].version).toBe(5);
    expect(mocks.getRecordAction).not.toHaveBeenCalled();
  });
});

describe("sub-list after a workspace change", () => {
  it("opens the reload dialog instead of marking the sub-list as failed", async () => {
    mocks.queryRecordsAction.mockResolvedValue(WORKSPACE_CHANGED);
    const store = createStore();
    await store.load();
    expect(workspace.notify).toHaveBeenCalled();
    expect(store.loadFailed).toBe(false);
  });

  it("does not fall back to the full editor when an inline add hits a workspace change", async () => {
    mocks.mutateRecordAction.mockResolvedValue({
      ...WORKSPACE_CHANGED,
      failure: {
        kind: "conflict",
        issues: [{ code: "custom", path: [], message: "", customCode: "workspaceChanged" }],
      },
    });
    const onChanged = vi.fn(() => Promise.resolve());
    const store = createStore(onChanged);
    await expect(store.createChild(id("lineItem.name"), "Setup")).rejects.toMatchObject({
      digest: "CUSTOMERMATES_WORKSPACE_CHANGED",
    });
    expect(workspace.notify).toHaveBeenCalledOnce();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
