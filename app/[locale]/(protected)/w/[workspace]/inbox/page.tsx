import type { Metadata } from "next";

import { cache } from "react";
import { getTranslations } from "next-intl/server";

import { Resource } from "@/generated/prisma";

import { InboxList } from "./components/inbox-list";
import { InboxSurface } from "./components/inbox-surface";
import { ThreadPanel } from "./components/thread-panel";
import { INBOX_SPLIT_CLASS_NAME } from "./components/inbox-geometry";

import {
  getGetMessagingAccountsStateInteractor,
  getGetMessagingThreadInteractor,
  getGetMessagingThreadsInteractor,
  getListReviewDraftsInteractor,
} from "@/core/di";
import { isPrefetch, openedTitle } from "@/core/navigation/next/page-title";
import { deriveThreadDisplay } from "@/ee/messaging/thread-display";
import { requireAccess } from "@/features/auth/next/require";
import { readSurfaceParams } from "@/core/data-view/next/read-surface-params";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { redirect } from "next/navigation";
import { appRedirectHref } from "@/features/auth/next/app-redirect";
import { PageContainer } from "@/components/shared/page-container";
import { MessagingUpsellOverlay } from "@/app/components/upsell/messaging-upsell-overlay";
import { env } from "@/env";
import { cn } from "@/core/utils/cn";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

const LATEST_THREAD_ID = "latest";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const readThread = cache((threadId: string) => getGetMessagingThreadInteractor().invoke({ threadId }));

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const t = await getTranslations();
  const page = t("NavigationBar.inbox");
  const { threadId } = await searchParams;
  const opened = typeof threadId === "string" && threadId !== LATEST_THREAD_ID ? threadId : null;
  if (!opened || env.APP_MODE === "self-hosted" || (await isPrefetch())) return { title: page };
  await requireAccess({ resource: Resource.inboxMessages });
  const found = await readThread(opened);
  return { title: found.ok ? openedTitle(deriveThreadDisplay(found.data.thread, t).displayName, page) : page };
}

export default async function InboxPage({ searchParams }: Props) {
  await requireAccess({ resource: Resource.inboxMessages });

  if (env.APP_MODE === "self-hosted") redirect(await appRedirectHref("/dashboard"));

  const messaging = await unwrapPage(getGetMessagingAccountsStateInteractor().invoke());
  const locked = messaging.state !== "available";
  const canConnect = messaging.state === "available" && messaging.canConnect;

  const { threadId: threadIdRaw, ...listParams } = await searchParams;
  const requestedThreadId = !locked && typeof threadIdRaw === "string" ? threadIdRaw : null;
  const threadParams = await readSurfaceParams(SURFACE.messagingThreads, listParams);

  const [threads, drafts] = locked
    ? [{ items: [] }, null]
    : await Promise.all([
        unwrapPage(getGetMessagingThreadsInteractor().invoke(threadParams)),
        getListReviewDraftsInteractor().invoke({ countOnly: true }),
      ]);
  const draftCount = drafts?.ok ? drafts.data.total : 0;

  if (requestedThreadId === LATEST_THREAD_ID) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(listParams)) if (typeof value === "string") query.set(key, value);
    const latestThreadId = threads.items[0]?.id;
    if (latestThreadId) query.set("threadId", latestThreadId);
    const search = query.toString();
    redirect(await appRedirectHref(search ? `/inbox?${search}` : "/inbox"));
  }

  const threadId = requestedThreadId;

  const threadResult = threadId ? await readThread(threadId) : null;

  if (threadResult && !threadResult.ok) redirect(await appRedirectHref("/inbox"));

  const threadDetail = threadResult?.ok ? threadResult.data : null;

  const content = (
    <InboxSurface draftCount={draftCount} locked={locked} threads={threads}>
      <div className={cn("flex min-h-0 flex-1", INBOX_SPLIT_CLASS_NAME)}>
        <div className={cn("min-h-0 min-w-0 flex-1 lg:border-r lg:border-border", threadId && "hidden lg:block")}>
          <InboxList canConnect={canConnect} locked={locked} selectedThreadId={threadId} threads={threads} />
        </div>

        <div className={cn("min-h-0 min-w-0 flex-1", !threadId && "hidden lg:block")}>
          <ThreadPanel locked={locked} threadDetail={threadDetail} />
        </div>
      </div>
    </InboxSurface>
  );

  if (!locked) return <PageContainer padded={false}>{content}</PageContainer>;

  return (
    <PageContainer padded={false}>
      <MessagingUpsellOverlay
        reason={messaging.state === "locked" && messaging.reason === "subscription" ? "subscription" : "plan"}
      >
        {content}
      </MessagingUpsellOverlay>
    </PageContainer>
  );
}
