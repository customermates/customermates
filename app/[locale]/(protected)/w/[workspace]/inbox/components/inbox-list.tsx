"use client";

import { ConnectChannelButton } from "@/components/channels/connect-channel-menu";
import type { MessagingThread } from "@/ee/messaging/messaging.schema";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { DataViewRequestState } from "@/core/base/base-data-view.store";
import type { ReactNode } from "react";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Cable, GalleryHorizontalEnd, Inbox, RefreshCw } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Action, Resource } from "@/generated/prisma";
import { ForbiddenError } from "@/core/errors/app-errors";

import { AgentStarterActions } from "@/app/components/agent-chat/suggested-questions";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { cn } from "@/core/utils/cn";
import { Button } from "@/components/ui/button";
import { DataViewToolbar } from "@/components/data-view/data-view-toolbar";
import { DataViewPagination } from "@/components/data-view/header/data-view-pagination";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { TopBarPrimaryButton } from "@/components/shared/top-bar-action-buttons";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { PageState } from "@/components/page-state/page-state";
import { resolveDataViewPageState, type DataViewPageState } from "@/components/data-view/data-view-state";

import { InboxPageSkeleton } from "./inbox-page-skeleton";
import { ThreadRow } from "./thread-row";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { settingsHref } from "@/core/navigation/settings-routes";

type Props = {
  canConnect: boolean;
  threads: GetResult<MessagingThread>;
  selectedThreadId: string | null;
  locked?: boolean;
};

type InboxListPageState = DataViewPageState | "locked";

let didAutoScrollToThread = false;
let savedListScrollTop = 0;

