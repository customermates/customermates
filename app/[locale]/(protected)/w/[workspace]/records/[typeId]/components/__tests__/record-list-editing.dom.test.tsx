import type { DataViewGroup, GroupingResult } from "@/core/base/grouping/grouping.schema";
import type { RootStore } from "@/core/stores/root.store";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";
import type { RecordFieldView, RecordRelationship } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";
import type { MutateRecordInput } from "@/features/records/record-query.schema";
import type { ReactNode } from "react";

import { observer } from "mobx-react-lite";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  getRecordAction: vi.fn(),
  getRecordChoicesAction: vi.fn(() => Promise.resolve({ ok: true, data: { records: [] } })),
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
vi.mock("@/components/forms/form-autocomplete-avatar", () => ({
  FormAutocompleteAvatar: () => <input data-window-input />,
}));
vi.mock("@/components/ui/command", () => ({
  Command: ({ children }: { children: ReactNode }) => children,
  CommandEmpty: () => null,
  CommandGroup: () => null,
  CommandInput: () => <input data-window-input />,
  CommandItem: () => null,
  CommandList: () => null,
}));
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
const WEBSITE = "10000000-0000-4000-8000-000000000004";
const STAGE = "10000000-0000-4000-8000-000000000005";
const ADA = "20000000-0000-4000-8000-000000000001";
const BEN = "20000000-0000-4000-8000-000000000002";
const CLARA = "20000000-0000-4000-8000-000000000003";
const DORA = "20000000-0000-4000-8000-000000000004";
const COLLEAGUES = "40000000-0000-4000-8000-000000000001";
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

const phone = field(PHONE, "Phone", "text");
const city = field(CITY, "City", "text");
const website = field(WEBSITE, "Website", "url");
const stage = field(STAGE, "Stage", "select");
const colleagues: RecordRelationship = {
  id: COLLEAGUES,
  sourceTypeId: TYPE,
  targetTypeId: TYPE,
  sourceLabel: "Works with",
  targetLabel: "Works with",
  sourceCardinality: "many",
  targetCardinality: "many",
  onSourceDelete: "unlink",
  onTargetDelete: "unlink",
  messagesOnSource: false,
  messagesOnTarget: false,
  archived: false,
};

let root: Root;
let store: RecordsStore;
let fields: RecordFieldView[];
let relationships: RecordRelationship[];
let shownSystemColumns: string[];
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
    model: { revision: 1, types: [{ id: TYPE, label: "Contact" }], fields, relationships, capabilities: [] },
    linkColors: {},
    linkIcons: {},
    linkLabels: {},
    typeId: TYPE,
    canManageSchema: false,
    permittedActions: ["readAll", "update"],
    result: {
      items: readRows.map(storedRow),
      grouping,
      hiddenColumns: Object.keys(SYSTEM_COLUMNS).filter((id) => !shownSystemColumns.includes(id)),
    },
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
const answerAll = async () => {
  while (answers.length) await answer();
};
const readAgain = () => settle(() => store.refresh());

function open(record: string, id: string) {
  act(() => edit(record, id)?.click());
}

