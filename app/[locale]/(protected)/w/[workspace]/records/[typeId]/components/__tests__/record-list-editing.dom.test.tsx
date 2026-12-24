import type { DataViewGroup, GroupingResult } from "@/core/base/grouping/grouping.schema";
import type { RootStore } from "@/core/stores/root.store";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";
import type { RecordFieldView } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";
import type { MutateRecordInput } from "@/features/records/record-query.schema";

import { observer } from "mobx-react-lite";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  getRecordAction: vi.fn(),
  getRecordPresentationAction: vi.fn(),
  mutateRecordAction: vi.fn(),
}));
vi.mock("../../../actions", () => actions);
vi.mock("@/app/actions", () => ({}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({}));
vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/root-store.provider", () => {
  const root = {};
  return { useRootStore: () => root };
});
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => true }));

import { DataViewContent } from "@/components/data-view/data-view-content";

import { useRecordTableColumns } from "../record-table-columns";
import { RecordsStore } from "../records.store";

const TYPE = "10000000-0000-4000-8000-000000000001";
const PHONE = "10000000-0000-4000-8000-000000000002";
const CITY = "10000000-0000-4000-8000-000000000003";
const ADA = "20000000-0000-4000-8000-000000000001";
const BEN = "20000000-0000-4000-8000-000000000002";
const CLARA = "20000000-0000-4000-8000-000000000003";
const DORA = "20000000-0000-4000-8000-000000000004";
const REFUSED = "refused";
const SYSTEM_COLUMNS = {
  "system:createdAt": "Created at",
  "system:updatedAt": "Updated at",
  "system:assignedTo": "Assigned to",
};

type StoredRecord = { version: number; values: Record<string, string> };

function field(id: string, label: string, valueType: RecordFieldView["valueType"]): RecordFieldView {
  return {
    id,
    typeId: TYPE,
    label,
    valueType,
    behavior: { kind: "input" },
    required: false,
    archived: false,
    publishedSummary: false,
    options: [],
    position: 0,
  };
}

const fields = [field(PHONE, "Phone", "text"), field(CITY, "City", "text")];

let root: Root;
let store: RecordsStore;
let stored: Map<string, StoredRecord>;
let listing: () => string[];
let groups: (() => DataViewGroup[]) | undefined;
let answers: (() => void)[];

function storedRow(id: string): RecordRow {
  const record = stored.get(id);
  return {
    id,
    ref: { typeId: TYPE, recordId: id },
    version: record?.version ?? 0,
    schemaRevision: 1,
    createdAt: "2026-09-29T00:00:00Z",
    updatedAt: "2026-09-29T00:00:00Z",
    fields: fields.map(({ id: fieldId }) => {
      const value = record?.values[fieldId];
      return {
        fieldId,
        result: value ? { state: "value", value: { kind: "text", value } } : { state: "missing" },
      };
    }),
    assignedUserIds: [],
    assignedUsers: [],
    memberUsers: [],
    relationships: [],
  };
}

function group(key: string, ...itemIds: string[]): DataViewGroup {
  return {
    key,
    label: key,
    labelKind: "value",
    count: itemIds.length,
    isNoValue: false,
    materialised: true,
    hasMore: false,
    itemIds,
  };
}

function presentation(onlyGroup?: string): RecordPresentationResult {
  const readGroups = groups?.().filter(({ key }) => onlyGroup === undefined || key === onlyGroup);
  const grouping: GroupingResult | undefined = readGroups && {
    grouping: { field: CITY },
    kind: "customSingleSelect",
    supportsDragWriteBack: false,
    partial: onlyGroup !== undefined,
    groups: readGroups,
    total: stored.size,
  };
  const readRows = onlyGroup === undefined ? listing() : (readGroups ?? []).flatMap(({ itemIds }) => itemIds);
  return {
    model: { revision: 1, types: [{ id: TYPE, label: "Contact" }], fields, relationships: [], capabilities: [] },
    linkColors: {},
    linkIcons: {},
    linkLabels: {},
    typeId: TYPE,
    canManageSchema: false,
    permittedActions: ["readAll", "update"],
    result: { items: readRows.map(storedRow), grouping, hiddenColumns: Object.keys(SYSTEM_COLUMNS) },
    query: { typeId: TYPE, filters: [], relationships: [], sort: [], page: 1, pageSize: 25 },
    systemColumnLabels: SYSTEM_COLUMNS,
  } as unknown as RecordPresentationResult;
}

