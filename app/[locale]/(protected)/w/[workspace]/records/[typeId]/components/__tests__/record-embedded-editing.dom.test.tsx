import type { RootStore } from "@/core/stores/root.store";
import type { RecordEditorContext } from "@/features/records/get-record-editor.interactor";
import type { RecordDto, RecordFieldView, RecordRef } from "@/features/records/record-model.schema";
import type { MutateRecordInput } from "@/features/records/record-query.schema";
import type { ReactNode } from "react";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  getRecordAction: vi.fn(),
  getRecordEditorAction: vi.fn(),
  mutateRecordAction: vi.fn(),
  previewRecordDeletionAction: vi.fn(),
  queryRecordsAction: vi.fn(),
}));
const showConfirmation = vi.hoisted(() => vi.fn());
const p13n = vi.hoisted(() => ({ getP13nAction: vi.fn() }));
const recordActions = vi.hoisted(() => ({ getRecordOperationAction: vi.fn() }));
const rootStore = vi.hoisted(() => ({
  localeStore: { getTranslation: (key: string) => key },
  recordActions,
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
vi.mock("@/components/data-view/row-actions", () => ({
  RowActions: ({ onDelete }: { onDelete?: () => void }) => (
    <button data-delete-line="" disabled={!onDelete} type="button" onClick={onDelete} />
  ),
}));
vi.mock("@/components/entity-detail/entity-detail-field-shell", () => ({
  EntityDetailFieldShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/modal/hooks/use-delete-confirmation", () => ({
  useDeleteConfirmation: () => ({ showConfirmation }),
}));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => rootStore }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => true }));

import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { EMBEDDED_PAGE_SIZE } from "@/features/records/embedded-sublist";

import { RecordEditorStore } from "../record-editor.store";
import { RecordEmbeddedRecords } from "../record-embedded-records";

const COMPANY = "10000000-0000-4000-8000-000000000001";
const PHONE = "10000000-0000-4000-8000-000000000002";
const CITY = "10000000-0000-4000-8000-000000000003";
const DEAL = "20000000-0000-4000-8000-000000000001";
const OTHER_DEAL = "20000000-0000-4000-8000-000000000004";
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
let lineEditor: RecordEditorStore | undefined;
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

