import type { ReactNode } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type { RecordDto } from "@/features/records/record-model.schema";
import type { RecordEditorContext } from "@/features/records/get-record-editor.interactor";

import { randomUUID } from "node:crypto";
import { observer } from "mobx-react-lite";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCrmPreset, presetId } from "@/features/records/crm-preset";

type Outcome = { ok: true } | { ok: false; message: string | null; aborted: boolean };

const mocks = vi.hoisted(() => ({ mutateRecordAction: vi.fn(), getRecordEditorAction: vi.fn() }));
const current = vi.hoisted(() => ({ root: undefined as unknown }));
const transfers = vi.hoisted(() => [] as { finish: (outcome: Outcome) => void; abort: ReturnType<typeof vi.fn> }[]);

vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../../../actions", () => ({ ...mocks, lookupAddressAction: vi.fn(), verifyAddressAction: vi.fn() }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => current.root }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatNumber: (value: number) => String(value), formatRelativeTime: () => "now" }),
}));
vi.mock("@/i18n/navigation", () => ({ IntlLink: () => null, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({
  getActiveUsersAction: vi.fn(),
}));
vi.mock("@/components/ui/icon-button", async () => {
  const React = await import("react");
  return {
    IconButton: ({ label, onClick }: { label: string; onClick?: () => void }) =>
      React.createElement("button", { "aria-label": label, type: "button", onClick }),
  };
});
vi.mock("@/components/ui/item-actions", async () => {
  const React = await import("react");
  return {
    ItemActions: ({ children }: { children: ReactNode }) => React.createElement(React.Fragment, null, children),
    ItemActionsTrigger: () => null,
    ITEM_ACTIONS_TRIGGER_CLASS: "",
  };
});
vi.mock("@/components/records/record-file-preview", () => ({
  useRecordFilePreview: () => ({ openFiles: vi.fn(), preview: null }),
}));
vi.mock("@/components/records/record-file-upload", () => ({
  startRecordFileUpload: () => Promise.resolve({ ok: true, data: { fileId: "uploaded-1", upload: {} } }),
  renameRecordFile: vi.fn(),
  sendRecordFileBytes: () => {
    const { promise, resolve } = Promise.withResolvers<Outcome>();
    const abort = vi.fn(() => resolve({ ok: false, message: null, aborted: true }));
    transfers.push({ finish: resolve, abort });
    return { done: promise, abort };
  },
}));

import { AppForm } from "@/components/forms/form-context";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { RecordEditorStore } from "../record-editor.store";
import { RecordFileInput } from "../record-file-input";

const companyId = randomUUID();
const id = (key: string) => presetId(companyId, key);
const filesId = "22222222-2222-4222-8222-222222222222";
const model = createCrmPreset(companyId);

function context(): RecordEditorContext {
  const name = model.fields.find((field) => field.id === id("deal.name"));
  if (!name) throw new Error("The preset has no deal name");
  const documents = { ...name, id: filesId, label: "Documents", valueType: "file" as const, multiple: true };
  return {
    model: { ...model, fields: [...model.fields, { ...documents, required: false }] },
    linkColors: {},
    linkIcons: {},
    linkLabels: {},
    typeId: id("deal"),
    permittedActions: ["create", "readAll", "update", "delete"],
    canManageSchema: true,
  };
}

const saved: RecordDto = {
  ref: { typeId: id("deal"), recordId: "11111111-1111-4111-8111-111111111111" },
  version: 1,
  schemaRevision: 1,
  createdAt: "2026-09-28T00:00:00.000Z",
  updatedAt: "2026-09-28T00:00:00.000Z",
  fields: [{ fieldId: id("deal.name"), result: { state: "value", value: { kind: "text", value: "Deal 1" } } }],
  assignedUserIds: [],
  assignedUsers: [],
  memberUsers: [],
  relationships: [],
};

const Drawer = observer(function Drawer({ store, details }: { store: RecordEditorStore; details: boolean }) {
  const field = store.fields.find((entry) => entry.id === filesId);
  if (!store.isOpen || !field) return null;
  return createElement(
    AppForm,
    { store: store as never } as Parameters<typeof AppForm>[0],
    details ? createElement(RecordFileInput, { field, id: `values.${filesId}`, label: "Documents" }) : null,
    createElement(UnsavedChangesBar, { creating: !store.record, store: store as never }),
  );
});

let host: HTMLDivElement;
let page: Root;
let navigationGuard: NavigationGuardController;

async function flush() {
  await act(async () => {
    for (let round = 0; round < 20; round += 1) await Promise.resolve();
  });
}

function show(store: RecordEditorStore, details = true) {
  act(() => page.render(createElement(Drawer, { store, details })));
}

async function openWithUpload(record: RecordDto | null, onItsPage = false) {
  const onSaved = vi.fn().mockResolvedValue(undefined);
  const store = new RecordEditorStore(current.root as RootStore, context(), onSaved, onItsPage);
  store.edit(context(), record);
  if (!record) store.onChange(`values.${id("deal.name")}`, "Acme contract");
  show(store);
  const picker = host.querySelector<HTMLInputElement>('input[type="file"]');
  if (!picker) throw new Error("The file picker is missing");
  Object.defineProperty(picker, "files", { value: [new File(["%PDF"], "contract.pdf", { type: "application/pdf" })] });
  act(() => void picker.dispatchEvent(new Event("change", { bubbles: true })));
  await flush();
  expect(transfers).toHaveLength(1);
  return store;
}

function pressSave() {
  const press = { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true };
  act(() => void host.querySelector("form")?.dispatchEvent(new KeyboardEvent("keydown", press)));
}

function sentFiles() {
  return mocks.mutateRecordAction.mock.calls.map(
    ([input]) =>
      (input.mutation.fields as { fieldId: string; value: unknown }[]).find(({ fieldId }) => fieldId === filesId)
        ?.value,
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  mocks.mutateRecordAction.mockResolvedValue({
    ok: true,
    data: { status: "completed", refs: [saved.ref], schemaRevision: 1 },
  });
  transfers.length = 0;
  navigationGuard = new NavigationGuardController();
  current.root = {
    navigationGuard,
    subscriptionStore: { subscription: { plan: "pro", onFreePlan: false } },
    userStore: { user: { id: "viewer", firstName: "Max", lastName: "Bergmann" }, can: () => true },
  };
  host = document.createElement("div");
  document.body.append(host);
  page = createRoot(host);
});

afterEach(() => {
  act(() => page.unmount());
  document.body.innerHTML = "";
});

describe("a record whose file is still uploading", () => {
  it("is sent once, with its file, when Save is pressed twice on the keyboard", async () => {
    const store = await openWithUpload(null);

    pressSave();
    pressSave();
    await flush();
    expect(mocks.mutateRecordAction).not.toHaveBeenCalled();
    expect(host.textContent).toContain("contract.pdf");

    transfers[0].finish({ ok: true });
    await flush();

    expect(sentFiles()).toEqual([{ kind: "file", value: ["uploaded-1"] }]);
    expect(store.isOpen).toBe(false);
  });

  it("still shows the file on its page after it has been saved and read again", async () => {
    mocks.getRecordEditorAction.mockImplementation(() => {
      const fields = mocks.mutateRecordAction.mock.calls[0][0].mutation.fields as { fieldId: string; value: unknown }[];
      const stored = fields.map(({ fieldId, value }) => ({ fieldId, result: { state: "value", value } }));
      return Promise.resolve({ ok: true, data: { ...context(), record: { ...saved, version: 2, fields: stored } } });
    });
    const store = await openWithUpload(saved, true);

    pressSave();
    transfers[0].finish({ ok: true });
    await flush();

    expect(store.record?.version).toBe(2);
    expect(store.hasUnsavedChanges).toBe(false);
    expect(host.textContent).toContain("contract.pdf");
  });

  it("is saved without a file that is cancelled while Save waits for it", async () => {
    const store = await openWithUpload(null);

    pressSave();
    act(() => host.querySelector<HTMLElement>('[aria-label="RecordModel.fileCancelUpload"]')?.click());
    await flush();

    expect(transfers[0].abort).toHaveBeenCalledOnce();
    expect(sentFiles()).toEqual([null]);
    expect(store.isOpen).toBe(false);
  });

  it("stays open and says why when the upload fails, and is saved without the file on the next Save", async () => {
    const store = await openWithUpload(null);

    pressSave();
    transfers[0].finish({ ok: false, message: "Too large", aborted: false });
    await flush();
    expect(mocks.mutateRecordAction).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Too large");

    pressSave();
    await flush();
    expect(sentFiles()).toEqual([null]);
    expect(store.isOpen).toBe(false);
  });

  it("asks before it closes, and stops the upload only then", async () => {
    const store = await openWithUpload(saved);

    act(() => void navigationGuard.tryNavigate(store.close));
    expect(navigationGuard.isPending).toBe(true);
    expect(store.isOpen).toBe(true);
    expect(transfers[0].abort).not.toHaveBeenCalled();

    act(() => navigationGuard.confirm());
    expect(store.isOpen).toBe(false);
    expect(transfers[0].abort).toHaveBeenCalledOnce();
  });

  it("goes on uploading while another tab of the drawer is shown", async () => {
    const store = await openWithUpload(saved);

    show(store, false);
    expect(host.textContent).not.toContain("contract.pdf");
    transfers[0].finish({ ok: true });
    await flush();
    show(store);

    expect(transfers[0].abort).not.toHaveBeenCalled();
    expect(store.form.values[filesId]).toEqual(["uploaded-1"]);
    expect(host.textContent).toContain("contract.pdf");
  });
});
