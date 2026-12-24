import type { RootStore } from "@/core/stores/root.store";
import type { RecordEditorContext } from "@/features/records/get-record-editor.interactor";
import type { RecordDto, RecordFieldView } from "@/features/records/record-model.schema";
import type { MutateRecordInput } from "@/features/records/record-query.schema";
import type { ReactNode } from "react";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  getRecordAction: vi.fn(),
  getRecordEditorAction: vi.fn(),
  mutateRecordAction: vi.fn(),
  queryRecordsAction: vi.fn(),
}));
const p13n = vi.hoisted(() => ({ getP13nAction: vi.fn() }));
const rootStore = vi.hoisted(() => ({
  localeStore: { getTranslation: (key: string) => key },
  recordWorkspaceStore: { invalidate: () => Promise.resolve() },
  registerModalStore: () => undefined,
  unregisterModalStore: () => undefined,
  userStore: { user: null },
}));
vi.mock("../../../actions", () => actions);
vi.mock("@/app/actions", () => p13n);
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({}));
vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock("@/components/data-view/row-actions", () => ({ RowActions: () => null }));
vi.mock("@/components/entity-detail/entity-detail-field-shell", () => ({
  EntityDetailFieldShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => rootStore }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => true }));
vi.mock("../use-record-deletion", () => ({ useRecordDeletion: () => ({ isPreviewing: false }) }));

import { createCrmPreset, presetId } from "@/features/records/crm-preset";

import { RecordEditorStore } from "../record-editor.store";
import { RecordEmbeddedRecords } from "../record-embedded-records";

const COMPANY = "10000000-0000-4000-8000-000000000001";
const PHONE = "10000000-0000-4000-8000-000000000002";
const CITY = "10000000-0000-4000-8000-000000000003";
const DEAL = "20000000-0000-4000-8000-000000000001";
const SETUP = "20000000-0000-4000-8000-000000000002";
const TRAINING = "20000000-0000-4000-8000-000000000003";
const dealType = presetId(COMPANY, "deal");
const lineType = presetId(COMPANY, "lineItem");
const preset = createCrmPreset(COMPANY);

function textField(id: string, label: string): RecordFieldView {
  return {
    id,
    typeId: lineType,
    label,
    valueType: "text",
    behavior: { kind: "input" },
    required: false,
    archived: false,
    publishedSummary: false,
    options: [],
    position: 0,
  };
}

const model = { ...preset, fields: [...preset.fields, textField(PHONE, "Phone"), textField(CITY, "City")] };
const type = model.types.find(({ id }) => id === lineType);

type StoredRecord = { version: number; values: Record<string, string> };

let root: Root;
let store: RecordEditorStore;
let stored: Map<string, StoredRecord>;
let saves: (() => void)[];
let reads: ((answer: object) => void)[];

function record(typeId: string, recordId: string, { version, values }: StoredRecord): RecordDto {
  return {
    ref: { typeId, recordId },
    version,
    schemaRevision: 1,
    createdAt: "2026-09-29T00:00:00Z",
    updatedAt: "2026-09-29T00:00:00Z",
    fields: Object.entries(values).map(([fieldId, value]) => ({
      fieldId,
      result: { state: "value", value: { kind: "text", value } },
    })),
    assignedUserIds: [],
    assignedUsers: [],
    memberUsers: [],
    relationships: [],
  };
}

function parent(permittedActions: RecordEditorContext["permittedActions"] = ["readAll", "update"]) {
  return {
    model,
    linkColors: {},
    linkIcons: {},
    linkLabels: {},
    typeId: dealType,
    canManageSchema: false,
    permittedActions,
    record: record(dealType, DEAL, { version: 1, values: {} }),
  };
}

async function save({ mutation }: MutateRecordInput) {
  await new Promise<void>((answer) => saves.push(answer));
  if (mutation.action !== "update") throw new Error("Only a changed value is expected here");
  const line = stored.get(mutation.ref.recordId);
  if (line?.version !== mutation.expectedVersion)
    return { ok: false, error: { errors: ["Changed meanwhile"] }, failure: { kind: "conflict", issues: [] } };
  for (const change of mutation.fields)
    if ("value" in change && change.value?.kind === "text") line.values[change.fieldId] = change.value.value;
  line.version += 1;
  return { ok: true, data: { status: "completed", refs: [mutation.ref], schemaRevision: 1 } };
}

