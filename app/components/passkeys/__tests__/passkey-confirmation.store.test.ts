import type { RootStore } from "@/core/stores/root.store";
import type { MutateRecordInput } from "@/features/records/record-query.schema";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({
  browserSupportsWebAuthn: vi.fn(),
  startAuthentication: vi.fn(),
  cancelCeremony: vi.fn(),
}));
const actions = vi.hoisted(() => ({
  startPasskeyConfirmationAction: vi.fn(),
  finishPasskeyConfirmationAction: vi.fn(),
}));
const mutateRecordAction = vi.hoisted(() => vi.fn());

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: browser.browserSupportsWebAuthn,
  startAuthentication: browser.startAuthentication,
  WebAuthnAbortService: { cancelCeremony: browser.cancelCeremony },
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(account)/actions", () => actions);
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => ({ mutateRecordAction }));

import { mutateRecordConfirmed } from "../mutate-record-confirmed";
import { PasskeyConfirmationStore } from "../passkey-confirmation.store";

const OPTIONS = { challenge: "challenge" };
const RESPONSE = { id: "credential" };
const INPUT = { idempotencyKey: "one-key" } as MutateRecordInput;
const ASKS = { ok: false, failure: { issues: [{ customCode: "recordConfirmationRequired" }] } };
const SAVED = { ok: true, data: { status: "completed" } };

function newStore() {
  const rootStore = { registerModalStore: vi.fn(), userStore: { user: null, can: () => true } };
  const store = new PasskeyConfirmationStore(rootStore as unknown as RootStore);
  return { store, rootStore: { passkeyConfirmationStore: store } as unknown as RootStore };
}

const status = (store: PasskeyConfirmationStore, expected: string) =>
  vi.waitFor(() => expect(store.status).toBe(expected));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("isSecureContext", true);
  browser.browserSupportsWebAuthn.mockReturnValue(true);
  browser.startAuthentication.mockResolvedValue(RESPONSE);
  actions.startPasskeyConfirmationAction.mockResolvedValue({ ok: true, data: OPTIONS });
  actions.finishPasskeyConfirmationAction.mockResolvedValue({ ok: true, data: true });
});

afterEach(() => vi.unstubAllGlobals());

