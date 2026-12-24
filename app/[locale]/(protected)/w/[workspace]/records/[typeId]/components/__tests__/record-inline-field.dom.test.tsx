import type { RecordFieldView } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";
import type { RecordFieldSaveOutcome } from "../record-field-value-editor";
import type { RecordsStore } from "../records.store";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({}) }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({
  getActiveUsersAction: vi.fn(),
}));
vi.mock("../../../actions", () => ({ getRecordChoicesAction: vi.fn() }));

import { RecordInlineField } from "../record-inline-field";

const RECORD = "10000000-0000-4000-8000-000000000001";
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

const cell = (id: string) => document.querySelector<HTMLTextAreaElement>(`[data-in-place-editor="${id}"] textarea`);
const edit = (id: string) => document.querySelector<HTMLButtonElement>(`[data-inline-edit="${id}"]`);
const nextFrame = () => act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

function type(input: HTMLTextAreaElement | null, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, value);
  input?.dispatchEvent(new Event("input", { bubbles: true }));
}

function press(key: string) {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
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
  updateRecordField.mockReset().mockImplementation(
    () =>
      new Promise<RecordFieldSaveOutcome>((resolve) => {
        answerSave = resolve;
      }),
  );
  const record = {
    id: RECORD,
    ref: { typeId: TYPE, recordId: RECORD },
    version: 1,
    fields: [],
    files: [],
    memberUsers: [],
  } as unknown as RecordRow;
  const records = {
    items: [record],
    selectedIds: new Set<string>(),
    isItemSelectable: () => true,
    type: { primaryFieldId: TYPE },
    rootStore: { localeStore: { getTranslation: (key: string) => key } },
    updateRecordField,
  } as unknown as RecordsStore;
  const host = document.createElement("div");
  elsewhere = document.createElement("input");
  document.body.append(host, elsewhere);
  root = createRoot(host);
  act(() =>
    root.render(
      <table data-slot="table">
        <tbody>
          <tr data-row-id={RECORD}>
            {[textField(REMARKS, "Remarks"), textField(REFERENCE, "Reference")].map((field) => (
              <td key={field.id}>
                <RecordInlineField field={field} record={record} records={records}>
                  {field.label}
                </RecordInlineField>
              </td>
            ))}
          </tr>
        </tbody>
      </table>,
    ),
  );
  act(() => edit(REMARKS)?.click());
  act(() => type(cell(REMARKS), "Call back on Monday"));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("a list cell that is being edited", () => {
  it("goes on to the next cell with Tab once the value is saved", async () => {
    press("Tab");
    expect(updateRecordField).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: RECORD }), REMARKS, {
      kind: "text",
      value: "Call back on Monday",
    });

    await finishSaving();

    expect(cell(REMARKS)).toBeNull();
    expect(document.activeElement).toBe(cell(REFERENCE));
    expect(cell(REFERENCE)).not.toBeNull();
  });

  it("leaves the focus in a field somebody has gone on to while the value is saved", async () => {
    press("Tab");
    act(() => elsewhere.focus());

    await finishSaving();

    expect(cell(REMARKS)).toBeNull();
    expect(cell(REFERENCE)).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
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

  it.each(["Enter", "Escape"])("still goes on to the next cell when %s follows Tab during the save", async (key) => {
    press("Tab");
    press(key);
    expect(cell(REMARKS)).not.toBeNull();

    await finishSaving();

    expect(updateRecordField).toHaveBeenCalledOnce();
    expect(cell(REMARKS)).toBeNull();
    expect(cell(REFERENCE)).not.toBeNull();
    expect(document.activeElement).toBe(cell(REFERENCE));
  });
});