const settle = (run?: () => unknown) =>
  act(async () => {
    run?.();
    await new Promise((resolve) => setTimeout(resolve));
  });
const edit = (line: string, id: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="${line}"] [data-inline-edit="${id}"]`);
const cell = (line: string, id: string) =>
  document.querySelector<HTMLTextAreaElement>(`[data-row-id="${line}"] [data-in-place-editor="${id}"] textarea`);
const answerSave = () => settle(() => saves.shift()?.());
const answerRead = (answer: object = { ok: true, data: parent() }) => settle(() => reads.shift()?.(answer));
const press = (key: string) =>
  settle(() =>
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
  );

function write(value: string) {
  const input = document.activeElement;
  if (!(input instanceof HTMLTextAreaElement) || input.readOnly) return;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  stored = new Map([SETUP, TRAINING].map((id) => [id, { version: 1, values: {} }]));
  saves = [];
  reads = [];
  const line = (id: string) => record(lineType, id, structuredClone(stored.get(id)) ?? { version: 0, values: {} });
  actions.mutateRecordAction.mockReset().mockImplementation(save);
  actions.getRecordAction
    .mockReset()
    .mockImplementation(({ recordId }) => Promise.resolve({ ok: true, data: line(recordId) }));
  actions.getRecordEditorAction.mockReset().mockImplementation(() => new Promise((answer) => reads.push(answer)));
  actions.queryRecordsAction
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve({ ok: true, data: { records: [...stored.keys()].map(line), total: stored.size, page: 1 } }),
    );
  p13n.getP13nAction.mockResolvedValue({ ok: true, data: { settings: { columns: [PHONE, CITY], version: 2 } } });
  if (!type) throw new Error("The preset has no list inside a record");
  const list = type;
  store = new RecordEditorStore(rootStore as unknown as RootStore, parent(), () => Promise.resolve(), true);
  store.edit(parent(), parent().record);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await settle(() => root.render(<RecordEmbeddedRecords renderEditor={() => null} store={store} type={list} />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

async function typeIntoTwoCells() {
  act(() => edit(SETUP, PHONE)?.click());
  write("0621 10");
  await press("Tab");
  write("Mannheim");
  await answerSave();
}

it("takes everything typed into four cells of two rows while the record around the list is read again", async () => {
  await typeIntoTwoCells();
  expect(reads).toHaveLength(1);
  expect(cell(SETUP, CITY)?.value).toBe("Mannheim");
  expect(document.activeElement).toBe(cell(SETUP, CITY));

  await press("Tab");
  write("0621 20");
  await press("Tab");
  write("Berlin");
  await answerRead();
  expect(cell(TRAINING, CITY)?.value).toBe("Berlin");
  expect(document.activeElement).toBe(cell(TRAINING, CITY));

  await press("Enter");
  while (saves.length + reads.length) {
    await answerSave();
    await answerRead();
  }

  expect(stored.get(SETUP)?.values).toEqual({ [PHONE]: "0621 10", [CITY]: "Mannheim" });
  expect(stored.get(TRAINING)?.values).toEqual({ [PHONE]: "0621 20", [CITY]: "Berlin" });
  expect(document.activeElement).toBe(edit(TRAINING, CITY));
});

it.each([
  ["may no longer be changed", () => answerRead({ ok: true, data: parent(["readAll"]) })],
  ["has been deleted", () => answerRead({ ok: false, error: { errors: [] } })],
  ["is being changed by a running operation", () => settle(() => store.setPendingOperation(DEAL))],
])("closes its cells when the record around the list %s", async (_title, locked) => {
  await typeIntoTwoCells();
  await locked();

  expect(cell(SETUP, CITY)).toBeNull();
  expect(edit(TRAINING, PHONE)).toBeNull();
  expect(actions.mutateRecordAction).toHaveBeenCalledOnce();
});
