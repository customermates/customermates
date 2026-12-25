import type { RootStore } from "@/core/stores/root.store";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  getRecordOperationAction: vi.fn(),
  getRecordPresentationAction: vi.fn(),
  mutateRecordAction: vi.fn(),
}));
const rootStore = vi.hoisted(() => ({
  recordActions: {},
  recordWorkspaceStore: { invalidate: vi.fn(), subscribe: vi.fn() },
}));

vi.mock("@/app/actions", () => ({}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => actions);
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-table-columns", () => ({
  useRecordCardRenderer: () => () => null,
  useRecordTableColumns: () => [],
}));
vi.mock("@/components/data-view/data-view-content", () => ({
  DataViewContent: ({ store }: { store: RecordExplorationStore }) => (
    <button disabled={!store.canUpdateRecord(store.items[0])} id="cell" type="button">
      {store.items[0].version}
    </button>
  ),
}));
vi.mock("@/components/data-view/header/data-view-pagination", () => ({ DataViewPagination: () => null }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => rootStore }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import { RecordExplorationStore } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-exploration.store";

import { ScopedRecordsTable } from "../scoped-records-sheet";

const TYPE = "10000000-0000-4000-8000-000000000001";
const PHONE = "10000000-0000-4000-8000-000000000002";
const ADA = "20000000-0000-4000-8000-000000000001";
const OPERATION = "30000000-0000-4000-8000-000000000001";

const presentation = (version: number) =>
  ({
    model: { revision: 1, types: [{ id: TYPE, label: "Contact" }], fields: [], relationships: [], capabilities: [] },
    typeId: TYPE,
    permittedActions: ["readAll", "update"],
    result: { items: [{ id: ADA, ref: { typeId: TYPE, recordId: ADA }, version, fields: [], relationships: [] }] },
    query: { typeId: TYPE, filters: [], relationships: [], sort: [], page: 1, pageSize: 25 },
    systemColumnLabels: {},
  }) as unknown as RecordPresentationResult;

let root: Root;
let store: RecordExplorationStore;

const cell = () => document.querySelector<HTMLButtonElement>("#cell");
const settle = (run?: () => unknown) =>
  act(async () => {
    run?.();
    await new Promise((resolve) => setTimeout(resolve));
  });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  rootStore.recordActions = actions;
  rootStore.recordWorkspaceStore.subscribe.mockImplementation((listener: () => Promise<void>) => {
    rootStore.recordWorkspaceStore.invalidate.mockImplementation(listener);
    return () => undefined;
  });
  actions.getRecordPresentationAction.mockResolvedValue({ ok: true, data: presentation(2) });
  actions.mutateRecordAction.mockResolvedValue({
    ok: true,
    data: { status: "pending", operationId: OPERATION, schemaRevision: 1 },
  });
  store = new RecordExplorationStore(rootStore as unknown as RootStore, presentation(1));
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await settle(() => root.render(<ScopedRecordsTable emptyTitle="" store={store} onOpen={vi.fn()} />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it("can be edited again by itself once the calculation behind a change is done", async () => {
  const operation = Promise.withResolvers<object>();
  actions.getRecordOperationAction.mockReturnValue(operation.promise);
  const [row] = store.items;

  await settle(() => store.updateRecordField(row, PHONE, { kind: "text", value: "0621 10" }));
  expect(cell()?.disabled).toBe(true);
  expect(document.querySelector('[role="status"]')?.textContent).toBe("RecordModel.operationPending");

  await settle(() => operation.resolve({ ok: true, data: { state: "completed", processed: 1, total: 1 } }));
  expect(actions.getRecordOperationAction).toHaveBeenCalledExactlyOnceWith(OPERATION);
  expect(cell()?.disabled).toBe(false);
  expect(cell()?.textContent).toBe("2");
  expect(document.querySelector('[role="status"]')).toBeNull();
});