const InboxListContent = observer(({ canConnect, threads, selectedThreadId, locked = false }: Props) => {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { messagingThreadsStore, connectedAccountsStore, draftReviewStore, userStore } = useRootStore();
  const canUpdate = userStore.can(Resource.inboxMessages, Action.update);
  const draftCount = !locked && userStore.can(Resource.inboxMessages, Action.create) ? draftReviewStore.openCount : 0;

  useEffect(() => {
    if (locked) return;
    void connectedAccountsStore.ensureLoaded().catch((error) => {
      if (!(error instanceof ForbiddenError)) toast.error(t("Common.notifications.unexpectedError"));
    });
  }, [connectedAccountsStore, locked, t]);
  const channelsNeedingAction = connectedAccountsStore.needsActionCount;

  const isRefreshing = messagingThreadsStore.isRefreshing || messagingThreadsStore.isRefreshingInbox;
  const items = messagingThreadsStore.isReady ? messagingThreadsStore.items : threads.items;
  const pagination = messagingThreadsStore.isReady ? messagingThreadsStore.pagination : threads.pagination;
  const searchTerm = messagingThreadsStore.isReady ? messagingThreadsStore.searchTerm : threads.searchTerm;
  const filters = messagingThreadsStore.isReady ? messagingThreadsStore.filters : threads.filters;
  const hasActiveQuery = Boolean(searchTerm?.trim()) || (filters?.length ?? 0) > 0;
  const request: DataViewRequestState = isRefreshing
    ? { status: "refreshing" }
    : messagingThreadsStore.isReady
      ? messagingThreadsStore.dataRequest
      : { status: "ready" };
  const pageState: InboxListPageState = locked
    ? "locked"
    : resolveDataViewPageState({
        explicitlyUnpaginated: pagination === undefined,
        hasActiveQuery,
        itemCount: items.length,
        request,
        total: pagination?.total,
      });
  const channelsInMenu = useIsMobile() && draftCount > 0;
  const topBarNode = useMemo(() => {
    if (locked) return null;
    const channels = {
      count: channelsNeedingAction,
      href: settingsHref("connections"),
      icon: Cable,
      label: t("ConnectedAccountsCard.title"),
    };

    return (
      <div className="flex items-center gap-1">
        <DataViewToolbar
          actions={[
            ...(canUpdate
              ? [
                  {
                    id: "refresh",
                    icon: RefreshCw,
                    label: t("Common.actions.refresh"),
                    busy: isRefreshing,
                    onClick: () => messagingThreadsStore.refreshInbox(),
                  },
                ]
              : []),
            ...(canConnect && channelsInMenu ? [{ id: "channels", ...channels }] : []),
          ]}
          searchLabel={t("Common.filters.searchFields.inbox")}
          showDisplayOptions={false}
          store={messagingThreadsStore}
        />

        {draftCount > 0 && (
          <TopBarPrimaryButton
            anchorId="inbox-review-drafts"
            count={draftCount}
            icon={GalleryHorizontalEnd}
            label={t("Inbox.draftReview.title")}
            variant="secondary"
            onClick={draftReviewStore.open}
          />
        )}

        {canConnect && !channelsInMenu && <TopBarPrimaryButton {...channels} />}
      </div>
    );
  }, [
    isRefreshing,
    messagingThreadsStore,
    t,
    channelsInMenu,
    channelsNeedingAction,
    canConnect,
    canUpdate,
    locked,
    draftCount,
    draftReviewStore,
  ]);
  useSetTopBarActions(topBarNode);

  function selectThread(threadId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("threadId", threadId);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const listRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;

    if (didAutoScrollToThread) el.scrollTop = savedListScrollTop;

    const save = () => {
      savedListScrollTop = el.scrollTop;
    };
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, []);

  useEffect(() => {
    if (didAutoScrollToThread || items.length === 0) return;
    didAutoScrollToThread = true;
    if (!selectedThreadId) return;

    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-thread-id="${selectedThreadId}"]`);
    if (!list || !row) return;

    requestAnimationFrame(() => {
      const top = list.scrollTop + row.getBoundingClientRect().top - list.getBoundingClientRect().top;
      list.scrollTo({ behavior: "smooth", top });
    });
  }, [items.length, selectedThreadId]);

  let listBody: ReactNode;
  switch (pageState) {
    case "locked":
      listBody = <InboxPageSkeleton animated={false} view="list" />;
      break;
    case "loading":
      listBody = (
        <PageState
          background={<InboxPageSkeleton view="list" />}
          className="h-full"
          label={t("PageState.loading")}
          state="loading"
        />
      );
      break;
    case "error":
      listBody = (
        <PageState
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => messagingThreadsStore.setQueryOptions({ forceRefresh: true })}
            >
              {t("ErrorCard.retry")}
            </Button>
          }
          className="h-full"
          description={t("ErrorCard.contactSupport")}
          state="error"
          title={t("ErrorCard.title")}
        />
      );
      break;
    case "filtered-empty":
      listBody = (
        <PageState
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => messagingThreadsStore.setQueryOptions({ filters: [], searchTerm: "" })}
            >
              {t("Common.emptyState.clearFilters")}
            </Button>
          }
          description={t("Common.emptyState.genericFilteredBody")}
          icon={Inbox}
          state="empty"
          title={t("Common.emptyState.filteredTitle")}
        />
      );
      break;
    case "true-empty":
      listBody = (
        <PageState
          action={
            <AgentStarterActions
              fallback={
                canConnect ? (
                  <ConnectChannelButton id="inbox-connect-channel" label={t("ConnectedAccountsCard.connectAccount")} />
                ) : undefined
              }
              pageId="inbox"
              state="empty"
              surface="page"
            />
          }
          background={<InboxPageSkeleton animated={false} view="list" />}
          className="h-full"
          description={t("Inbox.emptyState")}
          icon={Cable}
          state="empty"
          title={t("Common.emptyState.genericTitle")}
        />
      );
      break;
    case "content":
      listBody = (
        <ul aria-label={t("NavigationBar.inbox")}>
          {items.map((thread) => (
            <li key={thread.id} className="group/thread">
              <ThreadRow
                selected={thread.id === selectedThreadId}
                thread={thread}
                onClick={() => selectThread(thread.id)}
              />
            </li>
          ))}
        </ul>
      );
      break;
    default: {
      const exhaustive: never = pageState;
      listBody = exhaustive;
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div
        ref={listRef}
        className={cn(
          "flex-1 overflow-y-auto",
          pageState === "content" && "animate-page-result-in motion-reduce:animate-none",
        )}
        id="inbox-thread-list"
      >
        {listBody}
      </div>

      {pageState === "content" && <DataViewPagination store={messagingThreadsStore} />}
    </div>
  );
});

export const InboxList = serverRenderedClient(InboxListContent);
