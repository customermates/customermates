import type { RootStore } from "@/core/stores/root.store";

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ setSelectedFoldersAction: vi.fn() }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("../../channels/actions", () => ({
  disconnectConnectedAccountAction: vi.fn(),
  refreshConnectedAccountsAction: vi.fn(),
  resyncConnectedAccountAction: vi.fn(),
  setConnectedAccountSignatureAction: vi.fn(),
  setConnectedAccountVisibilityAction: vi.fn(),
  setSelectedFoldersAction: server.setSelectedFoldersAction,
  startConnectAccountAction: vi.fn(),
  startReconnectAccountAction: vi.fn(),
}));

vi.mock("@/app/actions", () => ({ upsertP13nAction: vi.fn() }));

import { ConnectedAccountModalStore } from "../connected-account-modal.store";
import { ConnectedAccountsStore } from "../connected-accounts.store";

import { getConnectedAccountRepo } from "@/core/di";
import { runWithoutTenant, runWithTenant } from "@/core/decorators/tenant-context";
import { toConnectedAccountDto } from "@/ee/messaging/connect/connected-account-dto";
import { SetSelectedFoldersInteractor } from "@/ee/messaging/connect/set-selected-folders.interactor";
import { prisma } from "@/prisma/db";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createTestMessagingRepo } from "@/tests/helpers/messaging-repository";
import { createMockUser } from "@/tests/helpers/mock-user";

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const FOLDERS = ["inbox", "family", "health", "bank"];

describeDatabase("the folders of a mail account the team shares", () => {
  const companyId = randomUUID();
  const accountId = randomUUID();
  const owner = createMockUser({ id: randomUUID(), companyId });
  const colleague = createMockUser({ id: randomUUID(), companyId });
  const folderOfThread = new Map(FOLDERS.map((folder) => [randomUUID() as string, folder]));

  beforeAll(async () => {
    await runWithoutTenant(async () => {
      await prisma.company.create({ data: { id: companyId } });
      const { id: roleId } = await prisma.userRole.create({ data: { companyId, name: "Admin", isSystemRole: true } });
      await prisma.user.createMany({
        data: [owner, colleague].map(({ id }) => ({
          id,
          companyId,
          roleId,
          status: "active" as const,
          email: `${id}@example.test`,
          firstName: "Folder",
          lastName: "Test",
        })),
      });
      await prisma.connectedAccount.create({
        data: {
          id: accountId,
          companyId,
          userId: owner.id,
          unipileAccountId: randomUUID(),
          provider: "mail",
          status: "ok",
          shared: true,
          folders: FOLDERS.map((id) => ({ id, name: id, role: null, totalCount: null, unreadCount: null })),
          selectedFolderIds: FOLDERS,
          foldersSyncedAt: new Date(),
        },
      });
      const account = { companyId, connectedAccountId: accountId, provider: "mail" as const };
      await prisma.messagingThread.createMany({
        data: [...folderOfThread.keys()].map((id) => ({
          ...account,
          id,
          unipileThreadId: randomUUID(),
          lastMessageAt: new Date(),
        })),
      });
      await prisma.messagingMessage.createMany({
        data: [...folderOfThread].map(([messagingThreadId, folder]) => ({
          ...account,
          messagingThreadId,
          unipileMessageId: randomUUID(),
          direction: "inbound" as const,
          origin: "external" as const,
          sender: { attendeeId: "sender@example.test", identifier: "sender@example.test", displayName: null },
          recipients: { to: [], cc: [], bcc: [] },
          bodyText: folder,
          folderIds: [folder],
          sentAt: new Date(),
        })),
      });
    });
  });

  afterAll(async () => {
    await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: companyId } }));
  });

  async function foldersAColleagueSees() {
    const threads = await runWithTenant(colleague, () => createTestMessagingRepo().getItems({}));
    return threads.map(({ id }) => folderOfThread.get(id)).sort();
  }

  it("hides every folder from a colleague that was switched off, however quickly", async () => {
    const setSelectedFolders = new SetSelectedFoldersInteractor(
      getConnectedAccountRepo(),
      { dispatch: vi.fn() } as never,
      { require: () => Promise.resolve(null) } as never,
    );
    let lastAnswer: Promise<unknown> = Promise.resolve();
    server.setSelectedFoldersAction.mockImplementation((id: string, selectedFolderIds: string[]) => {
      lastAnswer = lastAnswer.then(() =>
        runWithTenant(owner, () => setSelectedFolders.invoke({ id, selectedFolderIds })),
      );
      return lastAnswer;
    });
    const root = {
      loadingOverlayStore: { isLoading: false },
      localeStore: { getTranslation: (key: string) => key },
      messagingThreadsStore: { refresh: () => Promise.resolve() },
      registerModalStore: () => undefined,
      userStore: { user: null, can: () => true },
    } as unknown as RootStore;
    const accounts = new ConnectedAccountsStore(root);
    Object.assign(root, { connectedAccountsStore: accounts });
    const dialog = new ConnectedAccountModalStore(root);
    const account = await runWithTenant(owner, () => getConnectedAccountRepo().getAccountByIdOrThrow(accountId));
    accounts.setItems({ items: [toConnectedAccountDto(account)] });
    dialog.onInitOrRefresh(toConnectedAccountDto(account));
    expect(await foldersAColleagueSees()).toEqual([...FOLDERS].sort());

    const family = dialog.toggleFolder("family", false);
    const health = dialog.toggleFolder("health", false);
    await family;
    const bank = dialog.toggleFolder("bank", false);
    await Promise.all([health, bank]);
    accounts.stopSyncPolling();

    expect(await foldersAColleagueSees()).toEqual(["inbox"]);
    expect(dialog.form.selectedFolderIds).toEqual(["inbox"]);
  });
});
