import type { RootStore } from "@/core/stores/root.store";
import { BaseStore } from "@/core/base/base.store";
import type { MessagingAttendee, MessagingThread, MessagingThreadState } from "@/ee/messaging/messaging.schema";
import type { AccountOwnerDto, ThreadFolderContext } from "@/ee/messaging/inbox/get-messaging-thread.interactor";
import type { MessagingMessageDto } from "@/ee/messaging/inbox/inbox.schema";

import { action, makeObservable, observable, runInAction } from "mobx";
import { Action, Resource } from "@/generated/prisma";

import { getMessagingThreadAction, updateThreadAction, resyncThreadAction, moveEmailThreadAction } from "../actions";
import { isDraftThreadId } from "@/ee/messaging/provider";
import { RETRY_AFTER_LATER } from "@/ee/messaging/retry-after";
import { isEmailProvider } from "@/features/records/record-identity-provider";
import { MESSAGING_RATE_LIMITS_DOCS_PATH } from "./lazy-media";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { serializedFailureErrorTree } from "@/core/validation/validation.utils";

export type ThreadDetail = {
  thread: MessagingThread;
  messages: MessagingMessageDto[];
  accountOwners: Record<string, AccountOwnerDto>;
  folderContext: ThreadFolderContext | null;
};

export class MessagingThreadDetailStore extends BaseStore {
  thread: MessagingThread | null = null;
  messages: MessagingMessageDto[] = [];
  accountOwners: Record<string, AccountOwnerDto> = {};
  folderContext: ThreadFolderContext | null = null;
  messageStatus: Record<string, "sending" | "failed"> = {};
  loadingOlder = false;
  movingThreadIds = new Set<string>();
  unavailableThreadId: string | null = null;
  announcement = "";
  private threadOnScreen: string | null = null;
  private refreshGeneration = 0;
  private sharingPending = false;
  private olderSyncAttempted = new Set<string>();

  constructor(rootStore: RootStore) {
    super(rootStore);
    makeObservable(this, {
      thread: observable,
      messages: observable,
      accountOwners: observable,
      folderContext: observable,
      messageStatus: observable,
      loadingOlder: observable,
      movingThreadIds: observable,
      unavailableThreadId: observable,
      announcement: observable,
      announce: action,
      hydrate: action,
      refresh: action,
      setState: action,
      moveToFolder: action,
      markRead: action,
      toggleSharing: action,
      resyncThread: action,
      loadOlderMessages: action,
      applyParticipantRecord: action,
      appendMessage: action,
      replaceMessageById: action,
      removeMessageById: action,
      setMessageStatus: action,
      clearMessageStatus: action,
    });
  }

  appendMessage = (message: MessagingMessageDto) => {
    this.refreshGeneration += 1;
    this.messages = [...this.messages, message];
  };

  replaceMessageById = (id: string, next: MessagingMessageDto) => {
    this.refreshGeneration += 1;
    this.messages = this.messages.map((message) => (message.id === id ? next : message));
  };

  removeMessageById = (id: string) => {
    this.refreshGeneration += 1;
    this.messages = this.messages.filter((message) => message.id !== id);
    this.clearMessageStatus(id);
  };

  setMessageStatus = (id: string, status: "sending" | "failed") => {
    this.refreshGeneration += 1;
    this.messageStatus = { ...this.messageStatus, [id]: status };
  };

  clearMessageStatus = (id: string) => {
    this.messageStatus = Object.fromEntries(Object.entries(this.messageStatus).filter(([key]) => key !== id));
  };

  enterScreen = (threadId: string) => {
    this.threadOnScreen = threadId;
    return () => {
      if (this.threadOnScreen === threadId) this.threadOnScreen = null;
    };
  };

  showsMessage = (id: string): boolean =>
    this.threadOnScreen !== null &&
    this.threadOnScreen === this.thread?.id &&
    this.messages.some((message) => message.id === id);

  announce = (text: string) => {
    this.announcement = text;
  };

  hydrate = (detail: ThreadDetail | null) => {
    this.refreshGeneration += 1;
    if (this.thread?.id !== detail?.thread.id) this.announcement = "";
    this.unavailableThreadId = null;
    this.thread = detail?.thread ?? null;
    const pending = detail ? this.rootStore.threadComposeStore.getPendingMessages(detail.thread.id) : [];
    const pendingIds = new Set(pending.map((message) => message.id));
    this.messages = [...(detail?.messages ?? []).filter((message) => !pendingIds.has(message.id)), ...pending];
    this.accountOwners = detail?.accountOwners ?? {};
    this.folderContext = detail?.folderContext ?? null;
    this.messageStatus = Object.fromEntries(
      pending.map((message) => [
        message.id,
        this.rootStore.threadComposeStore.getDeliveryStatus(message.id) ?? "sending",
      ]),
    );
    this.loadingOlder = false;

    const thread = detail?.thread;
    if (thread) {
      const list = this.rootStore.messagingThreadsStore;
      if (list.items.some((item) => item.id === thread.id)) list.upsertItemLocal(thread);
    }
  };

