import type { ColumnDef } from "@tanstack/react-table";
import type { RootStore } from "@/core/stores/root.store";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";
import type { RecordFieldView } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";
import type { MutateRecordInput } from "@/features/records/record-query.schema";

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
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({}) }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));

import { DataTable } from "@/components/data-view/data-table";

import { RecordInlineField } from "../record-inline-field";
import { RecordsStore } from "../records.store";

const TYPE = "10000000-0000-4000-8000-000000000001";
const PHONE = "10000000-0000-4000-8000-000000000002";
const CITY = "10000000-0000-4000-8000-000000000003";
const ADA = "20000000-0000-4000-8000-000000000001";
const BEN = "20000000-0000-4000-8000-000000000002";
const CLARA = "20000000-0000-4000-8000-000000000003";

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

const shownValue = (record: RecordRow, id: string) => {
  const result = record.fields.find((value) => value.fieldId === id)?.result;
  return result?.state === "value" && result.value.kind === "text" ? result.value.value : "";
};

const columns: ColumnDef<RecordRow>[] = fields.map((column) => ({
  id: column.id,
  header: column.label,
  cell: ({ row }) => (
    <RecordInlineField field={column} record={row.original} records={store}>
      {shownValue(row.original, column.id)}
    </RecordInlineField>
  ),
}));

let root: Root;
let store: RecordsStore;
let stored: Map<string, StoredRecord>;
let answers: (() => void)[];

function listedRow(id: string): RecordRow {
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

function presentation(): RecordPresentationResult {
  return {
    model: { revision: 1, types: [{ id: TYPE, label: "Contact" }], fields, relationships: [], capabilities: [] },
    linkColors: {},
    linkIcons: {},
    linkLabels: {},
    typeId: TYPE,
    canManageSchema: false,
    permittedActions: ["readAll", "update"],
    result: { items: [...stored.keys()].map(listedRow) },
    query: { typeId: TYPE, filters: [], relationships: [], sort: [], page: 1, pageSize: 25 },
    systemColumnLabels: {
      "system:createdAt": "Created at",
      "system:updatedAt": "Updated at",
      "system:assignedTo": "Assigned to",
    },
  } as unknown as RecordPresentationResult;
}

async function save({ mutation }: MutateRecordInput) {
  await new Promise<void>((answer) => answers.push(answer));
  if (mutation.action !== "update") throw new Error("Only a changed value is expected here");
  const record = stored.get(mutation.ref.recordId);
  if (record?.version !== mutation.expectedVersion)
    return { ok: false, error: { errors: ["Changed meanwhile"] }, failure: { kind: "conflict", issues: [] } };
  for (const change of mutation.fields)
    if ("value" in change && change.value?.kind === "text") record.values[change.fieldId] = change.value.value;
  record.version += 1;
  return { ok: true, data: { status: "completed", refs: [mutation.ref], schemaRevision: 1 } };
}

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

function open(record: string, id: string) {
  act(() => edit(record, id)?.click());
}

function write(value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(document.activeElement, value);
    document.activeElement?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  stored = new Map([ADA, BEN, CLARA].map((id) => [id, { version: 1, values: {} }]));
  answers = [];
  actions.mutateRecordAction.mockReset().mockImplementation(save);
  actions.getRecordAction
    .mockReset()
    .mockImplementation(({ recordId }) => Promise.resolve({ ok: true, data: listedRow(recordId) }));
  actions.getRecordPresentationAction
    .mockReset()
    .mockImplementation(() => Promise.resolve({ ok: true, data: presentation() }));
  const rootStore = {
    recordWorkspaceStore: { invalidate: () => store.refresh() },
    localeStore: { getTranslation: (key: string) => key },
  } as unknown as RootStore;
  store = new RecordsStore(rootStore, presentation());
  store.setItems(presentation().result);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<DataTable columns={columns} store={store} />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe("a cell that is open while its list is read again", () => {
  it("stays in the row of its record when a row above it leaves the list", async () => {
    open(BEN, PHONE);
    write("0621 20");
    const input = cell(BEN, PHONE);

    stored.delete(ADA);
    await settle(() => store.refresh());

    expect(rows()).toEqual([BEN, CLARA]);
    expect(cell(BEN, PHONE)?.value).toBe("0621 20");
    expect(cell(BEN, PHONE)).toBe(input);
    expect(document.activeElement).toBe(input);
  });
});