function write(value: string) {
  const input = document.activeElement;
  if (!(input instanceof HTMLTextAreaElement) || input.readOnly) return;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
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
  Element.prototype.scrollIntoView = vi.fn();
  fields = [phone, city];
  relationships = [];
  shownSystemColumns = [];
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
      Promise.resolve({ ok: true, data: structuredClone(presentation(params?.groupPage?.only)) }),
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

describe("a list that is filled with the keyboard", () => {
  const values = (record: string) => stored.get(record)?.values;
  const withPhone = () => [...stored.keys()].filter((record) => values(record)?.[PHONE]);
  const withoutPhone = () => [...stored.keys()].filter((record) => !values(record)?.[PHONE]);

  it("takes everything typed into four cells of two rows without waiting for an answer", async () => {
    showList();
    open(ADA, PHONE);
    write("0621 10");
    await press("Tab");
    write("Mannheim");
    await press("Tab");
    write("0621 20");
    await press("Tab");
    write("Berlin");
    await press("Enter");
    await answerAll();

    expect(values(ADA)).toEqual({ [PHONE]: "0621 10", [CITY]: "Mannheim" });
    expect(values(BEN)).toEqual({ [PHONE]: "0621 20", [CITY]: "Berlin" });
    expect(document.querySelector("[data-in-place-editor]")).toBeNull();
    expect(document.activeElement).toBe(edit(BEN, CITY));
  });

  it("goes back with Shift and Tab as fast", async () => {
    showList();
    open(BEN, PHONE);
    write("0621 20");
    await press("Tab", { shiftKey: true });
    write("Mannheim");
    await press("Enter");
    await answerAll();

    expect(values(ADA)).toEqual({ [CITY]: "Mannheim" });
    expect(values(BEN)).toEqual({ [PHONE]: "0621 20" });
  });

  it("goes on at once from a value that is already being saved", async () => {
    showList();
    open(ADA, PHONE);
    write("0621 10");
    await press("Enter");
    await press("Tab");
    write("Mannheim");
    await answer();

    expect(cell(ADA, PHONE)).toBeNull();
    expect(cell(ADA, CITY)?.value).toBe("Mannheim");
    expect(document.activeElement).toBe(cell(ADA, CITY));
  });

  it("stays in a cell whose value cannot be right", async () => {
    fields = [website, city];
    showList();
    open(ADA, WEBSITE);
    write("not a website");
    await press("Tab");

    expect(document.activeElement).toBe(cell(ADA, WEBSITE));
    expect(cell(ADA, WEBSITE)?.value).toBe("not a website");
    expect(document.body.textContent).toContain("Common.errors.invalidUrl");
    expect(cell(ADA, CITY)).toBeNull();
    expect(actions.mutateRecordAction).not.toHaveBeenCalled();
  });

  it("shows what the server refuses in its own cell, and the cursor stays where somebody types by then", async () => {
    showList();
    open(ADA, PHONE);
    write(REFUSED);
    await press("Tab");
    write("Mannheim");
    await answer();

    expect(cell(ADA, PHONE)?.value).toBe(REFUSED);
    expect(document.body.textContent).toContain("Not like this");
    expect(cell(ADA, CITY)?.value).toBe("Mannheim");
    expect(document.activeElement).toBe(cell(ADA, CITY));

    await press("Tab", { shiftKey: true });
    expect(document.activeElement).toBe(cell(ADA, PHONE));
    write("0621 10");
    await press("Enter");
    await answerAll();
    expect(values(ADA)).toEqual({ [PHONE]: "0621 10", [CITY]: "Mannheim" });
  });

  it("takes what is typed into a cell somebody goes back to while it is being saved", async () => {
    showList();
    open(ADA, PHONE);
    write("0621 1");
    await press("Tab");
    await press("Tab", { shiftKey: true });
    write("0621 10");
    await answer();

    expect(values(ADA)).toEqual({ [PHONE]: "0621 1" });
    expect(cell(ADA, PHONE)?.value).toBe("0621 10");
    expect(document.activeElement).toBe(cell(ADA, PHONE));

    await press("Enter");
    await answer();
    expect(values(ADA)).toEqual({ [PHONE]: "0621 10" });
    expect(document.activeElement).toBe(edit(ADA, PHONE));
  });

  it("keeps a cell somebody goes back to when its first value takes the record out of the list", async () => {
    listing = withoutPhone;
    showList();
    open(ADA, PHONE);
    write("0621 1");
    await press("Tab");
    await press("Tab", { shiftKey: true });
    write("0621 10");
    await answer();

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expect(cell(ADA, PHONE)?.value).toBe("0621 10");
    expect(document.activeElement).toBe(cell(ADA, PHONE));
  });

  it("keeps a cell somebody goes back to between the answer and the new list", async () => {
    listing = withoutPhone;
    showList();
    open(ADA, PHONE);
    write("0621 1");
    await press("Tab");
    const read = Promise.withResolvers<undefined>();
    actions.getRecordPresentationAction.mockImplementationOnce(async () => {
      await read.promise;
      return { ok: true, data: structuredClone(presentation()) };
    });
    await answer();
    await press("Tab", { shiftKey: true });
    write("0621 10");
    await settle(() => read.resolve(undefined));

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expect(cell(ADA, PHONE)?.value).toBe("0621 10");
    expect(document.activeElement).toBe(cell(ADA, PHONE));

    await press("Enter");
    await answerAll();
    expect(values(ADA)).toEqual({ [PHONE]: "0621 10" });
    expect(rows()).toEqual([BEN, CLARA]);
  });

  it("keeps a cell whose second value waits for the first one, which takes the record out of the list", async () => {
    listing = withoutPhone;
    showList();
    open(ADA, PHONE);
    write("0621 1");
    await press("Tab");
    await press("Tab", { shiftKey: true });
    write(REFUSED);
    await press("Enter");
    await answerAll();

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expect(cell(ADA, PHONE)?.value).toBe(REFUSED);
    expect(document.body.textContent).toContain("Not like this");
  });

  it("saves the old value when somebody goes back and types it again before the answer", async () => {
    stored.set(ADA, { version: 1, values: { [PHONE]: "0621 1" } });
    showList();
    open(ADA, PHONE);
    write("0621 2");
    await press("Tab");
    await press("Tab", { shiftKey: true });
    write("0621 1");
    await press("Tab");
    await answerAll();

    expect(values(ADA)).toEqual({ [PHONE]: "0621 1" });
    expect(actions.mutateRecordAction).toHaveBeenCalledTimes(2);
    expect(cell(ADA, PHONE)).toBeNull();
    expect(edit(ADA, PHONE)?.textContent).toContain("0621 1");
  });

  it.each([
    ["is closed by the answer", "0621 10", true],
    ["still says what the server refuses", REFUSED, false],
  ])(
    "sends nothing twice when somebody goes back and on again without a change, and %s",
    async (_title, text, closed) => {
      showList();
      open(ADA, PHONE);
      write(text);
      await press("Tab");
      await press("Tab", { shiftKey: true });
      await press("Tab");
      expect(document.activeElement).toBe(cell(ADA, CITY));
      await answerAll();

      expect(actions.mutateRecordAction).toHaveBeenCalledOnce();
      expect(cell(ADA, PHONE) === null).toBe(closed);
      expect(document.body.textContent?.includes("Not like this")).toBe(!closed);
      expect(document.activeElement).toBe(cell(ADA, CITY));
    },
  );

  it("stays open for somebody who goes back, and saves nothing twice", async () => {
    showList();
    open(ADA, PHONE);
    write("0621 10");
    await press("Tab");
    await press("Tab", { shiftKey: true });
    await answer();
    expect(document.activeElement).toBe(cell(ADA, PHONE));

    await press("Enter");
    expect(cell(ADA, PHONE)).toBeNull();
    expect(actions.mutateRecordAction).toHaveBeenCalledOnce();
  });

  it.each([
    ["says what the server refuses to somebody who has gone back", REFUSED, true],
    ["does not say it about a text that has been corrected by then", "0621 10", false],
  ])("%s", async (_title, text, told) => {
    showList();
    open(ADA, PHONE);
    write(REFUSED);
    await press("Tab");
    await press("Tab", { shiftKey: true });
    write(text);
    await answer();

    expect(document.body.textContent?.includes("Not like this")).toBe(told);
    expect(cell(ADA, PHONE)?.value).toBe(text);
    expect(document.activeElement).toBe(cell(ADA, PHONE));
  });

  it("keeps the next cell when the saved value takes its record out of the list", async () => {
    listing = withoutPhone;
    showList();
    open(ADA, PHONE);
    write("0621 10");
    await press("Tab");
    write("Mannheim");
    await answer();

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expect(cell(ADA, CITY)?.value).toBe("Mannheim");
    expect(document.activeElement).toBe(cell(ADA, CITY));

    await press("Enter");
    await answer();
    expect(values(ADA)).toEqual({ [PHONE]: "0621 10", [CITY]: "Mannheim" });
    expect(rows()).toEqual([BEN, CLARA]);
  });

  it("goes down the rows in the order somebody sees when every saved value changes that order", async () => {
    fields = [phone];
    listing = () => [...withoutPhone(), ...withPhone()];
    showList();
    open(ADA, PHONE);
    for (const value of ["0621 10", "0621 20", "0621 30"]) {
      write(value);
      await press("Tab");
      await answer();
    }

    expect([ADA, BEN, CLARA].map((record) => values(record)?.[PHONE])).toEqual(["0621 10", "0621 20", "0621 30"]);
    expect(document.activeElement).toBe(edit(CLARA, PHONE));
  });

  it("only puts the focus on a field that is not edited in place, and leaves it there after the save", async () => {
    fields = [phone, stage];
    showList();
    open(ADA, PHONE);
    write("0621 10");
    await press("Tab");
    expect(document.activeElement).toBe(edit(ADA, STAGE));

    await answer();
    expect(cell(ADA, PHONE)).toBeNull();
    expect(document.activeElement).toBe(edit(ADA, STAGE));
  });

  it("stays on the last cell and gives the focus back to it once it is saved", async () => {
    showList();
    open(CLARA, CITY);
    write("Berlin");
    await press("Tab");
    expect(document.activeElement).toBe(cell(CLARA, CITY));

    await answer();
    expect(values(CLARA)).toEqual({ [CITY]: "Berlin" });
    expect(document.activeElement).toBe(edit(CLARA, CITY));
  });

  it("leaves the focus where somebody goes from a cell without a change", async () => {
    showList();
    open(ADA, PHONE);
    await settle(() => document.getElementById("elsewhere")?.focus());

    expect(cell(ADA, PHONE)).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("elsewhere"));
  });
});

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

  it.each([
    ["members", "system:assignedTo"],
    ["links", COLLEAGUES],
  ])("stays when it opens a window for %s, until that is closed", async (_title, id) => {
    relationships = [colleagues];
    shownSystemColumns = ["system:assignedTo"];
    showList();
    await settle(() => edit(BEN, id)?.click());
    const input = document.querySelector("[data-window-input]");
    expect(input).not.toBeNull();

    listing = () => [ADA, CLARA];
    await readAgain();

    expect(rows()).toEqual([ADA, BEN, CLARA]);
    expect(document.querySelector("[data-window-input]")).toBe(input);

    await press("Escape");
    expect(document.querySelector("[data-window-input]")).toBeNull();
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

describe("a cell that is open while somebody else changes its record", () => {
  const question = () => document.querySelector('[role="alertdialog"]');
  const reply = async (choice: "keepMine" | "takeCurrent" | "cancel") => {
    await settle(() =>
      [...(question()?.querySelectorAll("button") ?? [])]
        .find(({ textContent }) => textContent?.endsWith(choice))
        ?.click(),
    );
    await settle();
  };
  function somebodyElseWrites(id: string, value: string) {
    const record = stored.get(ADA);
    stored.set(ADA, { version: (record?.version ?? 0) + 1, values: { ...record?.values, [id]: value } });
  }
  const phoneOf = (record: string) => stored.get(record)?.values[PHONE];

  async function meetsAnotherValue() {
    showList();
    open(ADA, PHONE);
    write("0621 mine");
    somebodyElseWrites(PHONE, "0621 theirs");
    await readAgain();
    await press("Enter");
  }

  beforeEach(() => {
    stored.set(ADA, { version: 1, values: { [PHONE]: "0621 before", [CITY]: "Mannheim" } });
  });

  it("shows both values before anything is sent", async () => {
    await meetsAnotherValue();

    expect(question()?.textContent).toContain("0621 mine");
    expect(question()?.textContent).toContain("0621 theirs");
    expect(actions.mutateRecordAction).not.toHaveBeenCalled();
    expect(cell(ADA, PHONE)?.value).toBe("0621 mine");
  });

  it("saves the own value if that is what the person wants, and closes the cell", async () => {
    await meetsAnotherValue();
    await reply("keepMine");
    await answerAll();

    expect(question()).toBeNull();
    expect(actions.mutateRecordAction).toHaveBeenCalledOnce();
    expect(phoneOf(ADA)).toBe("0621 mine");
    expect(cell(ADA, PHONE)).toBeNull();
    expect(document.activeElement).toBe(edit(ADA, PHONE));
  });

  it("takes the value of the other person without sending anything", async () => {
    await meetsAnotherValue();
    await reply("takeCurrent");

    expect(question()).toBeNull();
    expect(actions.mutateRecordAction).not.toHaveBeenCalled();
    expect(edit(ADA, PHONE)?.textContent).toContain("0621 theirs");
    expect(document.activeElement).toBe(edit(ADA, PHONE));
  });

  it("goes back to the text with Cancel and asks again at the next attempt", async () => {
    await meetsAnotherValue();
    await reply("cancel");

    expect(question()).toBeNull();
    expect(cell(ADA, PHONE)?.value).toBe("0621 mine");
    expect(cell(ADA, PHONE)?.readOnly).toBe(false);
    expect(document.activeElement).toBe(cell(ADA, PHONE));

    await press("Enter");
    expect(question()).not.toBeNull();
    expect(actions.mutateRecordAction).not.toHaveBeenCalled();
  });

  it("asks once more when the value changes again while the question is open", async () => {
    await meetsAnotherValue();
    somebodyElseWrites(PHONE, "0621 later");
    await readAgain();
    await reply("keepMine");

    expect(question()?.textContent).toContain("0621 later");
    expect(actions.mutateRecordAction).not.toHaveBeenCalled();

    await reply("keepMine");
    await answerAll();
    expect(phoneOf(ADA)).toBe("0621 mine");
  });

  it("asks after the server has refused a change the list had not read yet", async () => {
    showList();
    open(ADA, PHONE);
    write("0621 mine");
    somebodyElseWrites(PHONE, "0621 theirs");
    await press("Enter");
    expect(question()).toBeNull();
    await answerAll();
    expect(phoneOf(ADA)).toBe("0621 theirs");
    expect(cell(ADA, PHONE)?.value).toBe("0621 mine");

    await press("Enter");
    expect(question()?.textContent).toContain("0621 theirs");
    expect(phoneOf(ADA)).toBe("0621 theirs");
  });

  it("asks in a cell that opens a window as well", async () => {
    fields = [{ ...phone, multiple: true }, city];
    showList();
    await settle(() => edit(ADA, PHONE)?.click());
    write("0621 mine");
    somebodyElseWrites(PHONE, "0621 theirs");
    await readAgain();
    await press("Enter");

    expect(question()?.textContent).toContain("0621 mine");
    expect(question()?.textContent).toContain("0621 theirs");
    expect(actions.mutateRecordAction).not.toHaveBeenCalled();

    await reply("takeCurrent");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(actions.mutateRecordAction).not.toHaveBeenCalled();
  });

  it.each([
    ["another field has changed", CITY, "Berlin"],
    ["the other person has written the same", PHONE, "0621 mine"],
  ])("asks nothing when %s", async (_title, id, value) => {
    showList();
    open(ADA, PHONE);
    write("0621 mine");
    somebodyElseWrites(id, value);
    await readAgain();
    await press("Enter");
    await answerAll();

    expect(question()).toBeNull();
    expect(phoneOf(ADA)).toBe("0621 mine");
  });

  it("asks nothing about the own value when somebody goes back and corrects it", async () => {
    showList();
    open(ADA, PHONE);
    write("0621 1");
    await press("Tab");
    await press("Tab", { shiftKey: true });
    write("0621 10");
    await answer();
    somebodyElseWrites(CITY, "Berlin");
    await readAgain();
    await press("Enter");
    await answerAll();

    expect(question()).toBeNull();
    expect(phoneOf(ADA)).toBe("0621 10");
  });
});
