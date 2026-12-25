import type { RootStore } from "@/core/stores/root.store";
import type { ConnectedAccountDto } from "@/ee/messaging/messaging.schema";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ setSelectedFoldersAction: vi.fn() }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("../../channels/actions", () => ({
  disconnectConnectedAccountAction: vi.fn(),
  refreshConnectedAccountsAction: vi.fn(),
  resyncConnectedAccountAction: vi.fn(),
  setConnectedAccountSignatureAction: vi.fn(),
  setConnectedAccountVisibilityAction: vi.fn(),
  setSelectedFoldersAction: actions.setSelectedFoldersAction,
  startConnectAccountAction: vi.fn(),
  startReconnectAccountAction: vi.fn(),
}));

vi.mock("@/app/actions", () => ({ upsertP13nAction: vi.fn() }));

import { ConnectedAccountModalStore } from "../connected-account-modal.store";
import { ConnectedAccountsStore } from "../connected-accounts.store";

const FOLDERS = ["inbox", "family", "health", "bank"];
const account = { id: "mail", syncing: false, selectedFolderIds: FOLDERS } as unknown as ConnectedAccountDto;

let accounts: ConnectedAccountsStore;
let dialog: ConnectedAccountModalStore;
let stored: string[];
let answers: Array<(outcome?: "refused" | "lost") => Promise<void>>;

beforeEach(() => {
  const root = {
    loadingOverlayStore: { isLoading: false },
    localeStore: { getTranslation: (key: string) => key },
    messagingThreadsStore: { refresh: () => Promise.resolve() },
    registerModalStore: () => undefined,
    userStore: { user: null, can: () => true },
  } as unknown as RootStore;
  accounts = new ConnectedAccountsStore(root);
  Object.assign(root, { connectedAccountsStore: accounts });
  dialog = new ConnectedAccountModalStore(root);
  accounts.setItems({ items: [account] });
  dialog.onInitOrRefresh(account);
  stored = FOLDERS;
  answers = [];
  actions.setSelectedFoldersAction.mockImplementation(
    (_id: string, selectedFolderIds: string[]) =>
      new Promise((resolve, reject) => {
        answers.push(async (outcome) => {
          if (outcome === "lost") reject(new TypeError("Failed to fetch"));
          else if (outcome === "refused") resolve({ ok: false, error: { errors: [] }, failure: { kind: "conflict" } });
          else {
            stored = selectedFolderIds;
            resolve({ ok: true, data: { ...account, selectedFolderIds } });
          }
          await new Promise((settled) => setTimeout(settled, 0));
        });
      }),
  );
});

afterEach(() => accounts.stopSyncPolling());

describe("choosing the folders of a mail account", () => {
  it("keeps every choice when the next one is made before the answers are back", async () => {
    const choices = [dialog.toggleFolder("family", false), dialog.toggleFolder("health", false)];
    await answers[0]();
    choices.push(dialog.toggleFolder("bank", false));
    await answers[1]();
    await answers[2]();
    await Promise.all(choices);

    expect(stored).toEqual(["inbox"]);
    expect(dialog.form.selectedFolderIds).toEqual(["inbox"]);
  });

  it.each(["refused", "lost"] as const)("shows what is stored when a choice is %s", async (outcome) => {
    const first = Promise.allSettled([dialog.toggleFolder("family", false)]);
    await answers[0](outcome);
    await first;
    expect(dialog.form.selectedFolderIds).toEqual(FOLDERS);
    expect(accounts.items[0].selectedFolderIds).toEqual(FOLDERS);

    const next = Promise.allSettled([dialog.toggleFolder("family", false), dialog.toggleFolder("health", false)]);
    await answers[1]();
    await answers[2](outcome);
    await next;
    expect(stored).toEqual(["inbox", "health", "bank"]);
    expect(dialog.form.selectedFolderIds).toEqual(stored);
    expect(accounts.items[0].selectedFolderIds).toEqual(stored);
  });

  it("leaves another account alone that was opened before the answer", async () => {
    const other = { ...account, id: "other", selectedFolderIds: ["inbox"] };
    const choice = dialog.toggleFolder("family", false);
    dialog.onInitOrRefresh(other);
    await answers[0]();
    await choice;

    expect(dialog.form.id).toBe("other");
    expect(dialog.form.selectedFolderIds).toEqual(["inbox"]);
  });
});
