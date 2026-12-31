import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: null as unknown }));
const browser = vi.hoisted(() => ({ browserSupportsWebAuthn: vi.fn(), startRegistration: vi.fn() }));
const actions = vi.hoisted(() => ({
  startPasskeyRegistrationAction: vi.fn(),
  finishPasskeyRegistrationAction: vi.fn(),
  removePasskeyAction: vi.fn(),
  signInAgainForPasskeysAction: vi.fn(),
}));

vi.mock("@/core/observability/browser", () => ({ captureException: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@simplewebauthn/browser", () => ({ ...browser, WebAuthnAbortService: { cancelCeremony: vi.fn() } }));
vi.mock("../../actions", () => actions);
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));

import { PasskeysSection } from "../passkeys-section";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.resetAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  browser.browserSupportsWebAuthn.mockReturnValue(true);
  actions.startPasskeyRegistrationAction.mockResolvedValue({ ok: true, data: { challenge: "challenge" } });
  harness.rootStore = {
    registerModalStore: vi.fn(),
    unregisterModalStore: vi.fn(),
    navigationGuard: { register: vi.fn(), unregister: vi.fn(), tryNavigate: vi.fn() },
    userStore: { user: null, can: () => true },
    localeStore: { getTranslation: (key: string) => key },
    deleteConfirmationModalStore: {},
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function show(isSecureContext = true) {
  vi.stubGlobal("isSecureContext", isSecureContext);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  act(() => root.render(createElement(PasskeysSection, { initial: { passkeys: [], freshSignIn: true } })));
}

async function add() {
  show();
  act(() => document.querySelector<HTMLButtonElement>("#settings-passkeys-add")?.click());
  await act(async () => {
    document.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function addAfter(refusal: string) {
  browser.startRegistration.mockRejectedValue(Object.assign(new Error("refused"), { name: refusal }));
  await add();
  return document.querySelector('[role="dialog"] [data-slot="alert"]')?.textContent;
}

it("names the address instead of the browser when the page is open over plain HTTP", () => {
  browser.browserSupportsWebAuthn.mockReturnValue(false);

  show(false);

  expect(container.textContent).toContain("Common.errors.passkeyWrongAddress");
  expect(container.textContent).not.toContain("Passkeys.unsupported");
});

it("names the browser when the address is a safe one", () => {
  browser.browserSupportsWebAuthn.mockReturnValue(false);

  show();

  expect(container.textContent).toContain("Passkeys.unsupported");
});

it("names the address when the browser refuses it, and asks for another try only when the passkey was not used", async () => {
  expect(await addAfter("SecurityError")).toBe("Common.errors.passkeyWrongAddress");
  act(() => root.render(null));
  expect(await addAfter("NotAllowedError")).toBe("Passkeys.notUsed");
});

it("asks for a missing name before the device makes a passkey", async () => {
  const error = { errors: [], properties: { name: { errors: ["blank"] } } };
  actions.startPasskeyRegistrationAction.mockResolvedValue({ ok: false, error });

  await add();

  expect(actions.startPasskeyRegistrationAction).toHaveBeenCalledWith({ name: "" });
  expect(browser.startRegistration).not.toHaveBeenCalled();
  expect(document.querySelector("#passkey-name")?.getAttribute("aria-invalid")).toBe("true");
});
