import type { RecordFieldView } from "@/features/records/record-model.schema";
import type { RecordEditorStore } from "../record-editor.store";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const context = vi.hoisted(() => ({ root: null as unknown }));

vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => context.root }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => true }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../contact-compose-popover", () => ({ ContactComposePopover: () => null }));
vi.mock("../../../actions", () => ({}));
vi.mock("../../../../inbox/actions", () => ({}));

import { AppFormProvider } from "@/components/forms/form-context";
import { TooltipProvider } from "@/components/ui/tooltip";

import { RecordIdentityEditor } from "../record-identity-editor";

const FIELD = { id: "channels", label: "Channels", format: null } as unknown as RecordFieldView;

let root: Root;
let host: HTMLDivElement;
let state: { isLoading: boolean; refreshRequired: boolean; isPermissionReadOnly: boolean };

function editor() {
  return {
    get isLoading() {
      return state.isLoading;
    },
    get refreshRequired() {
      return state.refreshRequired;
    },
    get isPermissionReadOnly() {
      return state.isPermissionReadOnly;
    },
    get isReadOnly() {
      return state.refreshRequired || state.isPermissionReadOnly;
    },
    get isDisabled() {
      return state.isLoading || state.refreshRequired || state.isPermissionReadOnly;
    },
    channelComposeKey: "record:1",
    captureSession: () => () => true,
    form: { id: "1", identities: [{ provider: "mail", value: "person@example.com" }] },
    onChange: vi.fn(),
    presentation: { typeId: "person" },
    record: null,
    rootStore: context.root,
  } as unknown as RecordEditorStore;
}

const change = (next: Partial<typeof state>) =>
  act(() => {
    runInAction(() => Object.assign(state, next));
  });
const search = () => host.querySelector<HTMLInputElement>("[cmdk-input]");
const unlink = () => host.querySelector('[aria-label="EntityChannels.ariaUnlink"]');

function render() {
  const store = editor();
  act(() =>
    root.render(
      <TooltipProvider>
        <AppFormProvider store={store}>
          <RecordIdentityEditor field={FIELD} store={store} />
        </AppFormProvider>
      </TooltipProvider>,
    ),
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  HTMLElement.prototype.scrollIntoView = vi.fn();
  context.root = {
    appMode: "cloud",
    userStore: { user: { id: "actor" }, can: () => false, canAccess: () => false },
    connectedAccountsStore: { ensureLoaded: () => Promise.resolve(), usableSendersFor: () => [] },
    threadComposeStore: {
      isLoading: false,
      hasUnsavedChanges: false,
      captureContext: () => () => true,
      detachNewThread: vi.fn(),
    },
    navigationGuard: { register: vi.fn(), unregister: vi.fn() },
  };
  state = observable({ isLoading: false, refreshRequired: false, isPermissionReadOnly: false });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("the search for a new channel", () => {
  it("keeps the cursor while the record is saved and read again, and takes no letters meanwhile", () => {
    render();
    const field = search();
    act(() => field?.focus());
    expect(document.activeElement).toBe(field);

    for (const phase of [{ isLoading: true }, { isLoading: false, refreshRequired: true }]) {
      change(phase);

      expect(search()).toBe(field);
      expect(field?.disabled).toBe(false);
      expect(field?.readOnly).toBe(true);
      expect(document.activeElement).toBe(field);
      expect(unlink()).toBeNull();
    }

    change({ refreshRequired: false });

    expect(field?.readOnly).toBe(false);
    expect(document.activeElement).toBe(field);
    expect(unlink()).not.toBeNull();
  });

  it("is not there for somebody who may not change the record", () => {
    change({ isPermissionReadOnly: true });
    render();

    expect(search()).toBeNull();
    expect(unlink()).toBeNull();
  });
});
