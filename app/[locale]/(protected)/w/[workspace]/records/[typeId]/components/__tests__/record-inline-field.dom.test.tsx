import type { RecordFieldView } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";
import type { RecordsStore } from "../records.store";
import type { RecordFieldSaveOutcome } from "../record-field-value.store";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const screen = vi.hoisted(() => ({ wide: false }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ localeStore: { locale: "en" }, userStore: { user: null } }),
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    dateFormatMap: { descriptiveLong: String },
    dateTimeFormatMap: { descriptiveLong: String },
    formattingLocale: "en-US",
    resolvedFormattingLanguageTag: "en-US",
    use12Hour: false,
  }),
}));
vi.mock("@/hooks/use-media-query", async (original) => ({
  ...(await original<object>()),
  useIsWiderThan: () => screen.wide,
}));
vi.mock("@/components/forms/form-footer-actions", () => ({ FormFooterActions: () => null }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({
  getActiveUsersAction: vi.fn(),
}));
vi.mock("../../../actions", () => ({ checkAddressAction: vi.fn() }));
vi.mock("@/hooks/use-media-query", async (original) => ({
  ...(await original<object>()),
  useIsWiderThan: () => true,
}));

import { RecordInlineField } from "../record-inline-field";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

const RECORD = "10000000-0000-4000-8000-000000000001";
const NEXT_RECORD = "10000000-0000-4000-8000-000000000005";
const TYPE = "10000000-0000-4000-8000-000000000002";
const REMARKS = "10000000-0000-4000-8000-000000000003";
const REFERENCE = "10000000-0000-4000-8000-000000000004";

function textField(id: string, label: string): RecordFieldView {
  return {
    id,
    typeId: TYPE,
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

let root: Root;
let elsewhere: HTMLInputElement;
let answerSave: (outcome: RecordFieldSaveOutcome) => void;
const updateRecordField = vi.fn();
const scrollIntoView = vi.fn();

function List({
  fields,
  rows,
  board = false,
  values = [],
  files = [],
}: {
  fields: RecordFieldView[];
  rows: string[];
  board?: boolean;
  values?: RecordRow["fields"];
  files?: RecordRow["files"];
}) {
  const items = rows.map(
    (id) =>
      ({
        id,
        ref: { typeId: TYPE, recordId: id },
        version: 1,
        fields: values,
        files,
        memberUsers: [],
      }) as unknown as RecordRow,
  );
  const records = {
    items,
    selectedIds: new Set<string>(),
    isItemSelectable: () => true,
    type: { primaryFieldId: TYPE },
    rootStore: { localeStore: { getTranslation: (key: string) => key } },
    keepRow: () => () => undefined,
    rowChangedByOthers: () => null,
    updateRecordField,
  } as unknown as RecordsStore;
  if (board) {
    return (
      <div data-slot="kanban-root">
        {items.map((record) =>
          fields.map((field) => (
            <RecordInlineField key={record.id + field.id} field={field} record={record} records={records}>
              {field.label}
            </RecordInlineField>
          )),
        )}
      </div>
    );
  }
  return (
    <table data-slot="table">
      <tbody>
        {items.map((record) => (
          <tr key={record.id} data-row-id={record.id}>
            {fields.map((field) => (
              <td key={field.id}>
                <RecordInlineField field={field} record={record} records={records}>
                  {field.label}
                </RecordInlineField>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const cell = (id: string) => document.querySelector<HTMLTextAreaElement>(`[data-in-place-editor="${id}"] textarea`);
const edit = (id: string) => document.querySelector<HTMLButtonElement>(`[data-inline-edit="${id}"]`);
const nextFrame = () => act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

function type(input: HTMLTextAreaElement | null, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
  input?.dispatchEvent(new Event("input", { bubbles: true }));
}

function writeRemarks() {
  act(() => edit(REMARKS)?.click());
  act(() => type(cell(REMARKS), "Call back on Monday"));
}

function press(key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    document.activeElement?.dispatchEvent(event);
  });
  return event;
}

async function finishSaving() {
  await act(async () => {
    answerSave({ saved: true });
    await Promise.resolve();
  });
  await nextFrame();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
  updateRecordField.mockReset().mockImplementation(
    () =>
      new Promise<RecordFieldSaveOutcome>((resolve) => {
        answerSave = resolve;
      }),
  );
  const host = document.createElement("div");
  elsewhere = document.createElement("input");
  document.body.append(host, elsewhere);
  root = createRoot(host);
  act(() =>
    root.render(<List fields={[textField(REMARKS, "Remarks"), textField(REFERENCE, "Reference")]} rows={[RECORD]} />),
  );
  writeRemarks();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("a list cell that is being edited", () => {
  it.each([
    ["is written into", textField(REFERENCE, "Reference")],
    ["opens a list", { ...textField(REFERENCE, "Reference"), valueType: "select" as const }],
  ])("brings the next cell into view with Tab when it %s", (_title, next) => {
    act(() => root.render(<List fields={[textField(REMARKS, "Remarks"), next]} rows={[RECORD]} />));
    scrollIntoView.mockClear();
    press("Tab");

    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest", inline: "nearest" });
    const [revealed] = scrollIntoView.mock.contexts;
    expect(revealed).toBe(document.activeElement?.closest("td"));
    expect(document.activeElement).toBe(cell(REFERENCE) ?? edit(REFERENCE));
  });

  it("brings the next field of a card into view with Tab", () => {
    const fields = [textField(REMARKS, "Remarks"), textField(REFERENCE, "Reference")];
    act(() => root.render(<List board fields={fields} rows={[RECORD]} />));
    writeRemarks();
    scrollIntoView.mockClear();
    press("Tab");

    expect(document.activeElement).toBe(cell(REFERENCE));
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest", inline: "nearest" });
    expect(scrollIntoView.mock.contexts).toEqual([cell(REFERENCE)]);
  });

  it("goes on to the next cell with Tab while the value is being saved", async () => {
    press("Tab");
    expect(updateRecordField).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: RECORD }),
      REMARKS,
      { kind: "text", value: "Call back on Monday" },
      expect.any(Function),
    );
    expect(cell(REFERENCE)).not.toBeNull();
    expect(document.activeElement).toBe(cell(REFERENCE));

    await finishSaving();

    expect(cell(REMARKS)).toBeNull();
    expect(document.activeElement).toBe(cell(REFERENCE));
  });

  it("goes on to the next row of a list in a sheet when the saved value takes its own row out of the list", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const showInSheet = (...rows: string[]) =>
      act(() =>
        root.render(
          <Sheet open>
            <SheetContent aria-describedby={undefined}>
              <SheetTitle>Without remarks</SheetTitle>

              <List fields={[textField(REMARKS, "Remarks")]} rows={rows} />
            </SheetContent>
          </Sheet>,
        ),
      );
    showInSheet(RECORD, NEXT_RECORD);
    writeRemarks();
    press("Tab");

    showInSheet(NEXT_RECORD);
    await finishSaving();

    expect(cell(REMARKS)).not.toBeNull();
    expect(document.activeElement).toBe(cell(REMARKS));
  });

  it("leaves the focus in a field somebody has gone on to while the value is saved", async () => {
    press("Tab");
    act(() => elsewhere.focus());

    await finishSaving();

    expect(cell(REMARKS)).toBeNull();
    expect(cell(REFERENCE)).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("leaves the focus in a record somebody opens while the value is saved", async () => {
    press("Tab");
    const drawer = document.createElement("div");
    drawer.dataset.overlaySurface = "drawer";
    drawer.tabIndex = -1;
    document.body.append(drawer);
    act(() => drawer.focus());

    await finishSaving();

    expect(cell(REMARKS)).toBeNull();
    expect(cell(REFERENCE)).toBeNull();
    expect(document.activeElement).toBe(drawer);
  });

  it("keeps the cursor while the value is saved with Enter and then stays on the cell", async () => {
    press("Enter");

    expect(cell(REMARKS)?.disabled).toBe(false);
    expect(cell(REMARKS)?.readOnly).toBe(true);
    expect(document.activeElement).toBe(cell(REMARKS));

    await finishSaving();

    expect(cell(REMARKS)).toBeNull();
    expect(document.activeElement).toBe(edit(REMARKS));
  });

  describe("and the next one opens a window", () => {
    const options = ["Alpha", "Beta", "Gamma"].map((label) => ({
      id: label,
      label,
      color: "secondary" as const,
      attributes: [],
    }));
    const choice = { ...textField(REFERENCE, "Reference"), valueType: "select" as const, options };
    const names = { ...textField(REFERENCE, "Reference"), multiple: true };
    const goOnTo = (next: RecordFieldView) => {
      act(() => root.render(<List fields={[textField(REMARKS, "Remarks"), next]} rows={[RECORD]} />));
      press("Tab");
      expect(document.activeElement).toBe(edit(REFERENCE));
    };

    it.each([
      ["a letter is typed", "a", {}],
      ["a letter is typed with AltGr", "ł", { ctrlKey: true, altKey: true, modifierAltGraph: true }],
    ])("puts the cursor into the field of the window as soon as %s", async (_title, key, modifiers) => {
      goOnTo(names);
      press(key, modifiers);

      const field = document.activeElement;
      expect(field?.matches("input, textarea")).toBe(true);
      expect(field?.closest('[role="dialog"]')).not.toBeNull();
      await finishSaving();
      expect(document.activeElement).toBe(field);
    });

    it("goes to the option that begins with the letters", async () => {
      goOnTo(choice);
      press("g");
      await nextFrame();

      expect(document.activeElement?.getAttribute("role")).toBe("menuitemradio");
      expect(document.activeElement?.textContent).toBe("Gamma");
    });

    it("keeps cursor and letters on the cell while the chosen option is saved and opens nothing until then", async () => {
      goOnTo(choice);
      await finishSaving();
      press("g");
      await nextFrame();
      press("Enter");
      await nextFrame();

      expect(updateRecordField).toHaveBeenLastCalledWith(expect.objectContaining({ id: RECORD }), REFERENCE, {
        kind: "select",
        value: "Gamma",
      });
      expect(document.activeElement).toBe(edit(REFERENCE));
      expect(edit(REFERENCE)?.getAttribute("aria-busy")).toBe("true");
      press("Enter");
      expect(press("a").defaultPrevented).toBe(true);
      expect(press("k", { ctrlKey: true }).defaultPrevented).toBe(false);
      expect(document.querySelector('[role="menu"]')).toBeNull();

      await finishSaving();
      expect(document.activeElement).toBe(edit(REFERENCE));
      expect(edit(REFERENCE)?.hasAttribute("aria-busy")).toBe(false);
      press("a");
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    });

    it.each([
      ["a key that writes nothing", "F2", {}],
      ["a shortcut", "k", { ctrlKey: true }],
    ])("stays closed for %s", (_title, key, modifiers) => {
      goOnTo(names);
      press(key, modifiers);

      expect(document.activeElement).toBe(edit(REFERENCE));
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  it.each(["Enter", "Escape"])("closes only the next cell when %s follows Tab during the save", async (key) => {
    press("Tab");
    press(key);
    expect(cell(REMARKS)?.value).toBe("Call back on Monday");
    expect(cell(REFERENCE)).toBeNull();
    expect(document.activeElement).toBe(edit(REFERENCE));

    await finishSaving();

    expect(updateRecordField).toHaveBeenCalledOnce();
    expect(cell(REMARKS)).toBeNull();
    expect(document.activeElement).toBe(edit(REFERENCE));
  });
});

const FIELD = "10000000-0000-4000-8000-000000000006";
const ADDRESS = {
  street: "Harbour Road 5",
  city: "Harbourview",
  postalCode: "68259",
  countryCode: "DE",
  verification: { status: "unverified" },
};

const overlay = () =>
  document.querySelector<HTMLElement>('[data-slot="popover-content"], [data-slot="drawer-content"]');

async function settle(run: () => void) {
  await act(async () => {
    run();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function showField(valueType: RecordFieldView["valueType"], value?: unknown, files?: RecordRow["files"]) {
  const field = { ...textField(FIELD, "Shown field"), valueType } as RecordFieldView;
  const values = (value ? [{ fieldId: FIELD, result: { state: "value", value } }] : []) as RecordRow["fields"];
  await settle(() => root.render(<List fields={[field]} files={files} rows={[RECORD]} values={values} />));
}

describe.each([
  { name: "beside its cell", wide: true },
  { name: "in the drawer of a phone", wide: false },
])("a value that opens $name", ({ wide }) => {
  beforeEach(() => {
    screen.wide = wide;
    document.head.replaceChildren();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  async function openWithKeyboard() {
    act(() => edit(FIELD)?.focus());
    await settle(() => edit(FIELD)?.click());
    expect(overlay()).not.toBeNull();
  }

  async function expectFocusBackOnEscape() {
    await settle(() => press("Escape"));
    expect(overlay()).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(edit(FIELD)));
  }

  it.each([
    { valueType: "date", value: { kind: "date", value: "2026-03-05" } },
    { valueType: "dateTime", value: { kind: "dateTime", value: "2026-03-05T12:00:00Z" } },
    { valueType: "dateRange", value: { kind: "range", start: "2026-03-05", end: "2026-03-10" } },
  ] as const)("starts on the chosen day of a $valueType", async ({ valueType, value }) => {
    await showField(valueType, value);
    await openWithKeyboard();
    expect(document.activeElement?.getAttribute("data-day")).toBe("2026-03-05");
    await expectFocusBackOnEscape();
  });

  it("starts on today while no day is chosen", async () => {
    await showField("date");
    await openWithKeyboard();
    expect(document.activeElement?.closest('[data-today="true"]')).not.toBeNull();
    await expectFocusBackOnEscape();
  });

  it.each([
    { valueType: "file", value: undefined },
    { valueType: "address", value: { kind: "address", value: ADDRESS } },
  ] as const)("takes the keyboard for a $valueType, which has no field to write in", async ({ valueType, value }) => {
    await showField(valueType, value);
    await openWithKeyboard();
    expect(document.activeElement).toBe(overlay());
    await expectFocusBackOnEscape();
  });

  it("keeps the links to its files beside the button that edits them", async () => {
    await showField("file", { kind: "file", value: [RECORD] });
    const link = document.createElement("a");
    link.href = "#file";
    const surface = document.querySelector<HTMLElement>("[data-edit-surface]");
    surface?.firstElementChild?.append(link);

    expect(edit(FIELD)?.contains(link)).toBe(false);
    await settle(() => link.click());
    expect(overlay()).toBeNull();
    await settle(() => surface?.click());
    expect(overlay()).not.toBeNull();
    await expectFocusBackOnEscape();
  });
});