function parent(permittedActions: RecordEditorContext["permittedActions"] = ["readAll", "update", "delete"]) {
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

const line = (id: string) => record(lineType, id, structuredClone(stored.get(id)) ?? { version: 0, values: {} });

function storedPage(page: number, pageSize: number) {
  const ids = [...stored.keys()].slice((page - 1) * pageSize, page * pageSize);
  return { records: ids.map(line), total: stored.size, page };
}

async function save({ mutation }: MutateRecordInput) {
  await new Promise<void>((answer) => saves.push(answer));
  const completed = (ref: RecordRef) => ({ ok: true, data: { status: "completed", refs: [ref], schemaRevision: 1 } });
  if (mutation.action === "create") {
    stored.set(SETUP, { version: 1, values: {} });
    return completed({ typeId: lineType, recordId: SETUP });
  }
  if (mutation.action !== "update" && mutation.action !== "delete") throw new Error("Only one line changes at a time");
  const line = stored.get(mutation.ref.recordId);
  if (line?.version !== mutation.expectedVersion)
    return { ok: false, error: { errors: ["Changed meanwhile"] }, failure: { kind: "conflict", issues: [] } };
  if (mutation.action === "delete") {
    stored.delete(mutation.ref.recordId);
    return completed(mutation.ref);
  }
  for (const change of mutation.fields)
    if ("value" in change && change.value?.kind === "text") line.values[change.fieldId] = change.value.value;
  line.version += 1;
  return completed(mutation.ref);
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
  if (!(input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) || input.readOnly) return;
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  stored = new Map([SETUP, TRAINING].map((id) => [id, { version: 1, values: {} }]));
  saves = [];
  reads = [];
  showConfirmation.mockReset();
  actions.mutateRecordAction.mockReset().mockImplementation(save);
  actions.getRecordAction
    .mockReset()
    .mockImplementation(({ recordId }) => Promise.resolve({ ok: true, data: line(recordId) }));
  actions.getRecordEditorAction.mockReset().mockImplementation(() => new Promise((answer) => reads.push(answer)));
  actions.previewRecordDeletionAction.mockResolvedValue({
    ok: true,
    data: { removedRecords: [], removedLinks: 0, calculations: [], impactHash: "impact" },
  });
  actions.queryRecordsAction
    .mockReset()
    .mockImplementation(({ page, pageSize }) => Promise.resolve({ ok: true, data: storedPage(page, pageSize) }));
  p13n.getP13nAction.mockResolvedValue({ ok: true, data: { settings: { columns: [PHONE, CITY], version: 2 } } });
  if (!type) throw new Error("The preset has no list inside a record");
  const list = type;
  store = new RecordEditorStore(rootStore as unknown as RootStore, parent(), () => Promise.resolve(), true);
  store.edit(parent(), parent().record);
  const renderEditor = (editor: RecordEditorStore) => {
    lineEditor = editor;
    return null;
  };
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await settle(() => root.render(<RecordEmbeddedRecords renderEditor={renderEditor} store={store} type={list} />));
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

const openLine = (line: string) =>
  settle(() => document.querySelector<HTMLElement>(`[data-row-id="${line}"]`)?.click());
const chooseDeletion = (line: string) =>
  settle(() => document.querySelector<HTMLElement>(`[data-row-id="${line}"] [data-delete-line]`)?.click());
const confirmDeletion = () => settle(() => showConfirmation.mock.lastCall?.[0].onConfirm());
const nameOfNewLine = () => document.querySelector<HTMLInputElement>("[data-embedded-draft]");
const lineContext = {
  ok: true,
  data: { ...parent(), typeId: lineType, record: record(lineType, TRAINING, { version: 1, values: {} }) },
};

function typeNewLine(name: string) {
  act(() => document.querySelector<HTMLElement>("[data-embedded-add]")?.click());
  write(name);
}

async function changeOneLine() {
  act(() => edit(SETUP, PHONE)?.click());
  write("0621 10");
  await press("Enter");
}

it.each([
  ["changing a line", changeOneLine],
  [
    "adding a line",
    async () => {
      typeNewLine("Support");
      await press("Enter");
    },
  ],
])("can be edited again by itself once the calculation behind %s is done", async (_title, change) => {
  const operation = Promise.withResolvers<object>();
  recordActions.getRecordOperationAction.mockReturnValue(operation.promise);
  actions.mutateRecordAction.mockResolvedValue({
    ok: true,
    data: { status: "pending", operationId: DEAL, schemaRevision: 1 },
  });
  await change();
  expect(edit(TRAINING, PHONE)).toBeNull();
  expect(document.body.textContent).toContain("RecordModel.operationPending");

  stored.set(SETUP, { version: 2, values: { [PHONE]: "0621 10" } });
  await settle(() => operation.resolve({ ok: true, data: { state: "completed", processed: 1, total: 1 } }));
  await answerRead();

  expect(edit(TRAINING, PHONE)).not.toBeNull();
  expect(edit(SETUP, PHONE)?.textContent).toContain("0621 10");
  expect(document.body.textContent).not.toContain("RecordModel.operationPending");
});

it("keeps the name typed for a new line while the record around the list is read again", async () => {
  await changeOneLine();
  typeNewLine("Support");
  await answerSave();
  expect(reads).toHaveLength(1);
  expect(nameOfNewLine()?.value).toBe("Support");
  await answerRead();

  expect(nameOfNewLine()?.value).toBe("Support");
});

it("keeps the name typed for the next line while the first line of the list arrives", async () => {
  const context = { ...parent(), record: record(dealType, DEAL, { version: 2, values: {} }) };
  stored.clear();
  await settle(() => store.edit(context, context.record));
  typeNewLine("Setup");
  await press("Enter");
  typeNewLine("Support");
  expect(document.querySelector("[data-row-id]")).toBeNull();
  await answerSave();
  await answerRead({ ok: true, data: context });

  expect(document.querySelectorAll("[data-row-id]")).toHaveLength(1);
  expect(nameOfNewLine()?.value).toBe("Support");
  expect(document.activeElement).toBe(nameOfNewLine());
});

it("leaves somebody alone who has gone on to another field when the name for a new line comes back", async () => {
  await changeOneLine();
  typeNewLine("Support");
  await answerSave();
  await answerRead({ ok: false, error: { errors: [] } });
  expect(nameOfNewLine()).toBeNull();
  const elsewhere = document.body.appendChild(document.createElement("input"));
  elsewhere.focus();
  await settle(() => store.refreshRecord());
  await answerRead();

  expect(nameOfNewLine()?.value).toBe("Support");
  expect(document.activeElement).toBe(elsewhere);
});

it("opens the line that is chosen while the record around the list is read again", async () => {
  await changeOneLine();
  await answerSave();
  await openLine(TRAINING);
  expect(reads).toHaveLength(2);
  await answerRead();
  await answerRead(lineContext);

  expect(lineEditor?.isOpen).toBe(true);
  expect(lineEditor?.record?.ref.recordId).toBe(TRAINING);
});

it.each([
  ["that was just changed", SETUP, TRAINING],
  ["beside the one that was just changed", TRAINING, SETUP],
])("deletes the line %s while the record around the list is read again", async (_title, line, other) => {
  await changeOneLine();
  await answerSave();
  expect(reads).toHaveLength(1);
  await chooseDeletion(line);
  await answerRead();
  await confirmDeletion();
  await answerSave();

  expect([...stored.keys()]).toEqual([other]);
});

it("deletes the line that was just saved in its own window, before the list has read it again", async () => {
  await openLine(TRAINING);
  await answerRead(lineContext);
  await settle(() => {
    lineEditor?.onChange(`values.${PHONE}`, "0621 10");
    void lineEditor?.onSubmit();
  });
  await answerSave();
  expect(stored.get(TRAINING)?.version).toBe(2);
  expect(lineEditor?.isOpen).toBe(false);
  await chooseDeletion(TRAINING);
  await answerRead();
  await confirmDeletion();
  await answerSave();

  expect([...stored.keys()]).toEqual([SETUP]);
});

describe("a list of more than two pages", () => {
  const lineOf = (index: number) => `20000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`;
  const FIRST_OF_PAGE_3 = lineOf(2 * EMBEDDED_PAGE_SIZE);
  const rows = () => [...document.querySelectorAll("[data-row-id]")].map((row) => row.getAttribute("data-row-id"));
  const nextPage = () =>
    settle(() => document.querySelector<HTMLElement>('[aria-label="Common.table.nextPage"]')?.click());
  const withFirstPage = (recordId: string, version: number) => ({
    ...parent(),
    record: record(dealType, recordId, { version, values: {} }),
    embedded: { [lineType]: { columns: [PHONE, CITY], totals: [], rows: storedPage(1, EMBEDDED_PAGE_SIZE) } },
  });
  const show = (recordId: string, version: number) =>
    settle(() => {
      const context = withFirstPage(recordId, version) as unknown as Parameters<typeof store.edit>[0];
      store.edit(context, record(dealType, recordId, { version, values: {} }));
    });

  beforeEach(async () => {
    const lines = Array.from({ length: 2 * EMBEDDED_PAGE_SIZE + 1 }, (_, index) => lineOf(index));
    stored = new Map(lines.map((id) => [id, { version: 1, values: {} }]));
    await show(DEAL, 2);
    await nextPage();
    await nextPage();
    expect(rows()).toEqual([FIRST_OF_PAGE_3]);
  });

  it("stays on its page after a change", async () => {
    act(() => edit(FIRST_OF_PAGE_3, PHONE)?.click());
    write("0621 10");
    await press("Enter");
    await answerSave();
    await answerRead({ ok: true, data: withFirstPage(DEAL, 3) });

    expect(rows()).toEqual([FIRST_OF_PAGE_3]);
    expect(edit(FIRST_OF_PAGE_3, PHONE)?.textContent).toContain("0621 10");
  });

  it("goes to the last page when its page is gone", async () => {
    await chooseDeletion(FIRST_OF_PAGE_3);
    await confirmDeletion();
    await answerSave();
    await answerRead({ ok: true, data: withFirstPage(DEAL, 3) });

    expect(rows()[0]).toBe(lineOf(EMBEDDED_PAGE_SIZE));
    expect(rows()).toHaveLength(EMBEDDED_PAGE_SIZE);
  });

  it.each([
    ["at once", () => undefined],
    ["after the first one was closed", () => store.close()],
  ])("begins with the first page in another record that opens %s", async (_title, before) => {
    await settle(before);
    await show(OTHER_DEAL, 1);

    expect(rows()[0]).toBe(lineOf(0));
    expect(rows()).toHaveLength(EMBEDDED_PAGE_SIZE);
  });
});

const leaving: [string, () => void][] = [
  ["is closed", () => store.close()],
  ["shows another record", () => store.edit(parent(), record(dealType, OTHER_DEAL, { version: 1, values: {} }))],
];

it.each(leaving)("opens no line once the record around the list %s", async (_title, leave) => {
  await openLine(TRAINING);
  expect(reads).toHaveLength(1);
  await settle(leave);
  await answerRead(lineContext);

  expect(lineEditor?.isOpen).toBe(false);
});

it.each(leaving)("deletes no line once the record around the list %s", async (_title, leave) => {
  await chooseDeletion(TRAINING);
  expect(showConfirmation).toHaveBeenCalledOnce();
  await settle(leave);
  await confirmDeletion();

  expect(actions.mutateRecordAction).not.toHaveBeenCalled();
});