  refresh = async (background = false): Promise<void> => {
    const thread = this.thread;
    if (
      !thread ||
      this.sharingPending ||
      (background && (this.loadingOlder || Object.keys(this.messageStatus).length > 0))
    )
      return;
    const composer = this.rootStore.threadComposeStore;
    const hasUnsavedReply = () => {
      const coldTarget = composer.newThreadTarget;
      const matchesColdThread = coldTarget
        ? !composer.form.threadId &&
          isDraftThreadId(thread.unipileThreadId) &&
          (!coldTarget.draftThreadId || coldTarget.draftThreadId === thread.id || composer.belongsTo(thread.id))
        : false;
      return (
        (composer.form.threadId === thread.id || matchesColdThread) &&
        (composer.hasUnsavedChanges || composer.hasComposedContent)
      );
    };
    if (hasUnsavedReply()) return;
    const generation = ++this.refreshGeneration;
    const result = await getMessagingThreadAction(thread.id);
    if (notifyIfWorkspaceChanged(result)) return;
    if (
      this.thread?.id !== thread.id ||
      generation !== this.refreshGeneration ||
      this.sharingPending ||
      (background && this.loadingOlder) ||
      Object.keys(this.messageStatus).length > 0 ||
      hasUnsavedReply()
    )
      return;
    const detail = result.ok ? result.data : null;
    runInAction(() => {
      const unavailable = !detail || (isEmailProvider(detail.thread.provider) && detail.messages.length === 0);
      this.hydrate(unavailable ? null : detail);
      if (unavailable) this.unavailableThreadId = thread.id;
    });
  };

  setState = async (next: MessagingThreadState): Promise<void> => {
    const thread = this.thread;
    if (!thread || next === thread.state) return;

    await this.rootStore.loadingOverlayStore.withLoading(async () => {
      const result = await updateThreadAction({
        threadId: thread.id,
        state: next,
      });
      if (!result.ok) {
        toastZodErrorTree(serializedFailureErrorTree(result.failure));
        return;
      }

      await this.applyState(thread.id, next);
    });
  };

  moveToFolder = async (folderId: string, messageId?: string): Promise<void> => {
    const thread = this.thread;
    const context = this.folderContext;
    if (!thread || !context?.canMove || this.movingThreadIds.has(thread.id)) return;

    this.movingThreadIds.add(thread.id);
    try {
      const result = await moveEmailThreadAction({
        threadId: thread.id,
        folderId,
        ...(messageId ? { messageId } : {}),
      });
      if (!result.ok) {
        toastZodErrorTree(result.error);
        return;
      }

      if (result.data.rateLimited) {
        this.toastError("Inbox.folders.moveRateLimited", {
          values: {
            folder: result.data.folderName,
            retryAfter: result.data.retryAfter ?? "",
          },
        });
      } else if (result.data.stoppedMessage) {
        this.toastError("Inbox.folders.moveStopped", {
          values: {
            folder: result.data.folderName,
            moved: String(result.data.movedCount),
            reason: result.data.stoppedMessage,
          },
        });
      } else if (result.data.failedCount > 0) {
        this.toastError("Inbox.folders.movePartial", {
          values: {
            folder: result.data.folderName,
            failed: String(result.data.failedCount),
          },
        });
      } else if (result.data.movedCount === 0) {
        this.toastError("Inbox.folders.moveNothing", {
          values: { folder: result.data.folderName },
        });
      }

      await Promise.all([
        this.rootStore.messagingThreadsStore.refresh(),
        this.thread?.id === thread.id ? this.refresh() : Promise.resolve(),
      ]);
      if (result.data.movedCount > 0 && !result.data.rateLimited && result.data.failedCount === 0) {
        this.toastSuccess(
          this.unavailableThreadId === thread.id ? "Inbox.folders.movedHidden" : "Inbox.folders.moved",
          {
            values: { folder: result.data.folderName },
          },
        );
      }
    } finally {
      runInAction(() => this.movingThreadIds.delete(thread.id));
    }
  };

  markRead = async (): Promise<void> => {
    const thread = this.thread;
    if (!thread || this.rootStore.appMode === "demo" || thread.state !== "unread") return;

    const result = await updateThreadAction({
      threadId: thread.id,
      state: "open",
    });
    if (result.ok) await this.applyState(thread.id, "open");
    else notifyIfWorkspaceChanged(result);
  };