async function save({ mutation }: MutateRecordInput) {
  await new Promise<void>((answer) => answers.push(answer));
  if (mutation.action !== "update") throw new Error("Only a changed value is expected here");
  const record = stored.get(mutation.ref.recordId);
  if (record?.version !== mutation.expectedVersion)
    return { ok: false, error: { errors: ["Changed meanwhile"] }, failure: { kind: "conflict", issues: [] } };
  for (const change of mutation.fields) {
    if (!("value" in change) || change.value?.kind !== "text") continue;
    if (change.value.value === REFUSED) {
      return {
        ok: false,
        error: { errors: [] },
        failure: { kind: "validation", issues: [{ message: "Not like this" }] },
      };
    }
    record.values[change.fieldId] = change.value.value;
  }
  record.version += 1;
  return { ok: true, data: { status: "completed", refs: [mutation.ref], schemaRevision: 1 } };
}

const openRelated = () => undefined;

const List = observer(function List() {
  const columns = useRecordTableColumns(store, openRelated);
  return (
    <>
      <DataViewContent columns={columns} store={store} view="table" />

      <button id="elsewhere" type="button" />
    </>
  );
});

const settle = (run?: () => unknown) =>
  act(async () => {
    run?.();
    await new Promise((resolve) => setTimeout(resolve));
  });
