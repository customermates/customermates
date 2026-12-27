import type { RootStore } from "@/core/stores/root.store";
import type { RecordFieldView, RecordScalar } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const people = vi.hoisted(() => ({
  ada: { id: "20000000-0000-4000-8000-000000000001", firstName: "Ada", lastName: "Lovelace" },
  grace: { id: "20000000-0000-4000-8000-000000000002", firstName: "Grace", lastName: "Hopper" },
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({}));
vi.mock("../../../actions", () => ({}));
vi.mock("@/components/forms/form-autocomplete-avatar", () => ({
  FormAutocompleteAvatar: ({ onSelectionDataChange }: { onSelectionDataChange?: (items: unknown[]) => void }) => (
    <button
      data-choose
      type="button"
      onClick={() => onSelectionDataChange?.([{ key: people.grace.id, data: people.grace }])}
    />
  ),
}));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ userStore: { user: null } }) }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formattingLocale: "en", formatFileSize: String, formatNumber: String }),
}));
vi.mock("../record-file-input", () => ({ RecordFileInput: () => null }));

import { RecordChangedValueDialog } from "../record-changed-value-dialog";
import { RecordFieldValueEditor } from "../record-field-value-editor";
import { RecordFieldValueStore } from "../record-field-value.store";

const FIELD_ID = "10000000-0000-4000-8000-000000000001";
const OLD_FILE = "30000000-0000-4000-8000-000000000001";
const NEW_FILE = "30000000-0000-4000-8000-000000000002";

let root: Root;

function field(valueType: RecordFieldView["valueType"]): RecordFieldView {
  return {
    id: FIELD_ID,
    typeId: "10000000-0000-4000-8000-000000000002",
    label: "Contact",
    valueType,
    multiple: valueType === "file",
    behavior: { kind: "input" },
    required: false,
    archived: false,
    publishedSummary: false,
    options: [],
    position: 0,
  };
}

function editorBesideAnotherValue(valueType: RecordFieldView["valueType"], theirs: RecordScalar) {
  const row = {
    fields: [{ fieldId: FIELD_ID, result: { state: "value", value: theirs } }],
    memberUsers: [{ ...people.ada, avatarUrl: null }],
    files: [{ id: OLD_FILE, name: "offer.pdf", mimeType: "application/pdf", size: 10 }],
  } as unknown as RecordRow;
  const store = new RecordFieldValueStore(
    { localeStore: { getTranslation: (key: string) => key } } as unknown as RootStore,
    field(valueType),
    undefined,
    vi.fn(),
    vi.fn(),
    () => row,
  );
  act(() =>
    root.render(
      <>
        <RecordFieldValueEditor label={null} store={store} onCancel={vi.fn()} />

        <RecordChangedValueDialog store={store} />
      </>,
    ),
  );
  return store;
}

async function question(store: RecordFieldValueStore, mine: unknown) {
  await act(async () => {
    store.onChange("value", mine);
    void store.apply(false);
    await Promise.resolve();
  });
  return document.querySelector('[role="alertdialog"]')?.textContent;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe("the question which of two values stays", () => {
  it("names the person who was just chosen and the one who stands there", async () => {
    const store = editorBesideAnotherValue("member", { kind: "member", value: people.ada.id });
    act(() => document.querySelector<HTMLElement>("[data-choose]")?.click());

    const text = await question(store, people.grace.id);

    expect(text).toContain("Grace Hopper");
    expect(text).toContain("Ada Lovelace");
  });

  it("names the file that was just uploaded and the one that lies there", async () => {
    const store = editorBesideAnotherValue("file", { kind: "file", value: [OLD_FILE] });
    act(() => store.uploads.keep({ id: NEW_FILE, name: "contract.pdf", mimeType: "application/pdf", size: 20 }));

    const text = await question(store, [NEW_FILE]);

    expect(text).toContain("contract.pdf");
    expect(text).toContain("offer.pdf");
  });
});
