import type { Root } from "react-dom/client";
import type { RootStore } from "@/core/stores/root.store";
import type { RecordConfirmationSettings } from "@/features/record-confirmation/record-confirmation.schema";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: null as unknown, push: vi.fn() }));
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn() }));
const passkeyActions = vi.hoisted(() => ({
  startPasskeyConfirmationAction: vi.fn(),
  finishPasskeyConfirmationAction: vi.fn(),
}));
const settingActions = vi.hoisted(() => ({
  addRecordConfirmationRuleAction: vi.fn(),
  removeRecordConfirmationRuleAction: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/core/observability/browser", () => ({ captureException: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: harness.push }) }));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  startAuthentication: browser.startAuthentication,
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(account)/actions", () => passkeyActions);
vi.mock("../../../actions", () => settingActions);
vi.mock("../record-confirmation-modal", () => ({ RecordConfirmationModal: () => null }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));

import { PasskeyConfirmationDialog } from "@/app/components/passkeys/passkey-confirmation-dialog";
import { PasskeyConfirmationStore } from "@/app/components/passkeys/passkey-confirmation.store";
import { DeleteConfirmationModal } from "@/components/modal/delete-confirmation-modal";
import { DeleteConfirmationModalStore } from "@/components/modal/delete-confirmation-modal.store";

import { RecordConfirmationSetting } from "../record-confirmation-setting";

const RULE = {
  id: "00000000-0000-4000-8000-000000000001",
  typeId: "00000000-0000-4000-8000-000000000002",
  fieldId: "00000000-0000-4000-8000-000000000003",
  optionId: "won",
};
const SETTINGS: RecordConfirmationSettings = {
  rules: [RULE],
  lists: [
    {
      id: RULE.typeId,
      label: "Deals",
      fields: [
        {
          id: RULE.fieldId,
          label: "Stage",
          multiple: false,
          archived: false,
          options: [{ id: RULE.optionId, label: "Won", color: "success" }],
        },
      ],
    },
  ],
};
const ASKS = { ok: false, error: { errors: ["asks for a passkey"] }, code: "recordConfirmationRequired" };
const REMOVED = { ok: true, data: RULE.id };

const settingWith = (initial: RecordConfirmationSettings) =>
  createElement(
    "div",
    null,
    createElement(RecordConfirmationSetting, { editable: true, initial }),
    createElement(DeleteConfirmationModal),
    createElement(PasskeyConfirmationDialog),
  );

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.resetAllMocks();
  browser.startAuthentication.mockResolvedValue({ id: "credential" });
  passkeyActions.startPasskeyConfirmationAction.mockResolvedValue({ ok: true, data: { challenge: "challenge" } });
  passkeyActions.finishPasskeyConfirmationAction.mockResolvedValue({ ok: true, data: true });

  const rootStore = {
    registerModalStore: vi.fn(),
    unregisterModalStore: vi.fn(),
    navigationGuard: { register: vi.fn(), unregister: vi.fn(), tryNavigate: (go: () => void) => go() },
    userStore: { user: null, can: () => true },
    localeStore: { getTranslation: (key: string) => key },
  };
  Object.assign(rootStore, {
    deleteConfirmationModalStore: new DeleteConfirmationModalStore(rootStore as unknown as RootStore),
    passkeyConfirmationStore: new PasskeyConfirmationStore(rootStore as unknown as RootStore),
  });
  harness.rootStore = rootStore;

  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(settingWith(SETTINGS)));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const rows = () => container.querySelectorAll("[data-record-confirmation]");

async function press(selector: string) {
  await vi.waitFor(() => expect(document.querySelector<HTMLButtonElement>(selector)?.disabled).toBe(false));
  await act(async () => {
    document.querySelector<HTMLButtonElement>(selector)?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function remove() {
  await press("[data-record-confirmation] button");
  await press("#confirm-delete");
}

describe("removing a protected value", () => {
  it("asks for the passkey, then removes the value", async () => {
    settingActions.removeRecordConfirmationRuleAction.mockResolvedValueOnce(ASKS).mockResolvedValueOnce(REMOVED);

    await remove();
    expect(document.body.textContent).toContain("Passkeys.confirmation.removeDescription");
    expect(rows()).toHaveLength(1);
    await press("#passkey-confirmation");

    expect(settingActions.removeRecordConfirmationRuleAction.mock.calls).toEqual([
      [{ id: RULE.id }],
      [{ id: RULE.id }],
    ]);
    expect(rows()).toHaveLength(0);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("removes it without a question while an earlier confirmation still counts", async () => {
    settingActions.removeRecordConfirmationRuleAction.mockResolvedValue(REMOVED);

    await remove();

    expect(passkeyActions.startPasskeyConfirmationAction).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
  });

  it("moves on to the next value, then to the add button", async () => {
    const second = { ...RULE, id: "00000000-0000-4000-8000-000000000004", optionId: "lost" };
    const [list] = SETTINGS.lists;
    const [field] = list.fields;
    const options = [...field.options, { id: second.optionId, label: "Lost", color: "destructive" as const }];
    const initial = { rules: [RULE, second], lists: [{ ...list, fields: [{ ...field, options }] }] };
    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(settingWith(initial)));
    settingActions.removeRecordConfirmationRuleAction.mockResolvedValue(REMOVED);

    await remove();
    await vi.waitFor(() =>
      expect(
        document.activeElement?.closest("[data-record-confirmation]")?.getAttribute("data-record-confirmation"),
      ).toBe(second.id),
    );

    await remove();
    await vi.waitFor(() => expect(document.activeElement?.id).toBe("settings-general-confirmation-add"));
  });

  it("names a value whose field is in the trash as such and offers no new one for it", () => {
    const [list] = SETTINGS.lists;
    const [field] = list.fields;
    expect(container.textContent).not.toContain("Trash.inTrash");
    act(() => root.unmount());
    root = createRoot(container);
    act(() =>
      root.render(settingWith({ rules: [RULE], lists: [{ ...list, fields: [{ ...field, archived: true }] }] })),
    );

    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain("Trash.inTrash");
    expect(document.querySelector("#settings-general-confirmation-add")).toBeNull();
  });

  it("keeps the value and closes both questions when the person cancels", async () => {
    settingActions.removeRecordConfirmationRuleAction.mockResolvedValue(ASKS);

    await remove();
    await press("#passkey-confirmation-cancel");

    expect(settingActions.removeRecordConfirmationRuleAction).toHaveBeenCalledOnce();
    expect(rows()).toHaveLength(1);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("sends a person without a passkey to the profile and leaves no question open", async () => {
    settingActions.removeRecordConfirmationRuleAction.mockResolvedValue(ASKS);
    passkeyActions.startPasskeyConfirmationAction.mockResolvedValue({ ok: true, data: null });

    await remove();
    expect(document.body.textContent).toContain("Passkeys.confirmation.removeNoPasskey");
    await press("#passkey-confirmation");

    expect(harness.push).toHaveBeenCalledWith("/settings/profile#settings-passkeys");
    expect(rows()).toHaveLength(1);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
});
