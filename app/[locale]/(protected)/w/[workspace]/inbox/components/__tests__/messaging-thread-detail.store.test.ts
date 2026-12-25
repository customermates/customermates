import type { RootStore } from "@/core/stores/root.store";
import type { ThreadDetail } from "../messaging-thread-detail.store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MessagingProvider } from "@/generated/prisma";
import { toast } from "sonner";

const actions = vi.hoisted(() => ({
  moveEmailThreadAction: vi.fn(),
  getMessagingThreadAction: vi.fn(),
  updateThreadAction: vi.fn(),
  resyncThreadAction: vi.fn(),
}));
vi.mock("../../actions", () => ({
  ...actions,
  getMessagingThreadAction: async (threadId: string) => {
    const detail = await actions.getMessagingThreadAction(threadId);
    if (detail && typeof detail === "object" && "ok" in detail) return detail;
    return detail ? { ok: true, data: detail } : { ok: false, failure: { kind: "not_found", issues: [] } };
  },
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({
  toastZodErrorTree: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { MessagingThreadDetailStore } from "../messaging-thread-detail.store";

function detail(id = "thread", messages = [{ id: "message" }]): ThreadDetail {
  return {
    thread: { id, provider: MessagingProvider.mail, unipileThreadId: "provider-thread" },
    messages,
    accountOwners: {},
    folderContext: {
      folders: [],
      currentFolderIds: ["inbox"],
      selectedFolderIds: ["inbox"],
      canMove: true,
    },
  } as unknown as ThreadDetail;
}
function setup() {
  const refresh = vi.fn().mockResolvedValue(undefined);
  const withLoading = vi.fn(async (run: () => Promise<unknown>) => run());
  const store = new MessagingThreadDetailStore({
    appMode: "cloud",
    userStore: { can: vi.fn(() => true) },
    messagingThreadsStore: {
      items: [],
      refresh,
      upsertItem: vi.fn().mockResolvedValue(undefined),
      refreshUnreadCount: vi.fn().mockResolvedValue(undefined),
    },
    threadComposeStore: {
      form: { threadId: "" },
      hasComposedContent: false,
      hasUnsavedChanges: false,
      newThreadTarget: null,
      belongsTo: () => false,
      getPendingMessages: vi.fn(() => []),
      getDeliveryStatus: vi.fn(),
    },
    loadingOverlayStore: { withLoading },
    localeStore: { getTranslation: (key: string) => key },
  } as unknown as RootStore);
  store.hydrate(detail());
  return { store, refresh, withLoading };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const moved = {
  ok: true,
  data: {
    folderId: "archive",
    folderName: "Archive",
    movedCount: 1,
    failedCount: 0,
    hiddenFromInbox: true,
  },
};
beforeEach(() => vi.resetAllMocks());

describe("inbox reconciliation", () => {
  it.each(["loadOlderMessages", "resyncThread"] as const)(
    "does not request provider history through %s for a consumed cold draft with newer work",
    async (method) => {
      const { store, withLoading } = setup();
      const cached = detail("cold-draft", []);
      cached.thread.unipileThreadId = "draft_synthetic";
      store.hydrate(cached);
      Object.assign(store.rootStore.threadComposeStore, {
        newThreadTarget: { connectedAccountId: "account", recipients: [] },
        hasUnsavedChanges: true,
        hasComposedContent: true,
      });

      await store[method]();

      expect(actions.resyncThreadAction).not.toHaveBeenCalled();
      expect(actions.getMessagingThreadAction).not.toHaveBeenCalled();
      expect(withLoading).not.toHaveBeenCalled();
      expect(store.loadingOlder).toBe(false);
      expect(store.thread?.id).toBe("cold-draft");
      expect(store.rootStore.threadComposeStore.hasUnsavedChanges).toBe(true);
    },
  );
  it.each(["loadOlderMessages", "resyncThread"] as const)(
    "still loads provider history through %s for an existing conversation",
    async (method) => {
      const { store, withLoading } = setup();
      actions.resyncThreadAction.mockResolvedValue({ ok: true, data: { fetched: true } });
      actions.getMessagingThreadAction.mockResolvedValue(detail("thread", [{ id: "older-message" }]));

      await store[method]();

      expect(actions.resyncThreadAction).toHaveBeenCalledExactlyOnceWith("thread");
      expect(actions.getMessagingThreadAction).toHaveBeenCalledExactlyOnceWith("thread");
      expect(withLoading).toHaveBeenCalledTimes(method === "resyncThread" ? 1 : 0);
      expect(store.loadingOlder).toBe(false);
      expect(store.messages.map((message) => message.id)).toEqual(["older-message"]);
    },
  );
  it.each(["sending", "failed"] as const)("restores a %s delivery when returning to its conversation", (status) => {
    const { store } = setup();
    const outgoing = { id: "draft", messagingThreadId: "thread", isDraft: false, bodyText: "Pending reply" };
    Object.assign(store.rootStore.threadComposeStore, {
      getPendingMessages: (id: string) => (id === "thread" ? [outgoing] : []),
      getDeliveryStatus: () => status,
    });
    store.hydrate(detail("other"));
    expect(store.messages).toEqual([{ id: "message" }]);
    expect(store.messageStatus).toEqual({});
    store.hydrate(detail("thread", [{ id: "draft" }, { id: "message" }]));
    expect(store.messages).toEqual([{ id: "message" }, outgoing]);
    expect(store.messageStatus).toEqual({ draft: status });
  });

  it("knows whether a message stands in the conversation on the screen", () => {
    const { store } = setup();
    expect(store.showsMessage("message")).toBe(false);

    const leave = store.enterScreen("thread");
    expect(store.showsMessage("message")).toBe(true);
    expect(store.showsMessage("another-message")).toBe(false);

    const leaveNext = store.enterScreen("next");
    leave();
    expect(store.showsMessage("message")).toBe(false);
    store.hydrate(detail("next"));
    expect(store.showsMessage("message")).toBe(true);
    leaveNext();
    expect(store.showsMessage("message")).toBe(false);
  });

  it("forgets what it announced when another conversation opens", () => {
    const { store } = setup();
    store.announce("Message sent.");
    store.hydrate(detail());
    expect(store.announcement).toBe("Message sent.");

    store.hydrate(detail("other"));

    expect(store.announcement).toBe("");
  });

  it("closes an email conversation when no visible messages remain", async () => {
    const { store } = setup();
    actions.getMessagingThreadAction.mockResolvedValue(detail("thread", []));
    await store.refresh();
    expect(store.thread).toBeNull();
    expect(store.messages).toEqual([]);
    expect(store.unavailableThreadId).toBe("thread");
  });
  it("keeps a conversation with messages in another selected folder", async () => {
    const { store, refresh } = setup();
    actions.moveEmailThreadAction.mockResolvedValue(moved);
    actions.getMessagingThreadAction.mockResolvedValue(detail("thread", [{ id: "sent-message" }]));
    await store.moveToFolder("archive");
    expect(refresh).toHaveBeenCalledOnce();
    expect(store.messages.map((message) => message.id)).toEqual(["sent-message"]);
    expect(store.unavailableThreadId).toBeNull();
  });
  it("does not block the app or duplicate a pending move", async () => {
    const { store, withLoading } = setup();
    const pending = deferred<typeof moved>();
    actions.moveEmailThreadAction.mockReturnValue(pending.promise);
    actions.getMessagingThreadAction.mockResolvedValue(detail("thread", []));
    const move = store.moveToFolder("archive");
    await store.moveToFolder("archive");
    expect(withLoading).not.toHaveBeenCalled();
    expect(actions.moveEmailThreadAction).toHaveBeenCalledOnce();
    expect(store.movingThreadIds.has("thread")).toBe(true);
    pending.resolve(moved);
    await move;
    expect(store.movingThreadIds.size).toBe(0);
    expect(store.unavailableThreadId).toBe("thread");
  });
  it("clears pending state when the request fails", async () => {
    const { store } = setup();
    actions.moveEmailThreadAction.mockRejectedValue(new Error("network"));
    await expect(store.moveToFolder("archive")).rejects.toThrow("network");
    expect(store.movingThreadIds.size).toBe(0);
  });
  it("does not overwrite another conversation when a move finishes late", async () => {
    const { store, refresh } = setup();
    const pending = deferred<typeof moved>();
    actions.moveEmailThreadAction.mockReturnValue(pending.promise);
    const move = store.moveToFolder("archive");
    store.hydrate(detail("other"));
    pending.resolve(moved);
    await move;
    expect(store.thread?.id).toBe("other");
    expect(actions.getMessagingThreadAction).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("discards an old refresh after navigation away and back", async () => {
    const { store } = setup();
    const pending = deferred<ThreadDetail | null>();
    actions.getMessagingThreadAction.mockReturnValue(pending.promise);
    const refresh = store.refresh();
    store.hydrate(detail("other"));
    store.hydrate(detail());
    pending.resolve(null);
    await refresh;
    expect(store.thread?.id).toBe("thread");
  });
  it("reconciles partial moves without holding the loading overlay", async () => {
    const { store, refresh, withLoading } = setup();
    const pending = deferred<ThreadDetail>();
    actions.moveEmailThreadAction.mockResolvedValue({
      ...moved,
      data: { ...moved.data, failedCount: 1 },
    });
    actions.getMessagingThreadAction.mockReturnValue(pending.promise);
    const move = store.moveToFolder("archive");
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledOnce();
    expect(withLoading).not.toHaveBeenCalled();
    pending.resolve(detail());
    await move;
  });
  it("does not let polling remove an optimistic outgoing message", async () => {
    const { store } = setup();
    store.setMessageStatus("outgoing", "sending");
    await store.refresh(true);
    expect(actions.getMessagingThreadAction).not.toHaveBeenCalled();
    expect(store.messageStatus.outgoing).toBe("sending");
  });
  it("discards a background read when a send starts while it is pending", async () => {
    const { store } = setup();
    const pending = deferred<ThreadDetail | null>();
    actions.getMessagingThreadAction.mockReturnValue(pending.promise);
    const refresh = store.refresh(true);
    store.setMessageStatus("outgoing", "sending");
    store.clearMessageStatus("outgoing");
    pending.resolve(null);
    await refresh;
    expect(store.thread?.id).toBe("thread");
    expect(store.messageStatus.outgoing).toBeUndefined();
  });
  it("preserves an unsaved reply when the last email disappears during a refresh", async () => {
    const { store } = setup();
    const pending = deferred<ThreadDetail | null>();
    actions.getMessagingThreadAction.mockReturnValue(pending.promise);
    const refresh = store.refresh(true);
    Object.assign(store.rootStore.threadComposeStore, {
      form: { threadId: "thread" },
      hasComposedContent: true,
    });
    pending.resolve(null);
    await refresh;
    expect(store.thread?.id).toBe("thread");
    expect(store.unavailableThreadId).toBeNull();
  });
  it.each(
    [false, true].flatMap((cold) =>
      [false, true].flatMap((duringRefresh) =>
        ["body", "metadata", "attachments"].map((edit) => ({ cold, duringRefresh, edit })),
      ),
    ),
  )(
    "keeps newer $edit work visible when a thread disappears (cold: $cold, during refresh: $duringRefresh)",
    async ({ cold, duringRefresh, edit }) => {
      const { store } = setup();
      const cached = detail();
      cached.thread.unipileThreadId = cold ? "draft_synthetic" : "provider-thread";
      store.hydrate(cached);
      Object.assign(store.rootStore.threadComposeStore, {
        form: { threadId: cold ? "" : "thread" },
        newThreadTarget: cold ? { connectedAccountId: "account", draftThreadId: undefined, recipients: [] } : null,
      });
      const pending = deferred<ThreadDetail | null>();
      actions.getMessagingThreadAction.mockReturnValue(pending.promise);
      const refreshing = duringRefresh ? store.refresh(true) : undefined;
      Object.assign(store.rootStore.threadComposeStore, {
        hasUnsavedChanges: edit !== "attachments",
        hasComposedContent: edit !== "metadata",
      });
      pending.resolve(null);
      await (refreshing ?? store.refresh(true));

      expect(actions.getMessagingThreadAction).toHaveBeenCalledTimes(duringRefresh ? 1 : 0);
      expect(store.thread?.id).toBe("thread");
      expect(store.messages).toEqual(cached.messages);
      expect(store.unavailableThreadId).toBeNull();
    },
  );
  it.each([
    { threadId: "other", draftThreadId: null, cold: false },
    { threadId: "", draftThreadId: "other-cold", cold: true },
    { threadId: "", draftThreadId: "other-cold", cold: false },
  ])("does not keep an unavailable thread for an unrelated composer ($cold, $threadId)", async (context) => {
    const { store } = setup();
    const cached = detail();
    cached.thread.unipileThreadId = context.cold ? "draft_synthetic" : "provider-thread";
    store.hydrate(cached);
    Object.assign(store.rootStore.threadComposeStore, {
      form: { threadId: context.threadId },
      hasUnsavedChanges: true,
      hasComposedContent: true,
      newThreadTarget: context.draftThreadId
        ? { connectedAccountId: "account", recipients: [], draftThreadId: context.draftThreadId }
        : null,
    });
    actions.getMessagingThreadAction.mockResolvedValue(null);

    await store.refresh(true);

    expect(actions.getMessagingThreadAction).toHaveBeenCalledOnce();
    expect(store.thread).toBeNull();
    expect(store.unavailableThreadId).toBe("thread");
  });
  it("keeps what is typed on a page whose last draft was saved in a conversation of its own", async () => {
    const { store } = setup();
    const cached = detail();
    cached.thread.unipileThreadId = "draft_synthetic";
    store.hydrate(cached);
    Object.assign(store.rootStore.threadComposeStore, {
      belongsTo: (threadId: string) => threadId === cached.thread.id,
      hasUnsavedChanges: true,
      hasComposedContent: true,
      newThreadTarget: { connectedAccountId: "account", recipients: [], draftThreadId: "own-draft" },
    });
    actions.getMessagingThreadAction.mockResolvedValue(null);

    await store.refresh(true);

    expect(store.thread?.id).toBe("thread");
    expect(store.unavailableThreadId).toBeNull();
  });
  it("does not overwrite a completed mark-read with an older background read", async () => {
    const { store } = setup();
    store.hydrate({
      ...detail(),
      thread: { ...detail().thread, state: "unread" },
    });
    const pending = deferred<ThreadDetail>();
    actions.getMessagingThreadAction.mockReturnValue(pending.promise);
    actions.updateThreadAction.mockResolvedValue({ ok: true });
    const refresh = store.refresh(true);
    await store.markRead();
    pending.resolve({
      ...detail(),
      thread: { ...detail().thread, state: "unread" },
    });
    await refresh;
    expect(store.thread?.state).toBe("open");
  });
  it("does not reset an older-message load that starts during a background read", async () => {
    const { store } = setup();
    const pending = deferred<ThreadDetail>();
    actions.getMessagingThreadAction.mockReturnValue(pending.promise);
    const refresh = store.refresh(true);
    store.loadingOlder = true;
    pending.resolve(detail());
    await refresh;
    expect(store.loadingOlder).toBe(true);
  });

  it("preserves a sharing mutation while an older read is pending", async () => {
    const { store } = setup();
    store.hydrate({
      ...detail(),
      thread: { ...detail().thread, sharedToCrm: false },
    });
    const pendingRead = deferred<ThreadDetail>();
    const pendingWrite = deferred<{ ok: true }>();
    actions.getMessagingThreadAction.mockReturnValue(pendingRead.promise);
    actions.updateThreadAction.mockReturnValue(pendingWrite.promise);
    const refresh = store.refresh(true);
    const sharing = store.toggleSharing(true);
    pendingRead.resolve({
      ...detail(),
      thread: { ...detail().thread, sharedToCrm: false },
    });
    await refresh;
    expect(store.thread?.sharedToCrm).toBe(true);
    await store.refresh(true);
    expect(actions.getMessagingThreadAction).toHaveBeenCalledOnce();
    pendingWrite.resolve({ ok: true });
    await sharing;
    expect(store.thread?.sharedToCrm).toBe(true);
  });
  it("rolls back failed sharing and permits subsequent refreshes", async () => {
    const { store } = setup();
    store.hydrate({
      ...detail(),
      thread: { ...detail().thread, sharedToCrm: false },
    });
    actions.updateThreadAction.mockRejectedValue(new Error("network"));
    await expect(store.toggleSharing(true)).rejects.toThrow("network");
    expect(store.thread?.sharedToCrm).toBe(false);
    actions.getMessagingThreadAction.mockResolvedValue(detail());
    await store.refresh(true);
    expect(actions.getMessagingThreadAction).toHaveBeenCalledOnce();
  });
  it("rolls back sharing and explains a revoked Inbox permission", async () => {
    const { store } = setup();
    store.hydrate({ ...detail(), thread: { ...detail().thread, sharedToCrm: false } });
    actions.updateThreadAction.mockResolvedValue({
      ok: false,
      failure: { kind: "authorization", issues: [{ code: "custom", path: [], message: "Permission denied" }] },
    });

    await store.toggleSharing(true);

    expect(store.thread?.sharedToCrm).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Inbox.shareToCrmPermissionDenied", expect.any(Object));
  });
  it("invalidates older reads when a participant record is linked", async () => {
    const { store } = setup();
    const before = {
      ...detail(),
      messages: [],
      thread: {
        ...detail().thread,
        participants: [{ identifier: "sender", records: [] }],
      },
    } as unknown as ThreadDetail;
    store.hydrate(before);
    const pending = deferred<ThreadDetail>();
    actions.getMessagingThreadAction.mockReturnValue(pending.promise);
    const refresh = store.refresh(true);
    const record = {
      ref: { typeId: "contact-type", recordId: "contact" },
      title: "Test Contact",
      typeLabel: "Contact",
      typePluralLabel: "Contacts",
      avatarUrl: null,
      canEdit: true,
    };
    await store.applyParticipantRecord("thread", "sender", [record]);
    pending.resolve(before);
    await refresh;
    expect(store.thread?.participants[0].records).toEqual([record]);
  });
  it("uses the authoritative list mutation when marking a thread read", async () => {
    const { store } = setup();
    store.hydrate({
      ...detail(),
      thread: { ...detail().thread, state: "unread" },
    });
    if (!store.thread) throw new Error("Missing test thread");
    store.rootStore.messagingThreadsStore.items = [store.thread];
    actions.updateThreadAction.mockResolvedValue({ ok: true });
    await store.markRead();
    expect(store.rootStore.messagingThreadsStore.upsertItem).toHaveBeenCalledWith(
      expect.objectContaining({ state: "open" }),
    );
  });
});

it("refreshes the global unread badge after marking a thread read, even outside the current list", async () => {
  const { store } = setup();
  if (!store.thread) throw new Error("Missing fixture thread");
  store.thread.state = "unread";
  actions.updateThreadAction.mockResolvedValue({ ok: true, data: null });
  await store.markRead();
  expect(store.thread?.state).toBe("open");
  expect(store.rootStore.messagingThreadsStore.refreshUnreadCount).toHaveBeenCalledOnce();
});