const rows = () => [...document.querySelectorAll("[data-row-id]")].map((row) => row.getAttribute("data-row-id"));
const edit = (record: string, id: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="${record}"] [data-inline-edit="${id}"]`);
const cell = (record: string, id: string) =>
  document.querySelector<HTMLTextAreaElement>(`[data-row-id="${record}"] [data-in-place-editor="${id}"] textarea`);
const answer = () => settle(() => answers.shift()?.());
const readAgain = () => settle(() => store.refresh());

function open(record: string, id: string) {
  act(() => edit(record, id)?.click());
}

function write(value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(document.activeElement, value);
    document.activeElement?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  settle(() =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
    ),
  );

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  stored = new Map([ADA, BEN, CLARA].map((id) => [id, { version: 1, values: {} }]));
  listing = () => [...stored.keys()];
  groups = undefined;
  answers = [];
  actions.mutateRecordAction.mockReset().mockImplementation(save);
  actions.getRecordAction
    .mockReset()
    .mockImplementation(({ recordId }) =>
      Promise.resolve(
        stored.has(recordId)
          ? { ok: true, data: storedRow(recordId) }
          : { ok: false, error: { errors: [] }, failure: { kind: "not_found", issues: [] } },
      ),
    );
  actions.getRecordPresentationAction
    .mockReset()
    .mockImplementation((_typeId, params) =>
      Promise.resolve({ ok: true, data: presentation(params?.groupPage?.only) }),
    );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

function showList() {
  const rootStore = {
    recordWorkspaceStore: { invalidate: () => store.refresh() },
    localeStore: { getTranslation: (key: string) => key },
  } as unknown as RootStore;
  store = new RecordsStore(rootStore, presentation());
  store.setItems(presentation().result);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<List />));
}

describe("a cell that is open while its list is read again", () => {
  function typeInto(record: string) {
    open(record, PHONE);
    write("0621 20");
    return cell(record, PHONE);
  }

  function expectTyping(record: string, input: HTMLTextAreaElement | null) {
    expect(cell(record, PHONE)?.value).toBe("0621 20");
    expect(cell(record, PHONE)).toBe(input);
    expect(document.activeElement).toBe(input);
  }

  it("stays in the row of its record when a row above it leaves the list", async () => {
    showList();
    const input = typeInto(BEN);

    stored.delete(ADA);
    await readAgain();

    expect(rows()).toEqual([BEN, CLARA]);
    expectTyping(BEN, input);
  });

  it("stays when its record no longer belongs to the list, until it is closed", async () => {
    showList();
    const input = typeInto(BEN);

    listing = () => [ADA, CLARA];
    await readAgain();

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expectTyping(BEN, input);

    await press("Escape");
    expect(rows()).toEqual([ADA, CLARA]);
  });

  it("stays at its place when the order changes, until it is closed", async () => {
    showList();
    const input = typeInto(BEN);

    listing = () => [CLARA, ADA, BEN];
    await readAgain();

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expectTyping(BEN, input);

    await press("Escape");
    expect(rows()).toEqual([CLARA, ADA, BEN]);
  });

  it("does not keep other records out of the list, nor in it", async () => {
    showList();
    const input = typeInto(BEN);

    stored.set(DORA, { version: 1, values: {} });
    listing = () => [BEN, DORA, ADA];
    await readAgain();

    expect(rows()).toEqual([ADA, BEN, DORA]);
    expectTyping(BEN, input);
  });

  it("stays in its group when its record belongs to another one, until it is closed", async () => {
    groups = () => [group("North", ADA, BEN), group("South", CLARA)];
    showList();
    const input = typeInto(BEN);

    groups = () => [group("North", ADA), group("South", BEN, CLARA)];
    await readAgain();

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expectTyping(BEN, input);

    await press("Escape");
    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expect(store.groupingResult?.groups.map(({ itemIds }) => itemIds)).toEqual([[ADA], [BEN, CLARA]]);
  });

  it.each([
    ["the group it has left", "North"],
    ["the group it belongs to by now", "South"],
    ["another group", "West"],
  ])("stays in its group while more of %s is loaded, until it is closed", async (_title, loaded) => {
    stored.set(DORA, { version: 1, values: {} });
    groups = () => [group("North", ADA, BEN), group("South", CLARA), group("West", DORA)];
    showList();
    const input = typeInto(BEN);

    groups = () => [group("North", ADA), group("South", BEN, CLARA), group("West", DORA)];
    await readAgain();
    await settle(() => store.loadMoreInGroup(loaded));

    expect(rows()).toEqual([ADA, BEN, CLARA, DORA]);
    expectTyping(BEN, input);

    await press("Escape");
    expect(store.groupingResult?.groups.map(({ itemIds }) => itemIds)).toEqual([[ADA], [BEN, CLARA], [DORA]]);
  });

  it("stays when its group is gone with it, until it is closed", async () => {
    groups = () => [group("North", BEN), group("South", ADA, CLARA)];
    showList();
    const input = typeInto(BEN);

    listing = () => [ADA, CLARA];
    groups = () => [group("South", ADA, CLARA)];
    await readAgain();

    expect(rows()).toEqual([BEN, ADA, CLARA]);
    expectTyping(BEN, input);

    await press("Escape");
    expect(rows()).toEqual([ADA, CLARA]);
  });

  it("goes with a record that has been deleted", async () => {
    showList();
    typeInto(BEN);

    stored.delete(BEN);
    await readAgain();

    expect(rows()).toEqual([ADA, CLARA]);
  });

  it("stays open and sends its text while the list waits for a running calculation", async () => {
    showList();
    const input = typeInto(BEN);

    act(() => store.setBoardOperation("30000000-0000-4000-8000-000000000001"));
    await readAgain();

    expect(edit(ADA, PHONE)).toBeNull();
    expectTyping(BEN, input);

    await press("Enter");
    expect(actions.mutateRecordAction).toHaveBeenCalledOnce();
  });

  it("does not ask for the list once more when no row has another place", async () => {
    showList();
    typeInto(BEN);
    await readAgain();

    await press("Escape");

    expect(actions.getRecordPresentationAction).toHaveBeenCalledOnce();
  });

  it("stays while its change waits for the one that takes the record out of the list", async () => {
    showList();
    open(BEN, PHONE);
    write("0621 20");
    open(BEN, CITY);
    write(REFUSED);
    act(() => document.getElementById("elsewhere")?.focus());

    listing = () => [ADA, CLARA];
    await answer();
    expect(rows()).toEqual([ADA, BEN, CLARA]);
    await answer();

    expect(cell(BEN, CITY)?.value).toBe(REFUSED);
    expect(document.body.textContent).toContain("Not like this");
  });

  it("goes with the first answer when nobody types in its record any more", async () => {
    showList();
    typeInto(BEN);

    listing = () => [ADA, CLARA];
    await press("Enter");
    await answer();

    expect(rows()).toEqual([ADA, CLARA]);
    expect(actions.getRecordPresentationAction).toHaveBeenCalledOnce();
  });
});
