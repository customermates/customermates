import type { RootStore } from "@/core/stores/root.store";
import type { NotificationDto, NotificationInbox } from "@/features/notifications/notification.schema";

import { makeObservable, observable, runInAction } from "mobx";

import {
  getNotificationsAction,
  markNotificationsReadAction,
} from "@/app/components/notifications/notification-actions";
import { actionData } from "@/core/utils/action-data";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

import { appendOlderPage, markItemsRead, mergeNewestPage, NOTIFICATIONS_PAGE_SIZE } from "./notifications-page-model";

export class NotificationsStore {
  items: NotificationDto[] = [];
  nextBefore: string | null = null;
  unreadCount: number | null = null;
  hasLoaded = false;
  isLoadingMore = false;
  isMarking = false;
  private unreadCountGeneration = 0;
  private mutationGeneration = 0;
  private readInDemo: ReadonlySet<string> | "all" = new Set();

  constructor(private root: RootStore) {
    makeObservable(this, {
      items: observable.ref,
      nextBefore: observable,
      unreadCount: observable,
      hasLoaded: observable,
      isLoadingMore: observable,
      isMarking: observable,
    });
  }

  hydrate(serverInbox: NotificationInbox) {
    const inbox = this.keepDemoReads(serverInbox);
    this.mutationGeneration += 1;
    runInAction(() => {
      this.items = inbox.items;
      this.nextBefore = inbox.nextBefore;
      this.unreadCount = inbox.unreadCount;
      this.hasLoaded = true;
    });
  }

  refreshUnreadCount = async (): Promise<void> => {
    const generation = ++this.unreadCountGeneration;
    const mutation = this.mutationGeneration;
    const inbox = this.keepDemoReads(await actionData(getNotificationsAction({ limit: 1 })));
    if (generation !== this.unreadCountGeneration || mutation !== this.mutationGeneration) return;
    runInAction(() => (this.unreadCount = inbox.unreadCount));
  };

  refreshNewest = async (): Promise<void> => {
    const mutation = this.mutationGeneration;
    const inbox = this.keepDemoReads(await actionData(getNotificationsAction({ limit: NOTIFICATIONS_PAGE_SIZE })));
    if (mutation !== this.mutationGeneration) return;
    const merged = mergeNewestPage(this, inbox);
    runInAction(() => {
      this.items = merged.items;
      this.nextBefore = merged.nextBefore;
      this.unreadCount = inbox.unreadCount;
      this.hasLoaded = true;
    });
  };

  loadMore = async (): Promise<void> => {
    const before = this.nextBefore;
    if (!before || this.isLoadingMore) return;
    const mutation = this.mutationGeneration;
    runInAction(() => (this.isLoadingMore = true));
    try {
      const inbox = this.keepDemoReads(
        await actionData(getNotificationsAction({ limit: NOTIFICATIONS_PAGE_SIZE, before })),
      );
      if (mutation !== this.mutationGeneration) return;
      const merged = appendOlderPage(this, inbox);
      runInAction(() => {
        this.items = merged.items;
        this.nextBefore = merged.nextBefore;
        this.unreadCount = inbox.unreadCount;
      });
    } finally {
      runInAction(() => (this.isLoadingMore = false));
    }
  };

  markRead = async (ids: readonly string[]): Promise<void> => {
    const unread = new Set(this.items.filter((item) => !item.read && ids.includes(item.id)).map((item) => item.id));
    if (unread.size === 0) return;
    await this.mark({ ids: [...unread] }, (marked) => {
      this.items = markItemsRead(this.items, unread);
      this.unreadCount = Math.max(0, (this.unreadCount ?? 0) - marked);
    });
  };

  markAllRead = async (): Promise<void> => {
    await this.mark({ all: true }, () => {
      this.items = markItemsRead(this.items, "all");
      this.unreadCount = 0;
    });
  };

  private keepDemoReads(inbox: NotificationInbox): NotificationInbox {
    const read = this.readInDemo;
    if (read !== "all" && read.size === 0) return inbox;
    return {
      ...inbox,
      items: markItemsRead(inbox.items, read),
      unreadCount: read === "all" ? 0 : Math.max(0, inbox.unreadCount - read.size),
    };
  }

  private async mark(input: { ids: string[] } | { all: true }, apply: (marked: number) => void) {
    this.mutationGeneration += 1;
    if (this.root.appMode === "demo") {
      const ids = "ids" in input ? input.ids : [];
      this.readInDemo = "all" in input || this.readInDemo === "all" ? "all" : new Set([...this.readInDemo, ...ids]);
      return runInAction(() => apply(ids.length));
    }

    runInAction(() => (this.isMarking = true));
    try {
      const result = await markNotificationsReadAction(input);
      if (!result.ok) {
        toastZodErrorTree(result.error);
        return;
      }
      this.mutationGeneration += 1;
      runInAction(() => apply(result.data.marked));
    } finally {
      runInAction(() => (this.isMarking = false));
    }
  }
}
