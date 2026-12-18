import type { RootStore } from "@/core/stores/root.store";
import type { ConnectedAccountDto } from "@/ee/messaging/messaging.schema";
import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { observer } from "mobx-react-lite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectedAccountStatus, MessagingProvider } from "@/generated/prisma";
import { defaultEmailSettings } from "@/ee/messaging/email-settings";

vi.mock("../../channels/actions", () => ({
  setConnectedAccountSignatureAction: vi.fn(),
}));

vi.mock("@/components/modal/use-navigation-guard", () => ({
  useNavigationGuard: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/components/editor/email-markdown-editor", () => ({
  EmailMarkdownEditor: ({ id, onChange, value }: { id: string; onChange: (value: string) => void; value: string }) =>
    createElement("textarea", {
      id,
      value,
      onChange: (event: { currentTarget: { value: string } }) => onChange(event.currentTarget.value),
    }),
}));

vi.mock("@/features/messaging/email-frame", () => ({
  EmailFrame: ({ html }: { html: string }) => createElement("div", { "data-email-preview": html }),
}));

vi.mock("@/ee/messaging/outbound/email-signature", () => ({
  composeEmailBodies: () => ({ html: "<p>Preview</p>", text: "Preview" }),
}));

vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    formatNumber: String,
    formatNumberForEditing: (value?: number) => (value == null ? "" : String(value)),
    parseNumber: (value: string) => (value.trim() ? Number(value) : undefined),
  }),
}));

import { AccountSignature } from "../account-signature";
import { AccountSignatureStore } from "../account-signature.store";

const ACCOUNT_A = "03f07663-3ddb-4b33-bf31-6b00f25a5194";
const ACCOUNT_B = "b7f2c558-d461-490e-8b9b-af1089a52643";

const roots = new Set<Root>();

function account(id: string, signature: string): ConnectedAccountDto {
  const emailSettings = defaultEmailSettings();
  emailSettings.signature.enabled = true;
  return {
    id,
    displayName: "Inbox",
    provider: MessagingProvider.google,
    status: ConnectedAccountStatus.ok,
    syncing: false,
    shared: false,
    hasMessaging: true,
    hasCalendar: false,
    signature,
    emailSettings,
    signatureHtml: null,
    emailAddress: "inbox@example.com",
    isOwner: true,
    folders: [],
    selectedFolderIds: [],
    foldersSyncedAt: null,
    linkedinProducts: [],
    owner: { userId: "3d788d03-eb75-4d99-89cc-bc13c7850e4b", firstName: "Ava", lastName: "Miller", avatarUrl: null },
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
    lastSyncedAt: null,
  };
}

function signatureStore() {
  const rootStore = {
    localeStore: { getTranslation: (key: string) => key },
    userStore: { can: () => true },
  };
  return new AccountSignatureStore(rootStore as unknown as RootStore);
}

const DirtyMarker = observer(({ store }: { store: AccountSignatureStore }) =>
  createElement("output", { id: "dirty" }, String(store.hasUnsavedChanges)),
);

function render(root: Root, store: AccountSignatureStore, current: ConnectedAccountDto) {
  act(() =>
    root.render(
      createElement(
        "div",
        null,
        createElement(DirtyMarker, { store }),
        createElement(AccountSignature, { account: current, store }),
      ),
    ),
  );
}

function setup() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.add(root);
  return { container, root };
}

function signatureField(container: HTMLElement): HTMLTextAreaElement {
  const element = container.querySelector<HTMLTextAreaElement>("#signature");
  if (!element) throw new Error("Expected the signature editor");
  return element;
}

function type(element: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.bind(element);
  if (!setter) throw new Error("Expected the textarea value setter");
  act(() => {
    setter(value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function renderPhaseUpdateWarnings(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.calls.filter((args: unknown[]) => String(args[0]).includes("Cannot update a component"));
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
});

afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots.clear();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AccountSignature store initialisation", () => {
  it("keeps an unsaved draft when the same account is refreshed", () => {
    const store = signatureStore();
    const { container, root } = setup();
    render(root, store, account(ACCOUNT_A, "Saved A"));
    expect(signatureField(container).value).toBe("Saved A");

    type(signatureField(container), "Draft A");
    render(root, store, { ...account(ACCOUNT_A, "Refreshed A"), shared: true });

    expect(signatureField(container).value).toBe("Draft A");
    expect(store.accountId).toBe(ACCOUNT_A);
    expect(store.hasUnsavedChanges).toBe(true);
    expect(container.querySelector("#dirty")?.textContent).toBe("true");
  });

  it("loads the other account's signature when the account changes", () => {
    const store = signatureStore();
    const { container, root } = setup();
    render(root, store, account(ACCOUNT_A, "Saved A"));
    type(signatureField(container), "Draft A");

    render(root, store, account(ACCOUNT_B, "Saved B"));

    expect(signatureField(container).value).toBe("Saved B");
    expect(store.accountId).toBe(ACCOUNT_B);
    expect(store.hasUnsavedChanges).toBe(false);
    expect(container.querySelector("#dirty")?.textContent).toBe("false");
  });

  it("initialises a shared store without updating other observers during render", () => {
    const error = vi.spyOn(console, "error");
    const store = signatureStore();
    const { container, root } = setup();
    render(root, store, account(ACCOUNT_A, "Saved A"));
    type(signatureField(container), "Draft A");
    expect(container.querySelector("#dirty")?.textContent).toBe("true");

    act(() =>
      root.render(
        createElement(
          "div",
          null,
          createElement(DirtyMarker, { store }),
          createElement(AccountSignature, { key: ACCOUNT_B, account: account(ACCOUNT_B, "Saved B"), store }),
        ),
      ),
    );

    expect(signatureField(container).value).toBe("Saved B");
    expect(container.querySelector("#dirty")?.textContent).toBe("false");
    expect(renderPhaseUpdateWarnings(error)).toEqual([]);
  });
});