  toggleSharing = async (shared: boolean): Promise<void> => {
    const thread = this.thread;
    if (!thread || this.sharingPending) return;

    const previous = thread.sharedToCrm;
    this.sharingPending = true;
    this.refreshGeneration += 1;
    runInAction(() => {
      thread.sharedToCrm = shared;
    });

    try {
      await this.rootStore.loadingOverlayStore.withLoading(async () => {
        const result = await updateThreadAction({
          threadId: thread.id,
          sharedToCrm: shared,
        });
        runInAction(() => {
          if (this.thread?.id === thread.id) this.thread.sharedToCrm = result.ok ? shared : previous;
        });
        if (!result.ok) {
          if (notifyIfWorkspaceChanged(result)) return;
          this.toastError(
            result.failure.kind === "authorization"
              ? "Inbox.shareToCrmPermissionDenied"
              : "Inbox.shareToCrmUpdateFailed",
          );
          return;
        }
        this.toastSuccess(shared ? "Inbox.shareToCrmSharedToast" : "Inbox.shareToCrmPrivateToast");
      });
    } catch (error) {
      runInAction(() => {
        if (this.thread?.id === thread.id) this.thread.sharedToCrm = previous;
      });
      throw error;
    } finally {
      this.sharingPending = false;
      this.refreshGeneration += 1;
    }
  };

  resyncThread = async (): Promise<void> => {
    const thread = this.thread;
    if (!thread || isDraftThreadId(thread.unipileThreadId)) return;

    await this.rootStore.loadingOverlayStore.withLoading(async () => {
      const result = await resyncThreadAction(thread.id);
      if (!result.ok || !result.data.fetched) {
        if (notifyIfWorkspaceChanged(result)) return;
        if (result.ok && result.data.rateLimited) this.toastRateLimited(result.data.retryAfter);
        else this.toastError("Inbox.resyncThreadFailed");

        return;
      }

      await this.refresh();
      this.toastSuccess("Inbox.resyncThreadDone");
    });
  };

  loadOlderMessages = async (): Promise<void> => {
    const thread = this.thread;
    if (
      !thread ||
      isDraftThreadId(thread.unipileThreadId) ||
      this.rootStore.appMode === "demo" ||
      !this.rootStore.userStore.can(Resource.inboxMessages, Action.update) ||
      this.loadingOlder ||
      this.olderSyncAttempted.has(thread.id)
    )
      return;

    this.olderSyncAttempted.add(thread.id);
    this.loadingOlder = true;
    try {
      const result = await resyncThreadAction(thread.id);
      if (!result.ok || !result.data.fetched) {
        if (notifyIfWorkspaceChanged(result)) return;
        if (result.ok && result.data.rateLimited) this.toastRateLimited(result.data.retryAfter);
        return;
      }

      await this.refresh();
    } finally {
      runInAction(() => {
        this.loadingOlder = false;
      });
    }
  };

  applyParticipantRecord = async (threadId: string, identifier: string, records: MessagingAttendee["records"]) => {
    const patch = (participants: MessagingAttendee[]) =>
      participants.map((participant) =>
        participant.identifier === identifier ? { ...participant, records } : participant,
      );

    runInAction(() => {
      if (this.thread && this.thread.id === threadId) {
        this.refreshGeneration += 1;
        this.thread.participants = patch(this.thread.participants);
        this.messages = this.messages.map((message) =>
          message.sender.identifier === identifier ? { ...message, sender: { ...message.sender, records } } : message,
        );
      }
    });
    const list = this.rootStore.messagingThreadsStore;
    const existing = list.items.find((thread) => thread.id === threadId);
    if (existing) {
      await list.upsertItem({
        ...existing,
        participants: patch(existing.participants),
      });
    }
  };

  private toastRateLimited = (retryAfter = RETRY_AFTER_LATER) => {
    this.toastError("Inbox.rateLimited", {
      values: { retryAfter },
      action: {
        labelKey: "Inbox.learnMore",
        href: `/${this.rootStore.localeStore.locale}${MESSAGING_RATE_LIMITS_DOCS_PATH}`,
      },
    });
  };

  private applyState = async (threadId: string, state: MessagingThreadState) => {
    runInAction(() => {
      if (this.thread && this.thread.id === threadId) {
        this.refreshGeneration += 1;
        this.thread.state = state;
      }
    });
    const list = this.rootStore.messagingThreadsStore;
    const existing = list.items.find((thread) => thread.id === threadId);
    if (existing) await list.upsertItem({ ...existing, state });
    await list.refreshUnreadCount();
  };
}