describe("PasskeyConfirmationStore", () => {
  it("closes and answers yes once the server has accepted the passkey", async () => {
    const { store } = newStore();
    const answer = store.request();
    await status(store, "ready");

    await store.confirm();

    expect(browser.startAuthentication).toHaveBeenCalledWith({ optionsJSON: OPTIONS });
    expect(actions.finishPasskeyConfirmationAction).toHaveBeenCalledWith({ response: RESPONSE });
    await expect(answer).resolves.toBe(true);
    expect(store.isOpen).toBe(false);
  });

  it("asks once for changes that wait at the same time and gives each the same answer", async () => {
    const { store } = newStore();
    const answers = Promise.all([store.request(), store.request()]);
    await status(store, "ready");

    store.close();

    await expect(answers).resolves.toEqual([false, false]);
    expect(actions.startPasskeyConfirmationAction).toHaveBeenCalledOnce();
  });

  it("says what the passkey is for, and speaks of a value again the next time", async () => {
    const { store } = newStore();
    void store.request("removeProtection");
    await status(store, "ready");
    expect(store.purpose).toBe("removeProtection");
    store.close();

    void store.request();
    expect(store.purpose).toBe("takeValue");
  });

  it("stays open for another try when the device did not answer", async () => {
    const { store } = newStore();
    void store.request();
    await status(store, "ready");
    browser.startAuthentication.mockRejectedValueOnce(new Error("NotAllowedError"));

    await store.confirm();

    expect(store.status).toBe("notUsed");
    expect(store.isOpen).toBe(true);
    expect(store.isLoading).toBe(false);
    expect(actions.finishPasskeyConfirmationAction).not.toHaveBeenCalled();
  });

  it("gets a new challenge after the server refused an answer", async () => {
    const { store } = newStore();
    void store.request();
    await status(store, "ready");
    actions.finishPasskeyConfirmationAction.mockResolvedValueOnce({ ok: false, error: { errors: ["refused"] } });

    await store.confirm();

    expect(store.isOpen).toBe(true);
    expect(store.status).toBe("ready");
    expect(actions.startPasskeyConfirmationAction).toHaveBeenCalledTimes(2);
  });

  it("gets a new challenge when the server's answer is lost, and takes the next confirmation", async () => {
    const { store } = newStore();
    const answer = store.request();
    await status(store, "ready");
    actions.finishPasskeyConfirmationAction.mockRejectedValueOnce(new Error("lost"));
    actions.startPasskeyConfirmationAction.mockResolvedValueOnce({ ok: true, data: { challenge: "second" } });

    await expect(store.confirm()).rejects.toThrow("lost");
    expect(store.isOpen).toBe(true);
    expect(store.status).toBe("ready");
    expect(store.isLoading).toBe(false);
    expect(browser.startAuthentication).toHaveBeenCalledOnce();

    await store.confirm();
    expect(browser.startAuthentication).toHaveBeenLastCalledWith({ optionsJSON: { challenge: "second" } });
    await expect(answer).resolves.toBe(true);
  });

  it("closes and answers no when the question cannot be fetched, the first time or after a refusal", async () => {
    actions.startPasskeyConfirmationAction.mockRejectedValueOnce(new Error("offline"));
    const { store } = newStore();
    await expect(store.request()).resolves.toBe(false);
    expect(store.isOpen).toBe(false);

    const answer = store.request();
    await status(store, "ready");
    actions.finishPasskeyConfirmationAction.mockResolvedValueOnce({ ok: false, error: { errors: ["refused"] } });
    actions.startPasskeyConfirmationAction.mockRejectedValueOnce(new Error("offline"));

    await expect(store.confirm()).rejects.toThrow("offline");
    await expect(answer).resolves.toBe(false);
    expect(store.isOpen).toBe(false);
    expect(store.isLoading).toBe(false);
  });

  it("says so when the person has no passkey or the browser knows none", async () => {
    actions.startPasskeyConfirmationAction.mockResolvedValue({ ok: true, data: null });
    const withoutPasskey = newStore().store;
    void withoutPasskey.request();
    await status(withoutPasskey, "noPasskey");

    browser.browserSupportsWebAuthn.mockReturnValue(false);
    const oldBrowser = newStore().store;
    void oldBrowser.request();
    await status(oldBrowser, "unsupported");
  });

  it("names the address when the page is open over plain HTTP, where every browser hides passkeys", async () => {
    browser.browserSupportsWebAuthn.mockReturnValue(false);
    vi.stubGlobal("isSecureContext", false);
    const { store } = newStore();

    void store.request();

    await status(store, "wrongAddress");
    expect(actions.startPasskeyConfirmationAction).not.toHaveBeenCalled();
  });

  it("names the address when the browser refuses it, such as an IP address or another host", async () => {
    const { store } = newStore();
    void store.request();
    await status(store, "ready");
    browser.startAuthentication.mockRejectedValueOnce(
      Object.assign(new Error("192.0.2.1 is an invalid domain"), { name: "SecurityError" }),
    );

    await store.confirm();

    expect(store.status).toBe("wrongAddress");
    expect(store.isOpen).toBe(true);
    expect(actions.finishPasskeyConfirmationAction).not.toHaveBeenCalled();
  });
});

describe("mutateRecordConfirmed", () => {
  it("saves without a question when the workspace asks for none", async () => {
    mutateRecordAction.mockResolvedValue(SAVED);
    const { store, rootStore } = newStore();

    await expect(mutateRecordConfirmed(rootStore, INPUT)).resolves.toBe(SAVED);
    expect(store.isOpen).toBe(false);
  });

  it("sends the same change again after the confirmation", async () => {
    mutateRecordAction.mockResolvedValueOnce(ASKS).mockResolvedValueOnce(SAVED);
    const { store, rootStore } = newStore();
    const saving = mutateRecordConfirmed(rootStore, INPUT);
    await status(store, "ready");

    await store.confirm();

    await expect(saving).resolves.toBe(SAVED);
    expect(mutateRecordAction.mock.calls).toEqual([[INPUT], [INPUT]]);
  });

  it("returns the refusal and saves nothing when the person cancels", async () => {
    mutateRecordAction.mockResolvedValue(ASKS);
    const { store, rootStore } = newStore();
    const saving = mutateRecordConfirmed(rootStore, INPUT);
    await status(store, "ready");

    store.close();

    await expect(saving).resolves.toBe(ASKS);
    expect(mutateRecordAction).toHaveBeenCalledOnce();
  });
});
