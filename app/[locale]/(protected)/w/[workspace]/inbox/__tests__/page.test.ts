import type { ReactElement } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createZodError } from "@/core/validation/validation.utils";

const mocks = vi.hoisted(() => ({
  getAccountsState: vi.fn(),
  getThread: vi.fn(),
  getThreads: vi.fn(),
  listReviewDrafts: vi.fn(),
  readSurfaceParams: vi.fn(),
  requireAccess: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers({ "x-cm-workspace": "acme" })) }));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn().mockResolvedValue("de"),
  getTranslations: vi.fn().mockResolvedValue((key: string) => key),
}));
vi.mock("@/env", () => ({ env: { APP_MODE: "cloud" } }));
vi.mock("@/features/auth/next/require", () => ({ requireAccess: mocks.requireAccess }));
vi.mock("@/core/data-view/next/read-surface-params", () => ({ readSurfaceParams: mocks.readSurfaceParams }));
vi.mock("@/core/di", () => ({
  getGetMessagingThreadInteractor: () => ({ invoke: mocks.getThread }),
  getGetMessagingThreadsInteractor: () => ({ invoke: mocks.getThreads }),
  getGetMessagingAccountsStateInteractor: () => ({ invoke: mocks.getAccountsState }),
  getListReviewDraftsInteractor: () => ({ invoke: mocks.listReviewDrafts }),
}));
vi.mock("@/components/shared/page-container", () => ({ PageContainer: "page-container" }));
vi.mock("@/app/components/upsell/messaging-upsell-overlay", () => ({
  MessagingUpsellOverlay: "messaging-upsell-overlay",
}));
vi.mock("../components/inbox-list", () => ({ InboxList: "inbox-list" }));
vi.mock("../components/inbox-surface", () => ({ InboxSurface: "inbox-surface" }));
vi.mock("../components/thread-panel", () => ({ ThreadPanel: "thread-panel" }));

import InboxPage, { generateMetadata } from "../page";

const threadId = "17000000-0000-4000-8000-000000000015";

const state = (data: Record<string, unknown>) => ({ ok: true, data });

async function renderPage() {
  return (await InboxPage({ searchParams: Promise.resolve({ threadId }) })) as ReactElement<{
    children: ReactElement<Record<string, unknown>>;
  }>;
}

describe("the title of the browser tab", () => {
  const title = (params: Record<string, string>) => generateMetadata({ searchParams: Promise.resolve(params) });

  it("names the open conversation and the page", async () => {
    mocks.getThread.mockResolvedValue(
      state({
        thread: {
          type: "single",
          name: null,
          subject: "Offer for spring",
          provider: "google",
          participants: [],
          isOwner: true,
        },
      }),
    );

    expect(await title({ threadId })).toEqual({ title: "Offer for spring · NavigationBar.inbox" });
  });

  it("names the page while no conversation is open or it cannot be read", async () => {
    mocks.getThread.mockResolvedValue({ ok: false, error: createZodError("threadNotFound") });

    expect(await title({})).toEqual({ title: "NavigationBar.inbox" });
    expect(await title({ threadId })).toEqual({ title: "NavigationBar.inbox" });
  });
});

describe("InboxPage subscription lock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readSurfaceParams.mockResolvedValue({});
    mocks.getThread.mockResolvedValue({ ok: false, error: createZodError("paidSubscriptionRequired") });
    mocks.getThreads.mockResolvedValue({ ok: false, error: createZodError("paidSubscriptionRequired") });
    mocks.listReviewDrafts.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
  });

  it("renders the refusal overlay instead of loading threads while the subscription is unusable", async () => {
    mocks.getAccountsState.mockResolvedValue(state({ state: "locked", reason: "subscription" }));

    const page = await renderPage();
    const overlay = page.props.children;

    expect(overlay.type).toBe("messaging-upsell-overlay");
    expect(overlay.props).toMatchObject({ reason: "subscription" });
    expect(mocks.getThreads).not.toHaveBeenCalled();
    expect(mocks.getThread).not.toHaveBeenCalled();
  });

  it("keeps the plan upsell copy on a plan without messaging", async () => {
    mocks.getAccountsState.mockResolvedValue(state({ state: "locked", reason: "plan" }));

    const page = await renderPage();

    expect(page.props.children.type).toBe("messaging-upsell-overlay");
    expect(page.props.children.props).toMatchObject({ reason: "plan" });
    expect(mocks.getThreads).not.toHaveBeenCalled();
  });

  it("loads threads without an overlay when messaging is available", async () => {
    mocks.getAccountsState.mockResolvedValue(state({ state: "available", canConnect: true, accounts: [] }));
    mocks.getThread.mockResolvedValue({ ok: true, data: { thread: { id: threadId } } });
    mocks.getThreads.mockResolvedValue({ ok: true, data: { items: [] } });

    mocks.listReviewDrafts.mockResolvedValue({ ok: true, data: { items: [], total: 7 } });

    const page = await renderPage();

    expect(page.props.children.type).toBe("inbox-surface");
    expect(page.props.children.props).toMatchObject({ draftCount: 7, locked: false });
    expect(mocks.listReviewDrafts).toHaveBeenCalledWith({ countOnly: true });
    expect(mocks.getThreads).toHaveBeenCalledOnce();
    expect(mocks.getThread).toHaveBeenCalledWith({ threadId });
  });

  it("opens the inbox without a drafts button when the draft count cannot be read", async () => {
    mocks.getAccountsState.mockResolvedValue(state({ state: "available", canConnect: true, accounts: [] }));
    mocks.getThread.mockResolvedValue({ ok: true, data: { thread: { id: threadId } } });
    mocks.getThreads.mockResolvedValue({ ok: true, data: { items: [] } });
    mocks.listReviewDrafts.mockResolvedValue({ ok: false, error: createZodError("paidSubscriptionRequired") });

    const page = await renderPage();

    expect(page.props.children.props).toMatchObject({ draftCount: 0 });
  });

  it("redirects a request for the latest thread to the newest thread in the same locale and keeps other parameters", async () => {
    mocks.getAccountsState.mockResolvedValue(state({ state: "available", canConnect: true, accounts: [] }));
    mocks.getThreads.mockResolvedValue({ ok: true, data: { items: [{ id: threadId }] } });

    await expect(
      InboxPage({ searchParams: Promise.resolve({ agentChat: "closed", threadId: "latest" }) }),
    ).rejects.toThrow(`REDIRECT:/de/w/acme/inbox?agentChat=closed&threadId=${threadId}`);
    expect(mocks.getThread).not.toHaveBeenCalled();
  });

  it("redirects to the plain list when the latest thread is requested but none exist", async () => {
    mocks.getAccountsState.mockResolvedValue(state({ state: "available", canConnect: true, accounts: [] }));
    mocks.getThreads.mockResolvedValue({ ok: true, data: { items: [] } });

    await expect(InboxPage({ searchParams: Promise.resolve({ threadId: "latest" }) })).rejects.toThrow(
      "REDIRECT:/de/w/acme/inbox",
    );
    expect(mocks.getThread).not.toHaveBeenCalled();
  });
});
