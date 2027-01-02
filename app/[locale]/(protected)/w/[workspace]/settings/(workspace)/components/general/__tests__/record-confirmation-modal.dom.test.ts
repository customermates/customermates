import type { Root } from "react-dom/client";
import type { RecordConfirmationSettings } from "@/features/record-confirmation/record-confirmation.schema";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: null as unknown, push: vi.fn() }));
const settingActions = vi.hoisted(() => ({
  addRecordConfirmationRuleAction: vi.fn(),
  removeRecordConfirmationRuleAction: vi.fn(),
}));

vi.mock("@/core/observability/browser", () => ({ captureException: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: harness.push }) }));
vi.mock("../../../actions", () => settingActions);
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));

import { RecordConfirmationSetting } from "../record-confirmation-setting";

const SETTINGS: RecordConfirmationSettings = {
  rules: [],
  lists: [
    {
      id: "00000000-0000-4000-8000-000000000002",
      label: "Deals",
      fields: [
        {
          id: "00000000-0000-4000-8000-000000000003",
          label: "Stage",
          multiple: false,
          archived: false,
          options: [{ id: "won", label: "Won", color: "success" }],
        },
      ],
    },
  ],
};

let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  Element.prototype.scrollIntoView = vi.fn();
  harness.push.mockReset();
  harness.rootStore = {
    registerModalStore: vi.fn(),
    unregisterModalStore: vi.fn(),
    navigationGuard: { register: vi.fn(), unregister: vi.fn(), tryNavigate: (go: () => void) => go() },
    userStore: { user: null, can: () => true, canManage: () => true },
    localeStore: { getTranslation: (key: string) => key },
    deleteConfirmationModalStore: {},
  };
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function open(needsPasskeys: boolean) {
  act(() =>
    root.render(createElement(RecordConfirmationSetting, { editable: true, initial: SETTINGS, needsPasskeys })),
  );
  act(() => document.querySelector<HTMLButtonElement>("#settings-general-confirmation-add")?.click());
  return document.querySelector('[role="dialog"]');
}

it("says at the start that two passkeys are missing, and leads to the profile", () => {
  const dialog = open(true);

  expect(dialog?.textContent).toContain("Common.errors.recordConfirmationTwoPasskeys");
  expect(dialog?.querySelector("#record-confirmation-list")).toBeNull();
  act(() => dialog?.querySelector<HTMLButtonElement>("#record-confirmation-profile")?.click());

  expect(harness.push).toHaveBeenCalledWith("/settings/profile#settings-passkeys");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("asks for the value at once when both passkeys are there", () => {
  const dialog = open(false);

  expect(dialog?.querySelector("#record-confirmation-list")).not.toBeNull();
  expect(dialog?.textContent).not.toContain("Common.errors.recordConfirmationTwoPasskeys");
});

it("names the first missing choice instead of doing nothing", async () => {
  const dialog = open(false);
  expect(document.activeElement?.id).toBe("record-confirmation-list");

  await act(async () => {
    dialog?.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });

  expect(dialog?.querySelector("#record-confirmation-list")?.getAttribute("aria-invalid")).toBe("true");
  expect(dialog?.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
  expect(dialog?.textContent).toContain("Common.errors.mustNotBeBlank");
  expect(settingActions.addRecordConfirmationRuleAction).not.toHaveBeenCalled();
});
