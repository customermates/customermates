import { autorun, observable, runInAction } from "mobx";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentContextAttachment } from "@/ee/agent-chat/agent-context";
import en from "@/i18n/locales/en.json";

const englishTranslator = createTranslator({
  locale: "en",
  messages: en,
}) as unknown as (key: string) => string;

const actionsMock = vi.hoisted(() => ({
  archiveAgentConversationAction: vi.fn(),
  cancelAgentTurnAction: vi.fn(),
  deleteAgentConversationAction: vi.fn(),
  getAgentConfigAction: vi.fn(),
  getAgentConversationAction: vi.fn(),
  listAgentConversationsAction: vi.fn(),
  markAgentConversationReadAction: vi.fn(),
  restoreAgentConversationAction: vi.fn(),
  respondToApprovalAction: vi.fn(),
  respondToUiCommandAction: vi.fn(),
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const captureApplicationErrorMock = vi.hoisted(() => vi.fn());
const reportApplicationErrorMock = vi.hoisted(() => vi.fn());
const notifyWorkspaceChangedMock = vi.hoisted(() => vi.fn());

vi.mock("../actions", () => actionsMock);
vi.mock(import("@/core/utils/time-zone"), async (importOriginal) => ({
  ...(await importOriginal()),
  knownBrowserTimeZone: () => "Pacific/Auckland",
}));
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/core/errors/report-application-error", () => ({
  captureApplicationError: captureApplicationErrorMock,
  reportApplicationError: reportApplicationErrorMock,
  notifyWorkspaceChanged: notifyWorkspaceChangedMock,
}));
vi.mock("@/core/errors/workspace-changed-notice", async () => {
  const { isWorkspaceChangedError, isWorkspaceChangedFailure } = await import("@/core/errors/workspace-changed");
  return {
    hasWorkspaceChanged: () => notifyWorkspaceChangedMock.mock.calls.length > 0,
    notifyIfWorkspaceChanged: (value: unknown) => {
      const changed = isWorkspaceChangedFailure(value) || isWorkspaceChangedError(value);
      if (changed) notifyWorkspaceChangedMock();
      return changed;
    },
  };
});

import { AgentChatStore, type AgentChatItem } from "../agent-chat.store";
import { AgentUiControlStore } from "../agent-ui-control.store";

const CONFIG = {
  enabled: true as const,
  usage: {
    hasAllowance: true,
    usedPct: 2,
    multiplier: 3,
    plan: "pro" as const,
    resetAt: new Date("2026-09-01T00:00:00Z"),
    recentTurnPct: 0.2,
    blockedReason: null,
  },
  counts: {
    records: false,
    ownRecords: false,
    routines: false,
    wiki: false,
    widgets: false,
    connectedAccounts: false,
  },
  conversationId: null,
  conversations: [],
  archivedConversations: [],
  conversationNextCursor: null,
  archivedConversationNextCursor: null,
};

const WORKSPACE_CHANGED = {
  ok: false as const,
  code: "workspaceChanged",
  error: { errors: [], digest: "CUSTOMERMATES_WORKSPACE_CHANGED" },
};
const WORKSPACE_CHANGED_ERROR = Object.assign(new Error("redacted"), { digest: "CUSTOMERMATES_WORKSPACE_CHANGED" });

const CONTACTS_VIEW_CONTEXT = {
  reference: {
    kind: "dataView",
    surfaceKey: "records:10000000-0000-4000-8000-000000000101",
    viewKey: "__all__",
    requestedAction: "update",
  },
  label: "All contacts",
} as const satisfies AgentContextAttachment;

const DEALS_VIEW_CONTEXT = {
  reference: {
    kind: "dataView",
    surfaceKey: "records:10000000-0000-4000-8000-000000000012",
    requestedAction: "create",
  },
  label: "New deal view",
} as const satisfies AgentContextAttachment;

function recordContext(index: number, label = `Contact ${index}`): AgentContextAttachment {
  return {
    reference: {
      kind: "record",
      typeId: "10000000-0000-4000-8000-000000000001",
      recordId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    },
    label,
  };
}

function root(
  uiOverrides: Record<string, unknown> = {},
  user: { id: string; companyId: string } = {
    id: "user-1",
    companyId: "company-1",
  },
) {
  const refreshStore = () => ({
    refresh: vi.fn().mockResolvedValue(undefined),
  });
  return {
    userStore: { user },
    localeStore: {
      locale: "en",
      translation: null,
      getTranslation: englishTranslator,
    },
    contactsStore: refreshStore(),
    organizationsStore: refreshStore(),
    dealsStore: refreshStore(),
    servicesStore: refreshStore(),
    tasksStore: refreshStore(),
    widgetsStore: refreshStore(),
    messagingThreadsStore: refreshStore(),
    agentUiControlStore: {
      navigate: vi.fn().mockResolvedValue({ ok: true, result: "Navigated to /routines." }),
      highlight: vi.fn().mockReturnValue({ ok: true, result: "Highlighted automations-add." }),
      startGuidedTour: vi.fn().mockReturnValue({ ok: true, result: "Tour started." }),
      ...uiOverrides,
    },
  };
}

const demoRoot = () => ({ ...root(), appMode: "demo" });

function stubBrowser(
  pathname = "/",
  {
    hostname = "localhost",
    search = "",
    values = new Map<string, string>(),
    width = 1440,
  }: { hostname?: string; search?: string; values?: Map<string, string>; width?: number } = {},
) {
  vi.stubGlobal("window", {
    location: { hostname, pathname, search },
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
    matchMedia: (query: string) => ({ matches: width >= 16 * Number(/^\(min-width: (\d+)rem\)$/.exec(query)?.[1]) }),
  });
  return values;
}

function rejectFetchWhenAborted(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) {
      reject(new Error("Expected the request to carry an abort signal."));
      return;
    }
    const rejectAbort = () =>
      reject(signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"));
    if (signal.aborted) rejectAbort();
    else signal.addEventListener("abort", rejectAbort, { once: true });
  });
}

function streamEventsUntilAborted(events: readonly Record<string, unknown>[], init?: RequestInit): Promise<Response> {
  const encoder = new TextEncoder();
  return Promise.resolve(
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode([...events.map((event) => `data: ${JSON.stringify(event)}`), ""].join("\n\n")),
          );
          init?.signal?.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")), {
            once: true,
          });
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    ),
  );
}

describe("AgentChatStore", () => {
  it("waits for pending view saves before admitting the assistant turn", async () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const store = new AgentChatStore(root() as never);
    let resolveSave!: () => void;
    const save = new Promise<void>((resolve) => {
      resolveSave = resolve;
    });
    store.viewContext.register(
      "/en/records/10000000-0000-4000-8000-000000000101",
      () => ({ surfaceKey: "records:10000000-0000-4000-8000-000000000101", viewKey: "__all__" }),
      () => save,
    );
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('data: {"seq":0,"type":"turn_done","isError":false,"affectedResources":[]}\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    const sending = store.sendMessage("Create a view");
    expect(fetchMock).not.toHaveBeenCalled();
    resolveSave();
    await sending;
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("sends the active saved-view identity and preserves an explicit retry target", async () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const store = new AgentChatStore(root() as never);
    store.viewContext.register("/en/records/10000000-0000-4000-8000-000000000101", () => ({
      surfaceKey: "records:10000000-0000-4000-8000-000000000101",
      viewKey: "__all__",
    }));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response('data: {"type":"turn_done","isError":false,"affectedResources":[]}\n\n', {
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    );
    await store.sendMessage("Create a view");
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).pageContext.route).toBe(
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101",
    );
    await store.sendMessage("Retry", {
      pageRoute:
        "/en/records/10000000-0000-4000-8000-000000000103?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000103",
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).pageContext.route).toBe(
      "/en/records/10000000-0000-4000-8000-000000000103?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000103",
    );
  });

  it.each(["rejected", "stalled"])("does not admit a turn after a %s view save", async (failure) => {
    vi.useFakeTimers();
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const store = new AgentChatStore(root() as never);
    store.viewContext.register(
      "/en/records/10000000-0000-4000-8000-000000000101",
      () => ({ surfaceKey: "records:10000000-0000-4000-8000-000000000101", viewKey: "__all__" }),
      () => (failure === "rejected" ? Promise.reject(new Error("Save failed")) : new Promise<void>(() => undefined)),
    );
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const sending = store.sendMessage("Create a view");
    await vi.advanceTimersByTimeAsync(15001);
    await sending;
    expect(store.isWorking).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops stale URL overrides only after a successful saved-view mutation", async () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: {
        pathname: "/en/records/10000000-0000-4000-8000-000000000101",
        href: "http://localhost:4016/en/records/10000000-0000-4000-8000-000000000101?view=old&searchTerm=old&contact=keep",
      },
      history: { replaceState },
    });
    const store = new AgentChatStore(root() as never);
    store.viewContext.register("/en/records/10000000-0000-4000-8000-000000000101", () => ({
      surfaceKey: "records:10000000-0000-4000-8000-000000000101",
      viewKey: "__all__",
    }));
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(
          [
            {
              type: "activity",
              id: "view-write",
              activity: {
                kind: "views.configure",
                risk: "write",
                affectedResources: [],
                viewSurfaceKey: "records:10000000-0000-4000-8000-000000000101",
                viewAction: "update",
                viewKey: "__all__",
              },
            },
            { type: "activity_result", id: "view-write", isError: false },
            { type: "turn_done", isError: false, affectedResources: [], hasSuccessfulMutation: true },
          ]
            .map((event, seq) => `data: ${JSON.stringify({ ...event, seq })}\n\n`)
            .join(""),
          { headers: { "content-type": "text/event-stream" } },
        ),
      ),
    );
    await store.sendMessage("Update this view");
    expect(store.hasPendingRouteReload).toBe(true);
    store.prepareViewReload();
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      "/en/records/10000000-0000-4000-8000-000000000101?contact=keep&view=__all__",
    );
    replaceState.mockClear();
    store.prepareViewReload();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("drops stale URL overrides when the saved-view activity result was missed before terminal success", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: {
        pathname: "/en/records/10000000-0000-4000-8000-000000000101",
        href: "http://localhost:4016/en/records/10000000-0000-4000-8000-000000000101?view=old&viewMode=list&filters=old&contact=keep",
      },
      history: { replaceState },
    });
    const store = new AgentChatStore(root() as never);
    store.viewContext.register("/en/records/10000000-0000-4000-8000-000000000101", () => ({
      surfaceKey: "records:10000000-0000-4000-8000-000000000101",
      viewKey: "__all__",
    }));
    const handleEvent = (store as unknown as { handleEvent: (event: Record<string, unknown>) => void }).handleEvent;

    handleEvent({
      seq: 0,
      type: "activity",
      id: "view-write-with-missed-result",
      activity: {
        kind: "views.configure",
        risk: "write",
        affectedResources: [],
        viewSurfaceKey: "records:10000000-0000-4000-8000-000000000101",
        viewAction: "update",
        viewKey: "__all__",
      },
    });
    handleEvent({
      seq: 1,
      type: "turn_done",
      isError: false,
      terminalCode: "completed",
      affectedResources: [],
      hasSuccessfulMutation: true,
    });

    expect(store.hasPendingRouteReload).toBe(true);
    store.prepareViewReload();
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      "/en/records/10000000-0000-4000-8000-000000000101?contact=keep&view=__all__",
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    actionsMock.getAgentConfigAction.mockResolvedValue({
      ok: true,
      data: CONFIG,
    });
    actionsMock.cancelAgentTurnAction.mockResolvedValue({
      ok: true,
      data: { cancelling: true },
    });
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        activeTurn: false,
        messages: [],
        nextCursor: null,
      },
    });
    actionsMock.respondToApprovalAction.mockResolvedValue({
      ok: true,
      data: { resolved: true, resumed: true },
    });
    actionsMock.respondToUiCommandAction.mockResolvedValue({
      ok: true,
      data: { resolved: true, resumed: true },
    });
    actionsMock.listAgentConversationsAction.mockResolvedValue({
      ok: true,
      data: {
        active: { conversations: [], nextCursor: null },
        archived: { conversations: [], nextCursor: null },
      },
    });
    actionsMock.markAgentConversationReadAction.mockResolvedValue({
      ok: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses one toggle action for opening and closing the assistant", () => {
    const store = new AgentChatStore(root() as never);

    store.toggle();
    expect(store.isOpen).toBe(true);

    store.toggle();
    expect(store.isOpen).toBe(false);
  });

  it("restores the user's explicit open and closed state across reloads", async () => {
    const stored = stubBrowser("/en/records/10000000-0000-4000-8000-000000000103");
    const first = new AgentChatStore(root() as never);

    first.open();
    expect(new AgentChatStore(root() as never).isOpen).toBe(true);
    expect([...stored.values()]).toEqual(["true"]);

    first.close();
    await first.loadConfig();

    expect(new AgentChatStore(root() as never).isOpen).toBe(false);
    expect([...stored.values()]).toEqual(["false"]);
  });

  it("scopes the open preference to the current company and user", () => {
    stubBrowser();
    new AgentChatStore(root() as never).open();

    expect(new AgentChatStore(root() as never).isOpen).toBe(true);
    expect(new AgentChatStore(root({}, { id: "user-2", companyId: "company-1" }) as never).isOpen).toBe(false);
    expect(new AgentChatStore(root({}, { id: "user-1", companyId: "company-2" }) as never).isOpen).toBe(false);
  });

  it("re-hydrates the preference when the active identity changes", () => {
    stubBrowser();
    const firstUser = { id: "user-1", companyId: "company-1" };
    const secondUser = { id: "user-2", companyId: "company-1" };
    new AgentChatStore(root({}, secondUser) as never).open();
    const userStore = observable({ user: firstUser });
    const store = new AgentChatStore({ ...root(), userStore } as never);

    expect(store.isOpen).toBe(false);
    runInAction(() => {
      userStore.user = secondUser;
    });
    expect(store.isOpen).toBe(true);

    store.close();
    runInAction(() => {
      userStore.user = firstUser;
    });
    expect(store.isOpen).toBe(false);
  });

  it("keeps Mate closed on an empty dashboard until a starter action is chosen", async () => {
    const stored = stubBrowser("/en/dashboard");
    actionsMock.getAgentConfigAction.mockResolvedValue({
      ok: true,
      data: {
        ...CONFIG,
        counts: {
          ...CONFIG.counts,
          records: true,
          widgets: false,
        },
      },
    });
    const store = new AgentChatStore(root() as never);

    await store.loadConfig();

    expect(store.isOpen).toBe(false);
    expect(stored.size).toBe(0);
  });

  it("does not auto-open a dashboard that already has a widget", async () => {
    const stored = stubBrowser("/en/dashboard");
    actionsMock.getAgentConfigAction.mockResolvedValue({
      ok: true,
      data: { ...CONFIG, counts: { ...CONFIG.counts, widgets: true } },
    });
    const store = new AgentChatStore(root() as never);

    await store.loadConfig();

    expect(store.isOpen).toBe(false);
    expect(stored.size).toBe(0);
  });

  it("opens the composer with a starter prompt without submitting it", () => {
    const stored = stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const store = new AgentChatStore(root() as never);
    store.isHistoryOpen = true;

    store.openWithDraft("Help me create my first contact.");

    expect(store.isOpen).toBe(true);
    expect(store.isHistoryOpen).toBe(false);
    expect(store.composerDraft).toBe("Help me create my first contact.");
    expect(store.items).toEqual([]);
    expect([...stored.values()]).toEqual(["true"]);
  });

  it("leaves history for the already-running selected conversation", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    const store = new AgentChatStore(root() as never);
    store.conversationId = conversationId;
    store.isWorking = true;
    store.isHistoryOpen = true;

    await store.selectConversation(conversationId);

    expect(store.isHistoryOpen).toBe(false);
    expect(actionsMock.getAgentConversationAction).not.toHaveBeenCalled();
  });

  it("deduplicates composer contexts, replaces the selected data view, and enforces the limit", () => {
    const store = new AgentChatStore(root() as never);

    store.addComposerContext(CONTACTS_VIEW_CONTEXT);
    store.addComposerContext(recordContext(1));
    store.addComposerContext(recordContext(1, "Renamed contact"));

    expect(store.composerContexts).toEqual([CONTACTS_VIEW_CONTEXT, recordContext(1, "Renamed contact")]);

    store.addComposerContext(DEALS_VIEW_CONTEXT);
    store.addComposerContext(recordContext(2));
    store.addComposerContext(recordContext(3));
    store.addComposerContext(recordContext(4));
    expect(store.composerContexts).toEqual([
      recordContext(1, "Renamed contact"),
      DEALS_VIEW_CONTEXT,
      recordContext(2),
      recordContext(3),
      recordContext(4),
    ]);

    store.addComposerContext(recordContext(5));
    expect(store.composerContexts).toHaveLength(5);
    expect(store.composerContexts).not.toContainEqual(recordContext(5));
  });

  it("removes composer contexts from the end and clears a removed data view's pinned route", () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const store = new AgentChatStore(root() as never);
    store.addComposerContext(recordContext(1));
    store.addComposerContext(
      CONTACTS_VIEW_CONTEXT,
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update",
    );

    expect(store.removeLastComposerContext()).toBe(true);
    expect(store.composerContexts).toEqual([recordContext(1)]);
    expect(store.removeLastComposerContext()).toBe(true);
    expect(store.composerContexts).toEqual([]);
    expect(store.removeLastComposerContext()).toBe(false);

    store.setComposerDraft("Continue without context");
    const send = vi.spyOn(store, "sendMessage").mockResolvedValue(undefined);
    store.submitDraft();
    expect(send).toHaveBeenCalledWith("Continue without context", {
      contexts: [],
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
    });
  });

  it("prioritizes an exact data-view target when five record contexts are already selected", () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const route =
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update";
    const store = new AgentChatStore(root() as never);
    for (let index = 1; index <= 5; index += 1) store.addComposerContext(recordContext(index));

    store.openWithContextDraft({
      context: CONTACTS_VIEW_CONTEXT,
      draft: "Update this view",
      pageRoute: route,
    });

    expect(store.composerContexts).toEqual([
      recordContext(2),
      recordContext(3),
      recordContext(4),
      recordContext(5),
      CONTACTS_VIEW_CONTEXT,
    ]);
    expect(store.composerContexts).toHaveLength(5);
    expect(store.composerDraft).toBe("Update this view");
  });

  it("opens with context and seeds only a blank composer draft", () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const store = new AgentChatStore(root() as never);
    store.isHistoryOpen = true;

    store.openWithContextDraft({
      context: CONTACTS_VIEW_CONTEXT,
      draft: "Update this view",
      pageRoute:
        "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101",
    });

    expect(store.isOpen).toBe(true);
    expect(store.isHistoryOpen).toBe(false);
    expect(store.composerDraft).toBe("Update this view");
    expect(store.composerContexts).toEqual([CONTACTS_VIEW_CONTEXT]);

    store.setComposerDraft("Keep my unrelated draft");
    store.openWithContextDraft({
      context: DEALS_VIEW_CONTEXT,
      draft: "Create a deal view",
      pageRoute:
        "/en/records/10000000-0000-4000-8000-000000000103?viewSurface=records:10000000-0000-4000-8000-000000000103&viewAction=create",
    });

    expect(store.composerDraft).toBe("Keep my unrelated draft");
    expect(store.composerContexts).toEqual([DEALS_VIEW_CONTEXT]);
  });

  it("dismisses only an untouched context starter while preserving its context and pinned route", () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000103");
    const route =
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update";
    const store = new AgentChatStore(root() as never);
    store.openWithContextDraft({ context: CONTACTS_VIEW_CONTEXT, draft: "Update this view", pageRoute: route });

    expect(store.dismissComposerStarter()).toBe(true);
    expect(store.composerDraft).toBe("");
    expect(store.composerContexts).toEqual([CONTACTS_VIEW_CONTEXT]);
    expect(store.dismissComposerStarter()).toBe(false);

    store.setComposerDraft("Apply my changes");
    const send = vi.spyOn(store, "sendMessage").mockResolvedValue(undefined);
    store.submitDraft();
    expect(send).toHaveBeenCalledWith("Apply my changes", {
      contexts: [CONTACTS_VIEW_CONTEXT],
      pageRoute: route,
    });
  });

  it.each(["Update this view with my changes", "Update this view"])(
    "preserves the user-authored draft %j after editing a context starter",
    (draft) => {
      const store = new AgentChatStore(root() as never);
      store.openWithContextDraft({ context: CONTACTS_VIEW_CONTEXT, draft: "Update this view" });

      store.setComposerDraft(draft);

      expect(store.dismissComposerStarter()).toBe(false);
      expect(store.composerDraft).toBe(draft);
    },
  );

  it("preserves unrelated existing and explicitly opened drafts when dismissing a starter", () => {
    const store = new AgentChatStore(root() as never);
    store.setComposerDraft("Keep my unrelated draft");
    store.openWithContextDraft({ context: CONTACTS_VIEW_CONTEXT, draft: "Update this view" });

    expect(store.dismissComposerStarter()).toBe(false);
    expect(store.composerDraft).toBe("Keep my unrelated draft");

    store.setComposerDraft("");
    store.openWithContextDraft({ context: CONTACTS_VIEW_CONTEXT, draft: "Update this view" });
    store.openWithDraft("Help me create my first contact.");

    expect(store.dismissComposerStarter()).toBe(false);
    expect(store.composerDraft).toBe("Help me create my first contact.");
  });

  it("replaces an untouched starter for a second context action but preserves authored text", () => {
    const store = new AgentChatStore(root() as never);
    store.openWithContextDraft({ context: CONTACTS_VIEW_CONTEXT, draft: "Update this view" });

    store.openWithContextDraft({ context: DEALS_VIEW_CONTEXT, draft: "Create a deal view" });

    expect(store.composerDraft).toBe("Create a deal view");
    expect(store.composerContexts).toEqual([DEALS_VIEW_CONTEXT]);

    store.setComposerDraft("Keep my authored request");
    store.openWithContextDraft({ context: CONTACTS_VIEW_CONTEXT, draft: "Update this view" });

    expect(store.composerDraft).toBe("Keep my authored request");
    expect(store.composerContexts).toEqual([CONTACTS_VIEW_CONTEXT]);
  });

  it("clears a stale pinned route when replacing a data-view context without a route", () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000101");
    const store = new AgentChatStore(root() as never);
    store.addComposerContext(
      CONTACTS_VIEW_CONTEXT,
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update",
    );

    store.addComposerContext(DEALS_VIEW_CONTEXT);
    store.setComposerDraft("Update the selected view");
    const send = vi.spyOn(store, "sendMessage").mockResolvedValue(undefined);
    store.submitDraft();

    expect(send).toHaveBeenCalledWith("Update the selected view", {
      contexts: [DEALS_VIEW_CONTEXT],
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
    });
  });

  it("submits composer contexts with their pinned data-view route and then clears the composer", async () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000103");
    const route =
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          'data: {"seq":0,"type":"turn_done","isError":false,"terminalCode":"completed","affectedResources":[]}\n\n',
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);
    store.openWithContextDraft({ context: CONTACTS_VIEW_CONTEXT, draft: "Update this view", pageRoute: route });

    store.submitDraft();
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      text: "Update this view",
      contexts: [CONTACTS_VIEW_CONTEXT],
      pageContext: { route },
      timeZone: "Pacific/Auckland",
    });
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "user", text: "Update this view", contexts: [CONTACTS_VIEW_CONTEXT] }),
    );
    expect(store.composerDraft).toBe("");
    expect(store.composerContexts).toEqual([]);
    fetchMock.mockRestore();
  });

  it("keeps an explicitly closed Assistant closed on an empty page", async () => {
    stubBrowser("/en/dashboard");
    const first = new AgentChatStore(root() as never);
    first.open();
    first.close();
    await first.loadConfig();

    const reloaded = new AgentChatStore(root() as never);
    await reloaded.loadConfig();

    expect(reloaded.isOpen).toBe(false);
  });

  it("uses an open URL override without changing the saved closed preference", async () => {
    const storageKey = "customermates:agentChat:open:v2:company-1:user-1";
    const values = new Map([[storageKey, "false"]]);
    stubBrowser("/en/dashboard", { search: "?agentChat=open", values });
    const store = new AgentChatStore(root() as never);

    expect(store.isOpen).toBe(true);
    store.close();
    await store.loadConfig();
    expect(store.isOpen).toBe(false);
    expect(values.get(storageKey)).toBe("false");

    expect(new AgentChatStore(root() as never).isOpen).toBe(true);
    stubBrowser("/en/dashboard", { values });
    expect(new AgentChatStore(root() as never).isOpen).toBe(false);
  });

  it("uses a closed URL override without changing the saved open preference or auto-opening", async () => {
    const storageKey = "customermates:agentChat:open:v2:company-1:user-1";
    const values = new Map([[storageKey, "true"]]);
    stubBrowser("/en/dashboard", { search: "?agentChat=closed", values });
    const store = new AgentChatStore(demoRoot() as never);

    expect(store.isOpen).toBe(false);
    await store.loadConfig();
    expect(store.isOpen).toBe(false);

    store.open();
    expect(store.isOpen).toBe(true);
    expect(values.get(storageKey)).toBe("true");
    expect(new AgentChatStore(demoRoot() as never).isOpen).toBe(false);

    stubBrowser("/en/dashboard", { values });
    expect(new AgentChatStore(demoRoot() as never).isOpen).toBe(true);
  });

  it("stays closed on a server of one's own that has demo in its address", async () => {
    stubBrowser("/en/dashboard", { hostname: "demo.customermates.test" });
    const store = new AgentChatStore({ ...root(), appMode: "self-hosted" } as never);

    await store.loadConfig();

    expect(store.isOpen).toBe(false);
  });

  it("ignores a legacy open preference written by empty-page auto-open", async () => {
    const legacyStorageKey = "customermates:agentChat:open:v1:company-1:user-1";
    const values = new Map([[legacyStorageKey, "true"]]);
    stubBrowser("/en/dashboard", { values });
    const store = new AgentChatStore(root() as never);

    await store.loadConfig();

    expect(store.isOpen).toBe(false);
    expect(values.get(legacyStorageKey)).toBe("true");
    expect(values.has("customermates:agentChat:open:v2:company-1:user-1")).toBe(false);
  });

  it.each(["?agentChat=", "?agentChat=OPEN", "?agentChat=open&agentChat=closed"])(
    "ignores the invalid URL override %s",
    async (search) => {
      const values = stubBrowser("/en/profile", { search });
      const store = new AgentChatStore(demoRoot() as never);

      await store.loadConfig();

      expect(store.isOpen).toBe(true);
      expect([...values.values()]).toEqual(["true"]);
    },
  );

  it("starts closed in the demo where the panel would cover the page, and stays open once a visitor opened it", async () => {
    const values = stubBrowser("/en/dashboard", { width: 1023 });
    const store = new AgentChatStore(demoRoot() as never);

    await store.loadConfig();
    expect(store.isOpen).toBe(false);
    expect(values.size).toBe(0);

    stubBrowser("/en/dashboard", { values, width: 1366 });
    await store.loadConfig();
    expect(store.isOpen).toBe(false);

    stubBrowser("/en/dashboard", { values, width: 390 });
    store.open();
    expect(new AgentChatStore(demoRoot() as never).isOpen).toBe(true);
  });

  it("asks for room beside the page as soon as it is known to open, and gives it back when nothing comes", async () => {
    const values = new Map([["customermates:agentChat:open:v2:company-1:user-1", "true"]]);
    stubBrowser("/en/dashboard", { values });
    actionsMock.getAgentConfigAction
      .mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValueOnce({ ok: true, data: CONFIG })
      .mockResolvedValueOnce({ ok: true, data: { enabled: false, upgradePlan: "pro" } });
    const store = new AgentChatStore(root() as never);

    expect(store.takesRoom).toBe(true);
    await store.loadConfig();
    expect(store.takesRoom).toBe(false);
    expect([...values.values()]).toEqual(["true"]);
    await store.loadConfig();
    expect(store.takesRoom).toBe(true);
    await store.loadConfig();
    expect(store.takesRoom).toBe(true);
    store.close();
    expect(store.takesRoom).toBe(false);
  });

  it("asks for no room on the next page either once the workspace has lost the assistant", async () => {
    const values = new Map([["customermates:agentChat:open:v2:company-1:user-1", "true"]]);
    stubBrowser("/en/dashboard", { values });
    actionsMock.getAgentConfigAction.mockResolvedValueOnce({ ok: true, data: { enabled: false } });
    const store = new AgentChatStore(root() as never);

    expect(store.takesRoom).toBe(true);
    await store.loadConfig();
    expect(store.takesRoom).toBe(false);

    expect(new AgentChatStore(root() as never).takesRoom).toBe(false);
  });

  it("asks for room in the demo before the panel opens by itself, not once a visitor closed it", async () => {
    const values = stubBrowser("/en/dashboard");
    const store = new AgentChatStore(demoRoot() as never);

    expect([store.isOpen, store.takesRoom]).toEqual([false, true]);
    await store.loadConfig();
    expect([store.isOpen, store.takesRoom]).toEqual([true, true]);
    store.close();
    expect(store.takesRoom).toBe(false);
    expect(new AgentChatStore(demoRoot() as never).takesRoom).toBe(false);

    stubBrowser("/en/dashboard", { search: "?agentChat=closed", values: new Map() });
    const embedded = new AgentChatStore(demoRoot() as never);
    expect([embedded.takesRoom, embedded.remembersOpenState]).toEqual([false, false]);
    expect(values.size).toBe(1);
  });

  it("says that the assistant does not answer in the shared demo and gives the typed text back", async () => {
    stubBrowser("/en/dashboard");
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({}), { status: 403 }));
    const store = new AgentChatStore(demoRoot() as never);

    await store.sendMessage("Which deals need my attention?");

    expect(toastMock.error.mock.calls.map(([message]) => message as string)).toEqual([en.AgentChat.errors.demo]);
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
    expect(store.composerDraft).toBe("Which deals need my attention?");
    expect(store.items).toEqual([]);
    fetchMock.mockRestore();
  });

  it("retries transient and validation failures but latches off for an explicit denial code", async () => {
    actionsMock.getAgentConfigAction
      .mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValueOnce({ ok: false, error: {} })
      .mockResolvedValueOnce({ ok: true, data: CONFIG })
      .mockResolvedValueOnce({ ok: true, data: { enabled: false } });
    const store = new AgentChatStore(root() as never);

    await expect(store.loadConfig()).resolves.toBe("retry");
    expect(store.enabled).toBeNull();
    await expect(store.loadConfig()).resolves.toBe("retry");
    expect(store.enabled).toBeNull();
    await expect(store.loadConfig()).resolves.toBe("ready");
    expect(store.enabled).toBe(true);
    await expect(store.loadConfig()).resolves.toBe("disabled");
    expect(store.enabled).toBe(false);
  });

  it("ends the config load instead of retrying when the session's workspace changed", async () => {
    actionsMock.getAgentConfigAction.mockResolvedValueOnce(WORKSPACE_CHANGED);
    const store = new AgentChatStore(root() as never);

    await expect(store.loadConfig()).resolves.toBe("workspaceChanged");

    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(store.enabled).toBeNull();
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
  });

  it("coalesces concurrent config loads", async () => {
    let resolve!: (value: { ok: true; data: typeof CONFIG }) => void;
    actionsMock.getAgentConfigAction.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const store = new AgentChatStore(root() as never);

    const first = store.loadConfig();
    const second = store.loadConfig();
    expect(first).toBe(second);
    resolve({ ok: true, data: CONFIG });
    await expect(first).resolves.toBe("ready");
    expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce();
  });

  it("keeps an explicitly selected new-chat draft across config reloads", async () => {
    const existingConversationId = "00000000-0000-4000-8000-000000000001";
    actionsMock.getAgentConfigAction.mockResolvedValue({
      ok: true,
      data: { ...CONFIG, conversationId: existingConversationId },
    });
    const store = new AgentChatStore(root() as never);

    store.newConversation();
    await store.loadConfig();

    expect(store.conversationId).toBeNull();
    expect(actionsMock.getAgentConversationAction).not.toHaveBeenCalled();
  });

  it("queues one editable follow-up while the assistant is working", () => {
    const store = new AgentChatStore(root() as never);
    store.isWorking = true;
    store.setComposerDraft("Check the open projects next");

    store.submitDraft();

    expect(store.queuedPrompt).toBe("Check the open projects next");
    expect(store.composerDraft).toBe("");

    store.setComposerDraft("Do not replace the first queue");
    store.submitDraft();
    expect(store.queuedPrompt).toBe("Check the open projects next");
    expect(store.composerDraft).toBe("Do not replace the first queue");

    store.editQueuedPrompt();
    expect(store.queuedPrompt).toBeNull();
    expect(store.composerDraft).toBe("Check the open projects next");

    store.queuedPrompt = "Remove this";
    store.removeQueuedPrompt();
    expect(store.queuedPrompt).toBeNull();
  });

  it("restores queued contexts and their pinned route when editing the follow-up", () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000103");
    const route =
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update";
    const store = new AgentChatStore(root() as never);
    store.isWorking = true;
    store.addComposerContext(CONTACTS_VIEW_CONTEXT, route, "Update this view");

    store.submitDraft();

    expect(store.queuedPrompt).toBe("Update this view");
    expect(store.queuedContexts).toEqual([CONTACTS_VIEW_CONTEXT]);
    expect(store.composerContexts).toEqual([]);

    store.editQueuedPrompt();
    expect(store.queuedPrompt).toBeNull();
    expect(store.composerDraft).toBe("Update this view");
    expect(store.composerContexts).toEqual([CONTACTS_VIEW_CONTEXT]);

    store.isWorking = false;
    const send = vi.spyOn(store, "sendMessage").mockResolvedValue(undefined);
    store.submitDraft();
    expect(send).toHaveBeenCalledWith("Update this view", {
      contexts: [CONTACTS_VIEW_CONTEXT],
      pageRoute: route,
    });
  });

  it("automatically sends a queued follow-up with its original contexts and pinned route", async () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000103");
    const route =
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update";
    let resolveFirst!: (response: Response) => void;
    const completed = () =>
      new Response(
        'data: {"seq":0,"type":"turn_done","isError":false,"terminalCode":"completed","affectedResources":[]}\n\n',
        { headers: { "content-type": "text/event-stream" } },
      );
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(completed());
    const store = new AgentChatStore(root() as never);

    const first = store.sendMessage("First request");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    store.addComposerContext(CONTACTS_VIEW_CONTEXT, route, "Update this view");
    store.submitDraft();
    expect(store.queuedContexts).toEqual([CONTACTS_VIEW_CONTEXT]);

    resolveFirst(completed());
    await first;
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      text: "Update this view",
      contexts: [CONTACTS_VIEW_CONTEXT],
      pageContext: { route },
    });
    expect(store.queuedPrompt).toBeNull();
    expect(store.queuedContexts).toEqual([]);
    fetchMock.mockRestore();
  });

  it("retains contexts and the pinned route when retrying a failed turn", async () => {
    stubBrowser("/en/records/10000000-0000-4000-8000-000000000103");
    const route =
      "/en/records/10000000-0000-4000-8000-000000000101?view=__all__&viewSurface=records%3A10000000-0000-4000-8000-000000000101&viewAction=update";
    const messageId = "00000000-0000-4000-8000-000000000091";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("temporary transport failure"))
      .mockResolvedValueOnce(
        new Response(
          'data: {"seq":0,"type":"turn_done","isError":false,"terminalCode":"completed","affectedResources":[]}\n\n',
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Update this view", {
      messageId,
      contexts: [CONTACTS_VIEW_CONTEXT],
      pageRoute: route,
    });
    const turnError = store.items.find(
      (item): item is Extract<AgentChatItem, { kind: "turn_error" }> => item.kind === "turn_error",
    );
    if (!turnError) throw new Error("Expected a retryable turn error");
    expect(turnError.contexts).toEqual([CONTACTS_VIEW_CONTEXT]);

    store.retryFailedTurn(turnError);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      clientRequestId: messageId,
      text: "Update this view",
      contexts: [CONTACTS_VIEW_CONTEXT],
      pageContext: { route },
    });
    fetchMock.mockRestore();
  });

  it("keeps a blocked draft intact and does not queue or submit it", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const store = new AgentChatStore(root() as never);
    store.usage = { ...CONFIG.usage, blockedReason: "credits_exhausted" };
    store.isWorking = true;
    store.setComposerDraft("Keep this draft");

    store.submitDraft();
    await store.sendMessage("Do not send directly");

    expect(store.composerDraft).toBe("Keep this draft");
    expect(store.queuedPrompt).toBeNull();
    expect(store.items).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("shows initial response progress until the assistant produces its first item", () => {
    const store = new AgentChatStore(root() as never);
    const userItem = {
      kind: "user" as const,
      id: "item-user",
      messageId: "message-user",
      text: "Summarize my open deals",
    };
    store.items = [userItem];
    store.isWorking = true;

    expect(store.isAwaitingAssistantResponse).toBe(true);

    store.items.push({
      kind: "activity",
      id: "item-activity",
      activity: {
        kind: "records.read",
        resource: "widgets",
        affectedResources: ["widgets"],
        risk: "read",
      },
      status: "running",
    });
    expect(store.isAwaitingAssistantResponse).toBe(false);

    store.items = [userItem, { kind: "assistant", id: "item-assistant", text: "", streaming: true }];
    expect(store.isAwaitingAssistantResponse).toBe(false);

    store.items = [userItem];
    store.isWorking = false;
    expect(store.isAwaitingAssistantResponse).toBe(false);
  });

  it("keeps lifecycle progress transient and resets it for a new turn", () => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      beginActiveTurnMutationTracking: () => number;
      handleEvent: (event: Record<string, unknown>) => void;
      resetConversation: (id: string | null) => void;
    };
    store.items = [{ kind: "user", id: "u1", messageId: "u1", text: "Long request" }];
    store.isWorking = true;
    internal.beginActiveTurnMutationTracking();
    expect(store.progressPhase).toBe("starting");
    expect(store.progressStartedAt).toEqual(expect.any(Number));
    internal.handleEvent({ seq: 0, type: "progress", phase: "working", secret: "not copied" });
    expect(store.progressPhase).toBe("working");
    internal.handleEvent({ seq: 1, type: "progress", phase: "preparing_action" });
    expect(store.progressPhase).toBe("preparing_action");
    internal.handleEvent({ seq: 2, type: "progress", phase: "untrusted" });
    expect(store.progressPhase).toBe("preparing_action");
    expect(store.items).toEqual([{ kind: "user", id: "u1", messageId: "u1", text: "Long request" }]);
    internal.handleEvent({ seq: 3, type: "delta", text: "Answer" });
    expect(store.progressPhase).toBeNull();
    internal.handleEvent({ seq: 4, type: "progress", phase: "working" });
    expect(store.progressPhase).toBeNull();
    internal.resetConversation(null);
    expect(store.progressStartedAt).toBeNull();
    internal.beginActiveTurnMutationTracking();
    expect(store.progressPhase).toBe("starting");
  });

  it("starts an observed stream lifecycle inside a MobX action", () => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      beginActiveTurnMutationTracking: () => number;
    };
    const stopObserving = autorun(() => {
      void store.hasInSessionTerminalResult;
      void store.streamStatus;
      void store.progressPhase;
      void store.progressStartedAt;
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    try {
      internal.beginActiveTurnMutationTracking();
      expect(warn.mock.calls.flat().join("\n")).not.toContain("Since strict-mode is enabled");
    } finally {
      stopObserving();
      warn.mockRestore();
    }
  });

  it.each(["turn_done", "error", "stop"])("does not resurrect progress after %s", (terminal) => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      handleEvent: (event: Record<string, unknown>) => void;
      activeTurnStopRequested: boolean;
    };
    store.items = [{ kind: "user", id: "u1", messageId: "u1", text: "Long request" }];
    store.isWorking = true;
    store.progressPhase = "working";
    if (terminal === "stop") {
      internal.activeTurnStopRequested = true;
      store.progressPhase = null;
      store.streamStatus = "stopping";
    } else internal.handleEvent({ seq: 0, type: terminal });
    internal.handleEvent({ seq: 1, type: "progress", phase: "working" });
    expect(store.progressPhase).toBeNull();
    if (terminal === "stop") expect(store.streamStatus).toBe("stopping");
  });

  it("clears stale Stop ownership when the durable turn completes", () => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      handleEvent: (event: Record<string, unknown>) => void;
      activeTurnStopRequested: boolean;
    };
    store.items = [{ kind: "user", id: "u1", messageId: "u1", text: "Long request" }];
    store.isWorking = true;
    internal.activeTurnStopRequested = true;

    internal.handleEvent({
      seq: 0,
      type: "turn_done",
      isError: false,
      terminalCode: "completed",
      stopReason: null,
      affectedResources: [],
    });

    expect(internal.activeTurnStopRequested).toBe(false);
  });

  it("accepts progress when reattaching after a failed turn", () => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      beginActiveTurnMutationTracking: () => number;
      handleEvent: (event: Record<string, unknown>) => void;
    };
    store.items = [{ kind: "user", id: "failed-user", messageId: "failed-user", text: "Previous request" }];
    store.isWorking = true;
    internal.beginActiveTurnMutationTracking();
    internal.handleEvent({ seq: 0, type: "error" });
    expect(store.progressPhase).toBeNull();

    store.items = [{ kind: "user", id: "running-user", messageId: "running-user", text: "Another running request" }];
    internal.beginActiveTurnMutationTracking();
    store.streamStatus = "reconnecting";
    internal.handleEvent({ seq: 0, type: "progress", phase: "working" });
    expect(store.progressPhase).toBe("working");
    expect(store.streamStatus).toBe("working");
  });

  it("deduplicates replayed progress and ignores a previous turn's stream", async () => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      beginActiveTurnMutationTracking: () => number;
      readStream: (stream: ReadableStream<Uint8Array>, generation: number) => Promise<void>;
    };
    store.items = [{ kind: "user", id: "u1", messageId: "u1", text: "Long request" }];
    store.isWorking = true;
    const generation = internal.beginActiveTurnMutationTracking();
    const stream = new Response(
      'data: {"seq":0,"type":"progress","phase":"working"}\n\ndata: {"seq":0,"type":"progress","phase":"preparing_action"}\n\n',
    ).body;
    if (!stream) throw new Error("Missing synthetic stream");
    await internal.readStream(stream, generation);
    expect(store.progressPhase).toBe("working");
    internal.beginActiveTurnMutationTracking();
    const oldStream = new Response('data: {"seq":1,"type":"progress","phase":"preparing_action"}\n\n').body;
    if (!oldStream) throw new Error("Missing synthetic stream");
    await internal.readStream(oldStream, generation);
    expect(store.progressPhase).toBe("starting");
  });

  it("coalesces adjacent text frames from one network chunk without delaying ordered events", async () => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      activeTurnNextStreamIndex: number;
      beginActiveTurnMutationTracking: () => number;
      handleEvent: (event: { seq: number; type: string } & Record<string, unknown>) => void;
      readStream: (stream: ReadableStream<Uint8Array>, generation: number) => Promise<void>;
    };
    store.items = [{ kind: "user", id: "u1", messageId: "u1", text: "Stream quickly" }];
    store.isWorking = true;
    const generation = internal.beginActiveTurnMutationTracking();
    const handled = vi.spyOn(internal, "handleEvent");
    const stream = new Response(
      [
        'data: {"seq":0,"type":"delta","text":"Hel"}',
        'data: {"seq":0,"type":"delta","text":"duplicate"}',
        'data: {"seq":2,"type":"delta","text":"lo"}',
        'data: {"seq":3,"type":"progress","phase":"working"}',
        'data: {"seq":5,"type":"delta","text":"!"}',
        "",
      ].join("\n\n"),
    ).body;
    if (!stream) throw new Error("Missing synthetic stream");

    await internal.readStream(stream, generation);

    expect(handled.mock.calls.map(([event]) => event)).toEqual([
      { seq: 2, type: "delta", text: "Hello" },
      { seq: 3, type: "progress", phase: "working" },
      { seq: 5, type: "delta", text: "!" },
    ]);
    expect(store.items).toContainEqual(expect.objectContaining({ kind: "assistant", text: "Hello!" }));
    expect(internal.activeTurnNextStreamIndex).toBe(6);
  });

  it("rolls a retried model step back to its latest durable stream checkpoint", () => {
    const store = new AgentChatStore(root() as never);
    const internal = store as unknown as {
      beginActiveTurnMutationTracking: () => number;
      handleEvent: (event: Record<string, unknown>) => void;
    };
    store.items = [{ kind: "user", id: "u1", messageId: "u1", text: "Survive a retry" }];
    store.isWorking = true;
    internal.beginActiveTurnMutationTracking();
    internal.handleEvent({ seq: 0, type: "stream_step_reset" });
    internal.handleEvent({
      seq: 1,
      type: "activity",
      id: "stable-read",
      activity: {
        kind: "records.read",
        resource: "wiki",
        affectedResources: ["wiki"],
        risk: "read",
      },
    });
    internal.handleEvent({ seq: 2, type: "activity_result", id: "stable-read", isError: false, status: "done" });
    internal.handleEvent({ seq: 3, type: "stream_step_start" });
    internal.handleEvent({ seq: 4, type: "delta", text: "Stable answer." });
    internal.handleEvent({ seq: 5, type: "stream_checkpoint" });
    internal.handleEvent({ seq: 6, type: "delta", text: " Duplicated attempt." });
    internal.handleEvent({
      seq: 7,
      type: "activity",
      id: "discarded-read",
      activity: {
        kind: "records.read",
        resource: "widgets",
        affectedResources: ["widgets"],
        risk: "read",
      },
    });
    const stableActivity = store.items.find(
      (item): item is Extract<(typeof store.items)[number], { kind: "activity" }> =>
        item.kind === "activity" && item.providerCallId === "stable-read",
    );
    if (!stableActivity) throw new Error("Expected stable activity");
    stableActivity.status = "error";

    internal.handleEvent({ seq: 8, type: "stream_step_reset" });
    internal.handleEvent({ seq: 9, type: "delta", text: " Continued once." });

    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "Stable answer. Continued once." }),
    );
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "activity", providerCallId: "stable-read", status: "done" }),
    );
    expect(store.items).not.toContainEqual(
      expect.objectContaining({ kind: "activity", providerCallId: "discarded-read" }),
    );
  });

  it("shows explicit continuation progress after an approval is acknowledged", () => {
    const store = new AgentChatStore(root() as never);
    store.isWorking = true;
    store.streamStatus = "working";
    store.items = [
      {
        kind: "approval",
        id: "approval-continuing",
        requestId: "request-continuing",
        activity: {
          kind: "records.delete",
          resource: "wiki",
          affectedResources: ["wiki"],
          risk: "sensitive",
        },
        pendingDecision: null,
        submittedDecision: null,
        retryDecision: null,
        resolution: "approve",
      },
    ];

    expect(store.isContinuingAfterApproval).toBe(true);

    store.items.push({
      kind: "assistant",
      id: "assistant-continuing",
      text: "Continuing now",
      streaming: true,
    });
    expect(store.isContinuingAfterApproval).toBe(false);
  });

  it("ignores a stale conversation response after the user selects another chat", async () => {
    const firstId = "00000000-0000-4000-8000-000000000001";
    const secondId = "00000000-0000-4000-8000-000000000002";
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    actionsMock.getAgentConversationAction.mockImplementation(
      (id: string) =>
        new Promise((resolve) => {
          if (id === firstId) resolveFirst = resolve;
          else resolveSecond = resolve;
        }),
    );
    const store = new AgentChatStore(root() as never);

    const first = store.selectConversation(firstId);
    const second = store.selectConversation(secondId);
    resolveSecond({
      ok: true,
      data: {
        id: secondId,
        title: "Second",
        messages: [
          {
            id: "m2",
            role: "assistant",
            parts: [{ type: "text", text: "Second chat" }],
          },
        ],
      },
    });
    await second;
    resolveFirst({
      ok: true,
      data: {
        id: firstId,
        title: "First",
        messages: [
          {
            id: "m1",
            role: "assistant",
            parts: [{ type: "text", text: "Stale first chat" }],
          },
        ],
      },
    });
    await first;

    expect(store.conversationId).toBe(secondId);
    expect(store.items).toMatchObject([{ kind: "assistant", text: "Second chat" }]);
  });

  it("hides the routine trigger envelope when replaying a routine run", async () => {
    const conversationId = "00000000-0000-4000-8000-0000000000a1";
    const prompt = "Read the deal that changed and reply with a one sentence summary.";
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        id: conversationId,
        title: "Routine run",
        messages: [
          {
            id: "m1",
            role: "user",
            parts: [
              {
                type: "text",
                text: `<routine_trigger event="record.updated" entityId="abc" />\n${prompt}`,
              },
            ],
          },
        ],
      },
    });
    const store = new AgentChatStore(root() as never);

    await store.selectConversation(conversationId);

    expect(store.items).toMatchObject([{ kind: "user", text: prompt }]);
  });

  it("hydrates stored context parts onto their user history item", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000092";
    const selectedRecord = recordContext(92, "Ada Lovelace");
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        id: conversationId,
        activeTurn: false,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000093",
            role: "user",
            parts: [
              { type: "context", context: CONTACTS_VIEW_CONTEXT },
              { type: "text", text: "Show this contact in the current view" },
              { type: "context", context: selectedRecord },
            ],
          },
        ],
        nextCursor: null,
      },
    });
    const store = new AgentChatStore(root() as never);

    await store.selectConversation(conversationId);

    expect(store.items).toEqual([
      expect.objectContaining({
        kind: "user",
        text: "Show this contact in the current view",
        contexts: [CONTACTS_VIEW_CONTEXT, selectedRecord],
      }),
    ]);
  });

  it("keeps the current transcript and exposes a retry state when history loading fails", async () => {
    const currentId = "00000000-0000-4000-8000-000000000001";
    const failedId = "00000000-0000-4000-8000-000000000002";
    actionsMock.getAgentConversationAction.mockRejectedValue(new Error("temporary"));
    const store = new AgentChatStore(root() as never);
    store.conversationId = currentId;
    store.items = [
      {
        kind: "assistant",
        id: "existing",
        text: "Keep this transcript",
        streaming: false,
      },
    ];

    await store.selectConversation(failedId);

    expect(store.conversationId).toBe(currentId);
    expect(store.items).toMatchObject([{ kind: "assistant", text: "Keep this transcript" }]);
    expect(store.conversationLoadError).toBe(true);
    expect(store.conversationLoadPendingId).toBeNull();
  });

  it("leaves the pending state and exposes a retry when conversation loading stops responding", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000b1";
    let resolveLoad!: (value: unknown) => void;
    actionsMock.getAgentConversationAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const store = new AgentChatStore(root() as never);

    const loading = store.selectConversation(conversationId);
    expect(store.conversationLoadPendingId).toBe(conversationId);
    await vi.advanceTimersByTimeAsync(15000);
    await loading;

    expect(store.conversationLoadPendingId).toBeNull();
    expect(store.conversationLoadError).toBe(true);
    expect(store.conversationId).toBeNull();

    resolveLoad({ ok: true, data: { activeTurn: false, messages: [], nextCursor: null } });
    await Promise.resolve();
    expect(store.conversationId).toBeNull();
    vi.useRealTimers();
  });

  it("refreshes a previously selected embedded transcript when it is opened again", async () => {
    const conversationId = "00000000-0000-4000-8000-0000000000b2";
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: false,
          messages: [
            {
              id: "old-answer",
              role: "assistant",
              parts: [{ type: "text", text: "Old answer" }],
            },
          ],
          nextCursor: null,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: false,
          messages: [
            {
              id: "new-answer",
              role: "assistant",
              parts: [{ type: "text", text: "New answer" }],
            },
          ],
          nextCursor: null,
        },
      });
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await store.selectConversationForEmbeddedViewer(conversationId);

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(store.items).toEqual([expect.objectContaining({ kind: "assistant", text: "New answer" })]);
  });

  it("does not abandon an unconfirmed admission when the same embedded transcript is reopened", async () => {
    const conversationId = "00000000-0000-4000-8000-0000000000b8";
    let resolveAdmission!: (response: Response) => void;
    const admission = { signal: null as AbortSignal | null };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      (_input, init) =>
        new Promise((resolve) => {
          admission.signal = init?.signal ?? null;
          resolveAdmission = resolve;
        }),
    );
    const store = new AgentChatStore(root() as never);
    store.conversationId = conversationId;

    const sending = store.sendMessage("Wait for durable admission");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await store.selectConversationForEmbeddedViewer(conversationId);

    expect(actionsMock.getAgentConversationAction).not.toHaveBeenCalled();
    expect(admission.signal?.aborted).toBe(false);
    expect(store.isWorking).toBe(true);

    resolveAdmission(
      new Response(
        [
          `data: ${JSON.stringify({
            seq: 0,
            type: "message_replay",
            messageId: "assistant-after-slow-admission",
            parts: [{ type: "text", text: "Admission completed safely." }],
          })}`,
          `data: ${JSON.stringify({
            seq: 1,
            type: "turn_done",
            isError: false,
            terminalCode: "completed",
            stopReason: null,
            assistantMessageId: "assistant-after-slow-admission",
            affectedResources: [],
          })}`,
          "",
        ].join("\n\n"),
        {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        },
      ),
    );
    await sending;

    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "Admission completed safely." }),
    );
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("settles an active reattach when refreshing the same embedded transcript times out", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000b3";
    let resolveReattach!: (response: Response) => void;
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: true,
          messages: [
            {
              id: "running-user",
              role: "user",
              parts: [{ type: "text", text: "Still running" }],
              turn: {
                clientRequestId: "running-request",
                status: "running",
                assistantMessageId: null,
                terminalCode: null,
              },
            },
          ],
          nextCursor: null,
        },
      })
      .mockImplementationOnce(() => new Promise(() => undefined));
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) => rejectFetchWhenAborted(init))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReattach = resolve;
          }),
      );
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.isWorking).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();

    const refreshing = store.selectConversationForEmbeddedViewer(conversationId);
    expect(store.isWorking).toBe(true);
    expect(store.streamStatus).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(15000);
    await refreshing;
    await vi.advanceTimersByTimeAsync(1);

    expect(store.conversationLoadPendingId).toBeNull();
    expect(store.conversationLoadError).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.isWorking).toBe(true);
    expect(store.streamStatus).toBe("reconnecting");
    expect(store.canInterrupt).toBe(true);
    expect(store.items).toEqual([expect.objectContaining({ kind: "user", text: "Still running" })]);

    resolveReattach(
      new Response(
        [
          `data: ${JSON.stringify({
            seq: 0,
            type: "message_replay",
            messageId: "reattached-after-load-timeout",
            parts: [{ type: "text", text: "The durable run completed." }],
          })}`,
          `data: ${JSON.stringify({
            seq: 1,
            type: "turn_done",
            isError: false,
            terminalCode: "completed",
            stopReason: null,
            assistantMessageId: "reattached-after-load-timeout",
            affectedResources: [],
          })}`,
          "",
        ].join("\n\n"),
        { headers: { "content-type": "text/event-stream" } },
      ),
    );
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(store.isWorking).toBe(false));
    expect(store.progressPhase).toBeNull();
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "The durable run completed." }),
    );
    expect(store.conversationLoadError).toBe(false);
    fetchMock.mockRestore();
  });

  it("preserves the durable stream cursor when an active same-conversation reload times out", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000b9";
    const navigate = vi.fn().mockResolvedValue({ ok: true, result: "Navigated once." });
    const uiCommand = {
      seq: 0,
      type: "ui_command",
      commandId: "cursor-command",
      name: "navigate",
      input: { targetId: "nav-automations" },
    };
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: true,
          messages: [
            {
              id: "cursor-user-db-id",
              role: "user",
              parts: [{ type: "text", text: "Run one UI command" }],
              turn: {
                clientRequestId: "cursor-client-request-id",
                status: "running",
                assistantMessageId: null,
                terminalCode: null,
              },
            },
          ],
          nextCursor: null,
        },
      })
      .mockImplementationOnce(() => new Promise(() => undefined));
    const encoder = new TextEncoder();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) =>
        Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(
                  encoder.encode(
                    [
                      `data: ${JSON.stringify(uiCommand)}`,
                      `data: ${JSON.stringify({ seq: 1, type: "delta", text: "Partial once" })}`,
                      "",
                    ].join("\n\n"),
                  ),
                );
                init?.signal?.addEventListener(
                  "abort",
                  () => controller.error(new DOMException("Aborted", "AbortError")),
                  { once: true },
                );
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify(uiCommand)}`,
            `data: ${JSON.stringify({ seq: 1, type: "delta", text: "Partial once" })}`,
            `data: ${JSON.stringify({
              seq: 2,
              type: "message_replay",
              messageId: "cursor-canonical-answer",
              parts: [{ type: "text", text: "Complete after reload." }],
            })}`,
            `data: ${JSON.stringify({
              seq: 3,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              stopReason: null,
              assistantMessageId: "cursor-canonical-answer",
              affectedResources: [],
            })}`,
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root({ navigate }) as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    for (let attempt = 0; attempt < 10 && navigate.mock.calls.length === 0; attempt += 1)
      await vi.advanceTimersByTimeAsync(1);
    expect(navigate).toHaveBeenCalledOnce();
    expect(store.items).toContainEqual(expect.objectContaining({ kind: "assistant", text: "Partial once" }));

    const refreshing = store.selectConversationForEmbeddedViewer(conversationId);
    await vi.advanceTimersByTimeAsync(15000);
    await refreshing;
    for (let attempt = 0; attempt < 10 && store.isWorking; attempt += 1) await vi.advanceTimersByTimeAsync(1);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("startIndex=2");
    expect(navigate).toHaveBeenCalledOnce();
    expect(actionsMock.respondToUiCommandAction).toHaveBeenCalledOnce();
    expect(store.items.filter((item) => item.kind === "assistant" && item.text === "Partial once")).toHaveLength(1);
    expect(store.items).toContainEqual(expect.objectContaining({ kind: "assistant", text: "Complete after reload." }));
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("preserves partial assistant text when the same active transcript reload succeeds", async () => {
    const conversationId = "00000000-0000-4000-8000-0000000000bb";
    const clientRequestId = "partial-reload-client-request";
    const assistantMessageId = "partial-reload-assistant";
    let resolveReattach!: (response: Response) => void;
    const activeConversation = {
      activeTurn: true,
      messages: [
        {
          id: "partial-reload-user-db-id",
          role: "user",
          parts: [{ type: "text", text: "Keep my partial answer" }],
          turn: {
            clientRequestId,
            status: "running",
            assistantMessageId: null,
            terminalCode: null,
          },
        },
      ],
      nextCursor: null,
    };
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({ ok: true, data: activeConversation })
      .mockResolvedValueOnce({ ok: true, data: activeConversation })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: false,
          messages: [
            ...activeConversation.messages,
            {
              id: assistantMessageId,
              role: "assistant",
              parts: [{ type: "text", text: "Partial before reload, complete after reload." }],
            },
          ],
          nextCursor: null,
        },
      });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) =>
        streamEventsUntilAborted([{ seq: 0, type: "delta", text: "Partial before reload" }], init),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReattach = resolve;
          }),
      );
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.waitFor(() =>
      expect(store.items).toContainEqual(
        expect.objectContaining({ kind: "assistant", text: "Partial before reload", streaming: true }),
      ),
    );

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("startIndex=1");
    expect(store.items.filter((item) => item.kind === "user")).toHaveLength(1);
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "Partial before reload", streaming: true }),
    );

    resolveReattach(
      new Response(
        [
          `data: ${JSON.stringify({ seq: 1, type: "delta", text: ", complete after reload." })}`,
          `data: ${JSON.stringify({ seq: 2, type: "message_committed", messageId: assistantMessageId })}`,
          `data: ${JSON.stringify({
            seq: 3,
            type: "turn_done",
            isError: false,
            terminalCode: "completed",
            stopReason: null,
            assistantMessageId,
            affectedResources: [],
          })}`,
          "",
        ].join("\n\n"),
        { headers: { "content-type": "text/event-stream" } },
      ),
    );
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(store.items.filter((item) => item.kind === "assistant")).toEqual([
      expect.objectContaining({
        messageId: assistantMessageId,
        text: "Partial before reload, complete after reload.",
        streaming: false,
      }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("keeps an unresolved approval actionable when the same active transcript reload succeeds", async () => {
    const conversationId = "00000000-0000-4000-8000-0000000000bc";
    const clientRequestId = "approval-reload-client-request";
    const requestId = "approval-reload-request";
    let resolveReattach!: (response: Response) => void;
    const activeConversation = {
      activeTurn: true,
      messages: [
        {
          id: "approval-reload-user-db-id",
          role: "user",
          parts: [{ type: "text", text: "Ask before updating" }],
          turn: {
            clientRequestId,
            status: "running",
            assistantMessageId: null,
            terminalCode: null,
          },
        },
      ],
      nextCursor: null,
    };
    const approvalActivity = {
      kind: "records.update",
      resource: "wiki",
      affectedResources: ["wiki"],
      risk: "write",
    };
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({ ok: true, data: activeConversation })
      .mockResolvedValueOnce({ ok: true, data: activeConversation });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) =>
        streamEventsUntilAborted([{ seq: 0, type: "approval_request", requestId, activity: approvalActivity }], init),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReattach = resolve;
          }),
      );
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.waitFor(() =>
      expect(store.items).toContainEqual(expect.objectContaining({ kind: "approval", requestId })),
    );

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const approval = store.items.find(
      (item): item is Extract<(typeof store.items)[number], { kind: "approval" }> =>
        item.kind === "approval" && item.requestId === requestId,
    );
    expect(approval).toMatchObject({ resolution: null, pendingDecision: null, submittedDecision: null });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("startIndex=1");
    if (!approval) throw new Error("Expected the unresolved approval to survive the reload.");

    await store.respondToApproval(approval, "approve");
    expect(actionsMock.respondToApprovalAction).toHaveBeenCalledWith({
      conversationId,
      requestId,
      decision: "approve",
    });
    expect(approval.submittedDecision).toBe("approve");

    resolveReattach(
      new Response(
        [
          `data: ${JSON.stringify({ seq: 1, type: "approval_resolved", requestId, decision: "approve" })}`,
          `data: ${JSON.stringify({
            seq: 2,
            type: "message_replay",
            messageId: "approval-reload-assistant",
            parts: [{ type: "text", text: "The approved update completed." }],
          })}`,
          `data: ${JSON.stringify({
            seq: 3,
            type: "turn_done",
            isError: false,
            terminalCode: "completed",
            stopReason: null,
            assistantMessageId: "approval-reload-assistant",
            affectedResources: ["wiki"],
          })}`,
          "",
        ].join("\n\n"),
        { headers: { "content-type": "text/event-stream" } },
      ),
    );
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(approval.resolution).toBe("approve");
    expect(store.items.filter((item) => item.kind === "approval" && item.requestId === requestId)).toHaveLength(1);
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "The approved update completed." }),
    );
    fetchMock.mockRestore();
  });

  it("keeps a detached accepted Stop pending until the durable turn confirms termination", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000b5";
    let resolveCancellation!: (value: { ok: true; data: { cancelling: true } }) => void;
    actionsMock.cancelAgentTurnAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCancellation = resolve;
        }),
    );
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: true,
          messages: [
            {
              id: "running-stop-reload-user",
              role: "user",
              parts: [{ type: "text", text: "Keep working" }],
              turn: {
                clientRequestId: "running-stop-reload-request",
                status: "running",
                assistantMessageId: null,
                terminalCode: null,
              },
            },
          ],
          nextCursor: null,
        },
      })
      .mockImplementationOnce(() => new Promise(() => undefined));
    let resolveReattach!: (response: Response) => void;
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) => rejectFetchWhenAborted(init))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReattach = resolve;
          }),
      );
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.advanceTimersByTimeAsync(0);
    store.setComposerDraft("Keep this follow-up available");
    store.submitDraft();
    store.interrupt();
    const refreshing = store.selectConversationForEmbeddedViewer(conversationId);
    resolveCancellation({ ok: true, data: { cancelling: true } });
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.isWorking).toBe(true);
    expect(store.streamStatus).toBe("stopping");
    expect(store.canInterrupt).toBe(false);
    expect(store.queuedPrompt).toBe("Keep this follow-up available");
    expect(store.queuedPromptNeedsAttention).toBe(false);
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "This response was stopped." }),
    );
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));

    resolveReattach(
      new Response(
        `data: ${JSON.stringify({
          seq: 0,
          type: "turn_done",
          isError: true,
          terminalCode: "cancelled",
          stopReason: "cancelled",
          affectedResources: [],
        })}\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      ),
    );
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(store.streamStatus).toBe("idle");
    expect(store.queuedPrompt).toBe("Keep this follow-up available");
    expect(store.queuedPromptNeedsAttention).toBe(true);

    await vi.advanceTimersByTimeAsync(15000);
    await refreshing;
    expect(store.conversationLoadPendingId).toBeNull();
    expect(store.conversationLoadError).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    expect((store as unknown as { activeTurnStopRequested: boolean }).activeTurnStopRequested).toBe(false);
    fetchMock.mockRestore();
  });

  it("waits for a pending Stop before settling an inactive same-conversation reload", async () => {
    const conversationId = "00000000-0000-4000-8000-0000000000ba";
    let resolveCancellation!: (value: { ok: true; data: { cancelling: false } }) => void;
    actionsMock.cancelAgentTurnAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCancellation = resolve;
        }),
    );
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: true,
          messages: [
            {
              id: "reverse-stop-running-user",
              role: "user",
              parts: [{ type: "text", text: "Finish the original turn" }],
              turn: {
                clientRequestId: "reverse-stop-client-request",
                status: "running",
                assistantMessageId: null,
                terminalCode: null,
              },
            },
          ],
          nextCursor: null,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: false,
          messages: [
            {
              id: "reverse-stop-user-db-id",
              role: "user",
              parts: [{ type: "text", text: "Finish the original turn" }],
              turn: {
                clientRequestId: "reverse-stop-client-request",
                status: "completed",
                assistantMessageId: "reverse-stop-answer",
                terminalCode: "completed",
              },
            },
            {
              id: "reverse-stop-answer",
              role: "assistant",
              parts: [{ type: "text", text: "The original turn completed." }],
            },
          ],
          nextCursor: null,
        },
      });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) => rejectFetchWhenAborted(init));
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    store.setComposerDraft("Do not send this until I choose again");
    store.submitDraft();
    store.interrupt();
    const refreshing = store.selectConversationForEmbeddedViewer(conversationId);
    await refreshing;

    expect(store.isWorking).toBe(true);
    expect(store.streamStatus).toBe("stopping");
    expect(store.queuedPrompt).toBe("Do not send this until I choose again");
    expect(store.queuedPromptNeedsAttention).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();

    resolveCancellation({ ok: true, data: { cancelling: false } });
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(store.streamStatus).toBe("idle");
    expect(store.queuedPrompt).toBe("Do not send this until I choose again");
    expect(store.queuedPromptNeedsAttention).toBe(true);
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "The original turn completed." }),
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(actionsMock.cancelAgentTurnAction).toHaveBeenCalledWith({ conversationId });
    expect((store as unknown as { activeTurnStopRequested: boolean }).activeTurnStopRequested).toBe(false);
    fetchMock.mockRestore();
  });

  it.each(["inactive", "failed"] as const)(
    "rejoins a turn detached by a timed-out same-conversation load when cancellation is %s",
    async (cancellationOutcome) => {
      vi.useFakeTimers();
      const conversationId =
        cancellationOutcome === "inactive"
          ? "00000000-0000-4000-8000-0000000000b6"
          : "00000000-0000-4000-8000-0000000000b7";
      if (cancellationOutcome === "inactive")
        actionsMock.cancelAgentTurnAction.mockResolvedValueOnce({ ok: true, data: { cancelling: false } });
      else actionsMock.cancelAgentTurnAction.mockRejectedValue(new Error("cancel unavailable"));
      actionsMock.getAgentConversationAction
        .mockResolvedValueOnce({
          ok: true,
          data: {
            activeTurn: true,
            messages: [
              {
                id: `running-${cancellationOutcome}-reload-user`,
                role: "user",
                parts: [{ type: "text", text: "Keep working" }],
                turn: {
                  clientRequestId: `running-${cancellationOutcome}-reload-request`,
                  status: "running",
                  assistantMessageId: null,
                  terminalCode: null,
                },
              },
            ],
            nextCursor: null,
          },
        })
        .mockImplementationOnce(() => new Promise(() => undefined));
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementationOnce((_input, init) => rejectFetchWhenAborted(init))
        .mockResolvedValueOnce(
          new Response(
            [
              `data: ${JSON.stringify({
                seq: 0,
                type: "message_replay",
                messageId: `assistant-after-${cancellationOutcome}-cancellation`,
                parts: [{ type: "text", text: "The durable turn was recovered." }],
              })}`,
              `data: ${JSON.stringify({
                seq: 1,
                type: "turn_done",
                isError: false,
                terminalCode: "completed",
                stopReason: null,
                assistantMessageId: `assistant-after-${cancellationOutcome}-cancellation`,
                affectedResources: [],
              })}`,
              "",
            ].join("\n\n"),
            { headers: { "content-type": "text/event-stream" } },
          ),
        );
      const store = new AgentChatStore(root() as never);

      await store.selectConversationForEmbeddedViewer(conversationId);
      await vi.advanceTimersByTimeAsync(0);
      const refreshing = store.selectConversationForEmbeddedViewer(conversationId);
      store.interrupt();
      await vi.advanceTimersByTimeAsync(16000);
      await refreshing;
      await vi.advanceTimersByTimeAsync(0);

      expect(actionsMock.cancelAgentTurnAction).toHaveBeenCalledTimes(cancellationOutcome === "failed" ? 4 : 1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(store.items).toContainEqual(
        expect.objectContaining({ kind: "assistant", text: "The durable turn was recovered." }),
      );
      expect(store.conversationLoadError).toBe(false);
      expect(store.isWorking).toBe(false);
      expect(store.streamStatus).toBe("idle");
      expect(store.canInterrupt).toBe(false);
      if (cancellationOutcome === "failed") expect(toastMock.error).toHaveBeenCalled();
      fetchMock.mockRestore();
    },
  );

  it("keeps a queued continuation owned across closing and reloading the active embedded transcript", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000b4";
    const runningConversation = {
      id: conversationId,
      activeTurn: true,
      messages: [
        {
          id: "running-queued-user",
          role: "user",
          parts: [{ type: "text", text: "First request" }],
          turn: {
            clientRequestId: "running-queued-request",
            status: "running",
            assistantMessageId: null,
            terminalCode: null,
          },
        },
      ],
      nextCursor: null,
    };
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({ ok: true, data: runningConversation })
      .mockResolvedValueOnce({ ok: true, data: runningConversation });
    const terminalStream = (messageId: string, text: string) =>
      new Response(
        [
          `data: ${JSON.stringify({
            seq: 0,
            type: "message_replay",
            messageId,
            parts: [{ type: "text", text }],
          })}`,
          `data: ${JSON.stringify({
            seq: 1,
            type: "turn_done",
            isError: false,
            terminalCode: "completed",
            stopReason: null,
            assistantMessageId: messageId,
            affectedResources: [],
          })}`,
          "",
        ].join("\n\n"),
        { headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId } },
      );
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) => rejectFetchWhenAborted(init))
      .mockResolvedValueOnce(terminalStream("first-run-answer", "The first run completed."))
      .mockResolvedValueOnce(terminalStream("queued-run-answer", "The queued continuation completed."));
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.advanceTimersByTimeAsync(0);
    store.setComposerDraft("Continue with the next step");
    store.submitDraft();
    expect(store.queuedPrompt).toBe("Continue with the next step");

    store.close();
    await store.selectConversationForEmbeddedViewer(conversationId);
    expect(store.queuedPrompt).toBe("Continue with the next step");
    for (let attempt = 0; attempt < 10 && fetchMock.mock.calls.length < 3; attempt += 1)
      await vi.advanceTimersByTimeAsync(1);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toMatchObject({
      conversationId,
      text: "Continue with the next step",
    });
    expect(store.queuedPrompt).toBeNull();
    expect(store.queuedPromptNeedsAttention).toBe(false);
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "The queued continuation completed." }),
    );
    await vi.advanceTimersByTimeAsync(1);
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("keeps the active embedded transcript selected until its run finishes", async () => {
    const nextId = "00000000-0000-4000-8000-000000000002";
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        id: nextId,
        title: "Next run",
        messages: [
          {
            id: "next-message",
            role: "assistant",
            parts: [{ type: "text", text: "Next transcript" }],
          },
        ],
      },
    });
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";
    store.isWorking = true;
    store.items = [{ kind: "assistant", id: "old", text: "Old transcript", streaming: true }];

    await store.selectConversationForEmbeddedViewer(nextId);

    expect(actionsMock.getAgentConversationAction).not.toHaveBeenCalled();
    expect(store.conversationId).toBe("00000000-0000-4000-8000-000000000001");
    expect(store.items).toMatchObject([{ kind: "assistant", text: "Old transcript" }]);
  });

  it("posts the command id and exact browser result back to the owning conversation", async () => {
    const navigate = vi.fn().mockResolvedValue({ ok: false, result: "Navigation did not finish." });
    const store = new AgentChatStore(root({ navigate }) as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";

    (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent({
      seq: 1,
      type: "ui_command",
      commandId: "command-1",
      name: "navigate",
      input: { targetId: "nav-automations" },
    });

    await vi.waitFor(() =>
      expect(actionsMock.respondToUiCommandAction).toHaveBeenCalledWith({
        conversationId: store.conversationId,
        commandId: "command-1",
        name: "navigate",
        ok: false,
        result: "Navigation did not finish.",
      }),
    );
  });

  it("serializes dependent browser commands through their acknowledgements", async () => {
    let resolveFirst!: (value: { ok: true; result: string }) => void;
    const order: string[] = [];
    const navigate = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            order.push("contacts:start");
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(() => {
        order.push("deals:start");
        return { ok: true, result: "Navigated to deals." };
      });
    actionsMock.respondToUiCommandAction.mockImplementation(({ commandId }: { commandId: string }) => {
      order.push(`${commandId}:acknowledged`);
      return Promise.resolve({ ok: true, data: { resolved: true, resumed: true } });
    });
    const store = new AgentChatStore(root({ navigate }) as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "ui_command",
      commandId: "contacts",
      name: "navigate",
      input: { targetId: "nav-automations" },
    });
    handleEvent({
      seq: 2,
      type: "ui_command",
      commandId: "deals",
      name: "navigate",
      input: { targetId: "nav-dashboard" },
    });

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(order).toEqual(["contacts:start"]);
    resolveFirst({ ok: true, result: "Navigated to contacts." });

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(2));
    expect(order.slice(0, 3)).toEqual(["contacts:start", "contacts:acknowledged", "deals:start"]);
    await vi.waitFor(() => expect(actionsMock.respondToUiCommandAction).toHaveBeenCalledTimes(2));
  });

  it("bounds and retries a stuck browser-command acknowledgement without blocking later commands", async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    const navigate = vi.fn((targetId: string) => {
      order.push(targetId);
      return { ok: true, result: "Navigation completed." };
    });
    actionsMock.respondToUiCommandAction
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValueOnce({ ok: true, data: { resolved: true, resumed: false } })
      .mockResolvedValue({ ok: true, data: { resolved: true, resumed: true } });
    const store = new AgentChatStore(root({ navigate }) as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "ui_command",
      commandId: "contacts",
      name: "navigate",
      input: { targetId: "nav-automations" },
    });
    handleEvent({
      seq: 2,
      type: "ui_command",
      commandId: "deals",
      name: "navigate",
      input: { targetId: "nav-dashboard" },
    });

    await vi.advanceTimersByTimeAsync(3000);
    expect(navigate).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(500);
    expect(actionsMock.respondToUiCommandAction).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1500);
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(actionsMock.respondToUiCommandAction).toHaveBeenCalledTimes(4));

    expect(actionsMock.respondToUiCommandAction.mock.calls.slice(0, 3).map(([value]) => value.commandId)).toEqual([
      "contacts",
      "contacts",
      "contacts",
    ]);
    expect(actionsMock.respondToUiCommandAction.mock.calls[3]?.[0].commandId).toBe("deals");
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
  });

  it("stops delivering a browser-command result once the workspace changed and reports nothing", async () => {
    vi.useFakeTimers();
    actionsMock.respondToUiCommandAction.mockResolvedValue(WORKSPACE_CHANGED);
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";

    (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent({
      seq: 1,
      type: "ui_command",
      commandId: "command-stale",
      name: "navigate",
      input: { targetId: "nav-automations" },
    });
    await vi.advanceTimersByTimeAsync(10_000);

    expect(actionsMock.respondToUiCommandAction).toHaveBeenCalledOnce();
    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps an awaited browser outcome bound to the conversation that requested it", async () => {
    const originalConversationId = "00000000-0000-4000-8000-000000000001";
    let resolveNavigation!: (value: { ok: true; result: string }) => void;
    const navigate = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNavigation = resolve;
        }),
    );
    const store = new AgentChatStore(root({ navigate }) as never);
    store.conversationId = originalConversationId;

    (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent({
      seq: 1,
      type: "ui_command",
      commandId: "command-race",
      name: "navigate",
      input: { targetId: "nav-automations" },
    });
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    store.conversationId = "00000000-0000-4000-8000-000000000002";
    resolveNavigation({ ok: true, result: "Navigated to /automations." });

    await vi.waitFor(() =>
      expect(actionsMock.respondToUiCommandAction).toHaveBeenCalledWith({
        conversationId: originalConversationId,
        commandId: "command-race",
        name: "navigate",
        ok: true,
        result: "Navigated to /automations.",
      }),
    );
  });

  it("never acknowledges the removed UI-click command", async () => {
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";

    (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent({
      seq: 1,
      type: "ui_command",
      commandId: "command-2",
      name: "click_ui_target",
      input: { targetId: "automations-display-options" },
    });
    await Promise.resolve();

    expect(actionsMock.respondToUiCommandAction).not.toHaveBeenCalled();
  });

  it("archives a conversation with a reversible undo path", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    const summary = {
      id: conversationId,
      title: "Pipeline review",
      preview: "Summarize my deals",
      updatedAt: new Date("2026-08-06T08:00:00.000Z"),
    };
    actionsMock.archiveAgentConversationAction.mockResolvedValue({
      ok: true,
      data: { activeConversationId: null, conversations: [] },
    });
    actionsMock.restoreAgentConversationAction.mockResolvedValue({
      ok: true,
      data: { activeConversationId: conversationId, conversations: [summary] },
    });
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        id: conversationId,
        title: summary.title,
        messages: [],
      },
    });
    const store = new AgentChatStore(root() as never);
    store.conversationId = conversationId;
    store.conversations = [summary];

    await store.archiveConversation(conversationId);

    expect(store.lastArchivedConversation).toEqual(summary);
    expect(store.conversationId).toBeNull();

    await store.restoreLastArchivedConversation();

    expect(actionsMock.restoreAgentConversationAction).toHaveBeenCalledWith({
      conversationId,
    });
    expect(store.lastArchivedConversation).toBeNull();
    expect(store.conversationId).toBe(conversationId);
  });

  it.each([
    ["archiveConversation", actionsMock.archiveAgentConversationAction],
    ["restoreArchivedConversation", actionsMock.restoreAgentConversationAction],
    ["deleteArchivedConversation", actionsMock.deleteAgentConversationAction],
  ] as const)("says that %s went wrong and reports why", async (change, action) => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    const failure = new Error("offline");
    const store = new AgentChatStore(root() as never);

    action.mockRejectedValueOnce(failure);
    expect(await store[change](conversationId)).toBe(false);
    expect(captureApplicationErrorMock).toHaveBeenCalledExactlyOnceWith(failure);

    action.mockResolvedValueOnce({
      ok: false,
      failure: { kind: "not_found", issues: [{ code: "custom", path: [], message: "unavailable" }] },
    });
    expect(await store[change](conversationId)).toBe(false);
    expect(captureApplicationErrorMock).toHaveBeenLastCalledWith(expect.objectContaining({ message: "unavailable" }));

    const sentence = en.Common.notifications.unexpectedError;
    expect(toastMock.error.mock.calls.map(([message]) => message as string)).toEqual([sentence, sentence]);
  });

  it("preserves existing history and exposes an error when refresh fails", async () => {
    const summary = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "Pipeline review",
      preview: "Summarize my deals",
      updatedAt: new Date("2026-08-06T08:00:00.000Z"),
    };
    actionsMock.listAgentConversationsAction.mockResolvedValueOnce({
      ok: false,
      failure: { kind: "not_found", issues: [{ code: "custom", path: [], message: "unavailable" }] },
    });
    const store = new AgentChatStore(root() as never);
    store.conversations = [summary];

    await store.refreshConversations();

    expect(store.conversations).toEqual([summary]);
    expect(store.historyRefreshError).toBe(true);
  });

  it("ignores an older history refresh that finishes after a newer one", async () => {
    let resolveOlder!: (value: unknown) => void;
    let resolveNewer!: (value: unknown) => void;
    actionsMock.listAgentConversationsAction
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOlder = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNewer = resolve;
          }),
      );
    const store = new AgentChatStore(root() as never);
    const older = store.refreshConversations();
    const newer = store.refreshConversations();

    resolveNewer({
      ok: true,
      data: {
        active: {
          conversations: [
            {
              id: "00000000-0000-4000-8000-000000000002",
              title: "Newer",
              preview: "",
              updatedAt: "2026-08-06T10:00:00.000Z",
            },
          ],
          nextCursor: null,
        },
        archived: { conversations: [], nextCursor: null },
      },
    });
    await newer;
    resolveOlder({
      ok: true,
      data: {
        active: {
          conversations: [
            {
              id: "00000000-0000-4000-8000-000000000001",
              title: "Older",
              preview: "",
              updatedAt: "2026-08-06T09:00:00.000Z",
            },
          ],
          nextCursor: null,
        },
        archived: { conversations: [], nextCursor: null },
      },
    });
    await older;

    expect(store.conversations).toMatchObject([{ title: "Newer" }]);
  });

  it("does not replace history with config polling results while a mutation is in flight", async () => {
    const matching = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "Customer launch",
      preview: "Matching result",
      updatedAt: new Date("2026-08-06T10:00:00.000Z"),
    };
    actionsMock.getAgentConfigAction.mockResolvedValueOnce({
      ok: true,
      data: {
        ...CONFIG,
        conversations: [
          {
            id: "00000000-0000-4000-8000-000000000002",
            title: "Unrelated newest chat",
            preview: "Does not match",
            updatedAt: new Date("2026-08-06T11:00:00.000Z"),
          },
        ],
        conversationNextCursor: "unfiltered-next",
      },
    });
    const store = new AgentChatStore(root() as never);
    store.isHistoryOpen = true;
    store.historyMutationPending = true;
    store.conversations = [matching];
    store.conversationNextCursor = "filtered-next";

    await store.loadConfig();

    expect(store.conversations).toEqual([matching]);
    expect(store.conversationNextCursor).toBe("filtered-next");
  });

  it("preserves already loaded unfiltered history pages during config polling", async () => {
    const loaded = Array.from({ length: 26 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      title: `Chat ${index + 1}`,
      preview: "",
      updatedAt: new Date(2026, 7, 26 - index),
    }));
    actionsMock.getAgentConfigAction.mockResolvedValueOnce({
      ok: true,
      data: {
        ...CONFIG,
        conversations: [{ ...loaded[0], preview: "Updated preview" }],
        conversationNextCursor: "first-page-next",
      },
    });
    const store = new AgentChatStore(root() as never);
    store.isHistoryOpen = true;
    store.conversations = loaded;
    store.conversationNextCursor = "loaded-pages-next";

    await store.loadConfig();

    expect(store.conversations).toHaveLength(26);
    expect(store.conversations[0]?.preview).toBe("Updated preview");
    expect(new Set(store.conversations.map((conversation) => conversation.id)).size).toBe(26);
    expect(store.conversationNextCursor).toBe("loaded-pages-next");
  });

  it("appends stable cursor pages for the current history search", async () => {
    actionsMock.listAgentConversationsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        active: {
          conversations: [
            {
              id: "00000000-0000-4000-8000-000000000002",
              title: "Second page",
              preview: "",
              updatedAt: "2026-08-05T10:00:00.000Z",
            },
          ],
          nextCursor: null,
        },
        archived: null,
      },
    });
    const store = new AgentChatStore(root() as never);
    store.conversationNextCursor = "active-next";
    store.conversations = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        title: "First page",
        preview: "",
        updatedAt: new Date("2026-08-06T10:00:00.000Z"),
      },
    ];

    await store.loadMoreConversations("active");

    expect(actionsMock.listAgentConversationsAction).toHaveBeenCalledWith({
      kind: "active",
      cursor: "active-next",
    });
    expect(store.conversations.map((conversation) => conversation.title)).toEqual(["First page", "Second page"]);
    expect(store.conversationNextCursor).toBeNull();
  });

  it("does not duplicate a conversation if a cursor page overlaps a loaded row", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "Existing chat",
      preview: "",
      updatedAt: new Date("2026-08-06T10:00:00.000Z"),
    };
    actionsMock.listAgentConversationsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        active: {
          conversations: [{ ...conversation, updatedAt: "2026-08-06T10:00:00.000Z" }],
          nextCursor: null,
        },
        archived: null,
      },
    });
    const store = new AgentChatStore(root() as never);
    store.conversations = [conversation];
    store.conversationNextCursor = "active-next";

    await store.loadMoreConversations("active");

    expect(store.conversations).toEqual([conversation]);
    expect(store.conversationNextCursor).toBeNull();
  });

  it("clears a superseded load-more request when a fresh history search wins", async () => {
    let resolveStale!: (value: unknown) => void;
    actionsMock.listAgentConversationsAction
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStale = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        data: {
          active: {
            conversations: [
              {
                id: "00000000-0000-4000-8000-000000000003",
                title: "Fresh result",
                preview: "",
                updatedAt: "2026-08-06T10:00:00.000Z",
              },
            ],
            nextCursor: null,
          },
          archived: { conversations: [], nextCursor: null },
        },
      });
    const store = new AgentChatStore(root() as never);
    store.conversationNextCursor = "old-next";

    const stale = store.loadMoreConversations("active");
    await vi.waitFor(() => expect(store.historyLoadMorePending).toBe("active"));
    await store.refreshConversations();

    expect(store.historyLoadMorePending).toBeNull();
    resolveStale({
      ok: true,
      data: {
        active: {
          conversations: [
            {
              id: "00000000-0000-4000-8000-000000000002",
              title: "Stale result",
              preview: "",
              updatedAt: "2026-08-05T10:00:00.000Z",
            },
          ],
          nextCursor: null,
        },
        archived: null,
      },
    });
    await stale;

    expect(store.historyLoadMorePending).toBeNull();
    expect(store.conversations.map((conversation) => conversation.title)).toEqual(["Fresh result"]);
  });

  it("prepends older transcript pages while keeping their server order", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          title: "Long chat",
          messages: [
            {
              id: "message-new",
              role: "assistant",
              parts: [{ type: "text", text: "Newer message" }],
            },
          ],
          nextCursor: "50",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          title: "Long chat",
          messages: [
            {
              id: "message-old",
              role: "user",
              parts: [{ type: "text", text: "Older message" }],
            },
          ],
          nextCursor: null,
        },
      });
    const store = new AgentChatStore(root() as never);

    await store.selectConversation(conversationId);
    await store.loadOlderMessages();

    expect(actionsMock.getAgentConversationAction).toHaveBeenNthCalledWith(1, conversationId);
    expect(actionsMock.getAgentConversationAction).toHaveBeenNthCalledWith(2, conversationId, "50");
    expect(store.items.map((item) => ("text" in item ? item.text : null))).toEqual(["Older message", "Newer message"]);
    expect(store.olderMessagesCursor).toBeNull();
  });

  it("does not duplicate a message if an older transcript page overlaps the loaded page", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    const newest = {
      id: "message-new",
      role: "assistant",
      parts: [{ type: "text", text: "Newer message" }],
    };
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          title: "Long chat",
          messages: [newest],
          nextCursor: "50",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          title: "Long chat",
          messages: [
            {
              id: "message-old",
              role: "user",
              parts: [{ type: "text", text: "Older message" }],
            },
            newest,
          ],
          nextCursor: null,
        },
      });
    const store = new AgentChatStore(root() as never);

    await store.selectConversation(conversationId);
    await store.loadOlderMessages();

    expect(store.items.map((item) => ("text" in item ? item.text : null))).toEqual(["Older message", "Newer message"]);
  });

  it("opens the reload dialog instead of a toast when older messages fail in a changed workspace", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: { id: conversationId, title: "Long chat", messages: [], nextCursor: "50" },
      })
      .mockRejectedValueOnce(WORKSPACE_CHANGED_ERROR);
    const store = new AgentChatStore(root() as never);

    await store.selectConversation(conversationId);
    await store.loadOlderMessages();

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("serializes history mutations so overlapping archive, restore, and delete requests cannot race", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    let resolveArchive!: (value: unknown) => void;
    actionsMock.archiveAgentConversationAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveArchive = resolve;
        }),
    );
    const store = new AgentChatStore(root() as never);
    store.conversationId = conversationId;
    store.conversations = [
      {
        id: conversationId,
        title: "Archive me",
        preview: "",
        updatedAt: new Date("2026-08-06T10:00:00.000Z"),
      },
    ];

    const archive = store.archiveConversation(conversationId);
    await vi.waitFor(() => expect(store.historyMutationPending).toBe(true));
    store.conversationNextCursor = "next-page";
    await store.loadMoreConversations("active");
    await store.restoreArchivedConversation(conversationId);
    await store.deleteArchivedConversation(conversationId);
    store.newConversation();

    expect(actionsMock.restoreAgentConversationAction).not.toHaveBeenCalled();
    expect(actionsMock.deleteAgentConversationAction).not.toHaveBeenCalled();
    expect(actionsMock.listAgentConversationsAction).not.toHaveBeenCalled();
    expect(store.conversationId).toBe(conversationId);

    resolveArchive({
      ok: true,
      data: { activeConversationId: null, conversations: [], nextCursor: null },
    });
    await expect(archive).resolves.toBe(true);
    expect(store.historyMutationPending).toBe(false);
  });

  it("clears a superseded older-message load when the user switches conversations", async () => {
    const firstId = "00000000-0000-4000-8000-000000000001";
    const secondId = "00000000-0000-4000-8000-000000000002";
    let resolveOlder!: (value: unknown) => void;
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: firstId,
          title: "First",
          messages: [
            {
              id: "new-first",
              role: "assistant",
              parts: [{ type: "text", text: "First chat" }],
            },
          ],
          nextCursor: "50",
        },
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOlder = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: secondId,
          title: "Second",
          messages: [
            {
              id: "new-second",
              role: "assistant",
              parts: [{ type: "text", text: "Second chat" }],
            },
          ],
          nextCursor: null,
        },
      });
    const store = new AgentChatStore(root() as never);
    await store.selectConversation(firstId);

    const stale = store.loadOlderMessages();
    await vi.waitFor(() => expect(store.olderMessagesPending).toBe(true));
    await store.selectConversation(secondId);

    expect(store.olderMessagesPending).toBe(false);
    resolveOlder({
      ok: true,
      data: {
        id: firstId,
        title: "First",
        messages: [
          {
            id: "old-first",
            role: "user",
            parts: [{ type: "text", text: "Old first" }],
          },
        ],
        nextCursor: null,
      },
    });
    await stale;

    expect(store.olderMessagesPending).toBe(false);
    expect(store.conversationId).toBe(secondId);
    expect(store.items).toMatchObject([{ kind: "assistant", text: "Second chat" }]);
  });

  it("permanently removes only a confirmed archived conversation from local history", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    actionsMock.deleteAgentConversationAction.mockResolvedValueOnce({
      ok: true,
      data: { deleted: true },
    });
    const store = new AgentChatStore(root() as never);
    store.archivedConversations = [
      {
        id: conversationId,
        title: "Archived",
        preview: "",
        updatedAt: new Date("2026-08-06T10:00:00.000Z"),
      },
    ];

    await expect(store.deleteArchivedConversation(conversationId)).resolves.toBe(true);

    expect(actionsMock.deleteAgentConversationAction).toHaveBeenCalledWith({
      conversationId,
    });
    expect(store.archivedConversations).toEqual([]);
  });

  it("does not let a stale history request resurrect a permanently deleted chat", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    let resolveRefresh!: (value: unknown) => void;
    actionsMock.listAgentConversationsAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    actionsMock.deleteAgentConversationAction.mockResolvedValueOnce({
      ok: true,
      data: { deleted: true },
    });
    const archived = {
      id: conversationId,
      title: "Archived",
      preview: "",
      updatedAt: new Date("2026-08-06T10:00:00.000Z"),
    };
    const store = new AgentChatStore(root() as never);
    store.archivedConversations = [archived];

    const staleRefresh = store.refreshConversations();
    await vi.waitFor(() => expect(store.historyRefreshPending).toBe(true));
    await store.deleteArchivedConversation(conversationId);
    resolveRefresh({
      ok: true,
      data: {
        active: { conversations: [], nextCursor: null },
        archived: { conversations: [archived], nextCursor: null },
      },
    });
    await staleRefresh;

    expect(store.archivedConversations).toEqual([]);
    expect(store.historyRefreshPending).toBe(false);
    expect(store.historyLoadMorePending).toBeNull();
  });

  it("prevents duplicate approval decisions while one is pending", async () => {
    let resolve!: (value: { ok: true; data: { resolved: true; resumed: true } }) => void;
    actionsMock.respondToApprovalAction.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";
    const item = {
      kind: "approval" as const,
      id: "approval-1",
      requestId: "request-1",
      activity: {
        kind: "records.create" as const,
        resource: "wiki" as const,
        risk: "write" as const,
        affectedResources: ["wiki" as const],
      },
      pendingDecision: null,
      submittedDecision: null,
      retryDecision: null,
      resolution: null,
    };

    const first = store.respondToApproval(item, "approve");
    const second = store.respondToApproval(item, "approve");

    expect(item.pendingDecision).toBe("approve");
    expect(actionsMock.respondToApprovalAction).toHaveBeenCalledOnce();
    await second;
    resolve({ ok: true, data: { resolved: true, resumed: true } });
    await first;
    expect(item.pendingDecision).toBeNull();
    expect(item.submittedDecision).toBe("approve");
    expect(item.resolution).toBeNull();
  });

  it("keeps an accepted approval visibly resuming until the workflow acknowledges it", async () => {
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";
    store.isWorking = true;
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;
    handleEvent({
      seq: 0,
      type: "approval_request",
      requestId: "request-1",
      activity: {
        kind: "records.delete",
        resource: "wiki",
        risk: "sensitive",
        affectedResources: ["wiki"],
      },
    });
    const approval = store.items.find(
      (item): item is Extract<(typeof store.items)[number], { kind: "approval" }> => item.kind === "approval",
    );
    if (!approval) throw new Error("expected approval");

    await store.respondToApproval(approval, "approve");

    expect(approval).toMatchObject({
      pendingDecision: null,
      submittedDecision: "approve",
      resolution: null,
    });
    expect(store.streamStatus).toBe("resuming");
    expect(store.isContinuingAfterApproval).toBe(false);

    handleEvent({
      seq: 1,
      type: "approval_resolved",
      requestId: "request-1",
      decision: "approve",
    });

    expect(approval).toMatchObject({
      pendingDecision: null,
      submittedDecision: null,
      resolution: "approve",
    });
    expect(store.streamStatus).toBe("working");
    expect(store.isContinuingAfterApproval).toBe(true);
  });

  it("hands a hung approval decision to the bounded resume path", async () => {
    vi.useFakeTimers();
    actionsMock.respondToApprovalAction
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValueOnce({ ok: true, data: { resolved: true, resumed: true } });
    const conversationId = "00000000-0000-4000-8000-0000000000be";
    const store = new AgentChatStore(root() as never);
    store.conversationId = conversationId;
    store.isWorking = true;
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;
    handleEvent({
      seq: 0,
      type: "approval_request",
      requestId: "hung-approval-request",
      activity: {
        kind: "records.update",
        resource: "wiki",
        risk: "write",
        affectedResources: ["wiki"],
      },
    });
    const approval = store.items.find(
      (item): item is Extract<(typeof store.items)[number], { kind: "approval" }> => item.kind === "approval",
    );
    if (!approval) throw new Error("Expected an approval request.");

    const responding = store.respondToApproval(approval, "approve");
    expect(approval.pendingDecision).toBe("approve");

    await vi.advanceTimersByTimeAsync(5000);
    await responding;

    expect(approval).toMatchObject({
      pendingDecision: null,
      submittedDecision: "approve",
      retryDecision: null,
      resolution: null,
    });
    expect(store.streamStatus).toBe("resuming");

    await vi.advanceTimersByTimeAsync(500);
    expect(actionsMock.respondToApprovalAction).toHaveBeenCalledTimes(2);
    expect(actionsMock.respondToApprovalAction).toHaveBeenNthCalledWith(2, {
      conversationId,
      requestId: "hung-approval-request",
      decision: "approve",
    });
    handleEvent({
      seq: 1,
      type: "approval_resolved",
      requestId: "hung-approval-request",
      decision: "approve",
    });
    expect(approval).toMatchObject({ pendingDecision: null, submittedDecision: null, resolution: "approve" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("restores a same-decision retry after approval resume attempts are exhausted", async () => {
    vi.useFakeTimers();
    actionsMock.respondToApprovalAction.mockResolvedValue({
      ok: true,
      data: { resolved: true, resumed: false },
    });
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;
    handleEvent({
      seq: 0,
      type: "approval_request",
      requestId: "request-retry",
      activity: {
        kind: "records.delete",
        resource: "wiki",
        risk: "sensitive",
        affectedResources: ["wiki"],
      },
    });
    const approval = store.items.find(
      (item): item is Extract<(typeof store.items)[number], { kind: "approval" }> => item.kind === "approval",
    );
    if (!approval) throw new Error("expected approval");

    await store.respondToApproval(approval, "approve");
    await vi.advanceTimersByTimeAsync(6000);

    expect(actionsMock.respondToApprovalAction).toHaveBeenCalledTimes(4);
    expect(approval).toMatchObject({
      pendingDecision: null,
      submittedDecision: null,
      retryDecision: "approve",
      resolution: null,
    });
    expect(store.streamStatus).toBe("awaitingApproval");

    actionsMock.respondToApprovalAction.mockResolvedValueOnce({
      ok: true,
      data: { resolved: true, resumed: true },
    });
    await store.respondToApproval(approval, "approve");
    expect(approval.submittedDecision).toBe("approve");
    expect(approval.retryDecision).toBeNull();
    vi.useRealTimers();
  });

  it("stops resuming an approval once the workspace changed, without a retry state or toast", async () => {
    vi.useFakeTimers();
    actionsMock.respondToApprovalAction
      .mockResolvedValueOnce({ ok: true, data: { resolved: true, resumed: false } })
      .mockResolvedValue(WORKSPACE_CHANGED);
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000001";
    (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent({
      seq: 0,
      type: "approval_request",
      requestId: "request-stale",
      activity: {
        kind: "records.delete",
        resource: "wiki",
        risk: "sensitive",
        affectedResources: ["wiki"],
      },
    });
    const approval = store.items.find(
      (item): item is Extract<(typeof store.items)[number], { kind: "approval" }> => item.kind === "approval",
    );
    if (!approval) throw new Error("expected approval");

    await store.respondToApproval(approval, "approve");
    await vi.advanceTimersByTimeAsync(6000);

    expect(actionsMock.respondToApprovalAction).toHaveBeenCalledTimes(2);
    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(approval).toMatchObject({ submittedDecision: "approve", retryDecision: null, resolution: null });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("refreshes usage after a rejected send, including a 429 response", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify("limit"), { status: 429 }));
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("hello");

    expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce();
    expect(store.isWorking).toBe(false);
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        text: "hello",
        messageId: expect.any(String),
      }),
    );
    fetchMock.mockRestore();
  });

  it("blocks the page instead of failing the turn when this session's workspace changed elsewhere", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            kind: "conflict",
            issues: [{ code: "custom", path: [], message: "Reload the page", customCode: "workspaceChanged" }],
          },
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      ),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Create a contact for Anna");

    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(store.items.some((item) => item.kind === "user" || item.kind === "turn_error")).toBe(false);
    expect(store.composerDraft).toBe("Create a contact for Anna");
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("does not replay a prior conversation run when the new POST was never admitted", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000008";

    await store.sendMessage("New prompt");

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(actionsMock.getAgentConversationAction).not.toHaveBeenCalled();
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        text: "New prompt",
        retry: false,
      }),
    );
    expect(store.routeRefreshRevision).toBe(0);
    fetchMock.mockRestore();
  });

  it("makes a terminal mutation reloadable without waiting for housekeeping", async () => {
    let resolveConfig!: (value: { ok: true; data: typeof CONFIG }) => void;
    actionsMock.getAgentConfigAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveConfig = resolve;
        }),
    );
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('data: {"seq":1,"type":"turn_done","hasSuccessfulMutation":true}\n\n', {
        headers: {
          "content-type": "text/event-stream",
          "x-conversation-id": "00000000-0000-4000-8000-000000000008",
        },
      }),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("First turn");
    await vi.waitFor(() => expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce());
    await sending;

    expect(store.isWorking).toBe(false);
    expect(store.hasPendingRouteReload).toBe(true);
    expect(store.streamStatus).toBe("finalizing");
    expect(actionsMock.listAgentConversationsAction).not.toHaveBeenCalled();
    expect(store.canInterrupt).toBe(false);
    store.interrupt();
    expect(actionsMock.cancelAgentTurnAction).not.toHaveBeenCalled();

    resolveConfig({ ok: true, data: CONFIG });
    fetchMock.mockRestore();
  });

  it("retries a failed turn with the same id without duplicating its user bubble", () => {
    const store = new AgentChatStore(root() as never);
    const errorItem = {
      kind: "turn_error" as const,
      id: "item-error",
      messageId: "00000000-0000-4000-8000-000000000009",
      text: "try this again",
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000103",
      retry: true,
    };
    store.items = [
      {
        kind: "user",
        id: "item-user",
        messageId: errorItem.messageId,
        text: errorItem.text,
      },
      {
        kind: "assistant",
        id: "item-partial",
        text: "Partial answer",
        streaming: false,
      },
      errorItem,
    ];
    const send = vi.spyOn(store, "sendMessage").mockResolvedValue(undefined);

    store.retryFailedTurn(errorItem);

    expect(store.items).toEqual([
      {
        kind: "user",
        id: "item-user",
        messageId: errorItem.messageId,
        text: errorItem.text,
      },
    ]);
    expect(send).toHaveBeenCalledWith(errorItem.text, {
      appendUser: false,
      contexts: [],
      messageId: errorItem.messageId,
      pageRoute: errorItem.pageRoute,
      retry: true,
    });
  });

  it("never truncates newer transcript state when an older failure is retried", () => {
    const store = new AgentChatStore(root() as never);
    const errorItem = {
      kind: "turn_error" as const,
      id: "old-error",
      messageId: "old-request",
      text: "old request",
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000103",
      retry: true,
    };
    store.items = [
      {
        kind: "user",
        id: "old-user",
        messageId: "old-request",
        text: "old request",
      },
      errorItem,
      {
        kind: "assistant",
        id: "assistant-new",
        text: "A later reply.",
        streaming: false,
      },
    ];
    const send = vi.spyOn(store, "sendMessage").mockResolvedValue(undefined);

    store.retryFailedTurn(errorItem);

    expect(store.items).toHaveLength(3);
    expect(send).not.toHaveBeenCalled();
  });

  it("turns only a proven pre-provider 409 failure into an explicit retry", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000010";
    const clientRequestId = "00000000-0000-4000-8000-000000000101";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          disposition: "failed",
          conversationId,
          userMessageId: "00000000-0000-4000-8000-000000000012",
          clientRequestId,
          retryAllowed: true,
        }),
        {
          status: 409,
          headers: {
            "content-type": "application/json",
            "x-conversation-id": conversationId,
          },
        },
      ),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Retry safely", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
    });

    expect(store.conversationId).toBe(conversationId);
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        messageId: clientRequestId,
        retry: true,
      }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      clientRequestId,
      retry: false,
    });
    fetchMock.mockRestore();
  });

  it("replays the persisted saved-view destination after reconnect", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000013";
    const clientRequestId = "00000000-0000-4000-8000-000000000014";
    const replay = [
      `data: ${JSON.stringify({
        seq: 1,
        type: "message_replay",
        messageId: "assistant-view",
        parts: [
          {
            type: "activity",
            id: "view-call",
            activity: {
              kind: "views.configure",
              affectedResources: [],
              risk: "write",
              viewSurfaceKey: "records:10000000-0000-4000-8000-000000000101",
              viewAction: "update",
              viewKey: "__all__",
              viewHref: "/records/10000000-0000-4000-8000-000000000101?view=__all__",
            },
            status: "done",
          },
        ],
      })}`,
      `data: ${JSON.stringify({
        seq: 2,
        type: "turn_done",
        isError: false,
        terminalCode: "completed",
        assistantMessageId: "assistant-view",
        affectedResources: [],
      })}`,
      "",
    ].join("\n\n");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(replay, {
        headers: {
          "content-type": "text/event-stream",
          "x-conversation-id": conversationId,
        },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Update this view", { messageId: clientRequestId });

    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "activity",
        status: "done",
        activity: expect.objectContaining({ viewHref: "/records/10000000-0000-4000-8000-000000000101?view=__all__" }),
      }),
    );
    fetchMock.mockRestore();
  });

  it("deduplicates a replayed canonical assistant message and does not offer a retry for its terminal error", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000013";
    const clientRequestId = "00000000-0000-4000-8000-000000000014";
    const replay = [
      `data: ${JSON.stringify({
        seq: 1,
        type: "message_replay",
        messageId: "assistant-1",
        parts: [{ type: "text", text: "The saved answer." }],
        createdAt: "2026-08-06T10:00:00.000Z",
      })}`,
      `data: ${JSON.stringify({
        seq: 2,
        type: "turn_done",
        isError: true,
        terminalCode: "partial",
        assistantMessageId: "assistant-1",
        affectedResources: [],
        errorMessage: "max_turns",
      })}`,
      "",
    ].join("\n\n");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(replay, {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      ),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Same request", { messageId: clientRequestId });
    await store.sendMessage("Same request", {
      appendUser: false,
      messageId: clientRequestId,
    });

    expect(store.items.filter((item) => item.kind === "assistant")).toEqual([
      expect.objectContaining({
        messageId: "assistant-1",
        text: "The saved answer.",
        streaming: false,
      }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("keeps a queued follow-up editable when the canonical turn ends in an error", async () => {
    vi.stubGlobal("window", { location: { pathname: "/en/dashboard" } });
    let resolveResponse!: (response: Response) => void;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveResponse = resolve;
        }),
    );
    const store = new AgentChatStore(root() as never);

    const first = store.sendMessage("First turn");
    await vi.waitFor(() => expect(store.isWorking).toBe(true));
    store.setComposerDraft("Keep this follow-up");
    store.submitDraft();
    resolveResponse(
      new Response(
        `data: ${JSON.stringify({
          seq: 1,
          type: "turn_done",
          isError: true,
          terminalCode: "partial",
          affectedResources: [],
          errorMessage: "max_turns",
        })}\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      ),
    );
    await first;

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(store.queuedPrompt).toBe("Keep this follow-up");
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(toastMock.error).not.toHaveBeenCalled();
    fetchMock.mockRestore();
    vi.unstubAllGlobals();
  });

  it.each(["edit", "remove"] as const)(
    "does not send a queued prompt after the user chooses to %s it during config handoff",
    async (action) => {
      const conversationId = "00000000-0000-4000-8000-000000000020";
      let resolveResponse!: (response: Response) => void;
      let resolveConfig!: (value: { ok: true; data: typeof CONFIG }) => void;
      actionsMock.getAgentConfigAction.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveConfig = resolve;
          }),
      );
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveResponse = resolve;
            }),
        )
        .mockResolvedValue(
          new Response('data: {"seq":1,"type":"turn_done","isError":false,"affectedResources":[]}\n\n', {
            headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId },
          }),
        );
      const store = new AgentChatStore(root() as never);

      const sending = store.sendMessage("First turn");
      await vi.waitFor(() => expect(store.isWorking).toBe(true));
      store.setComposerDraft("Queued follow-up");
      store.submitDraft();
      resolveResponse(
        new Response(
          'data: {"seq":1,"type":"turn_done","isError":false,"hasSuccessfulMutation":true,"affectedResources":[]}\n\n',
          {
            headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId },
          },
        ),
      );
      await vi.waitFor(() => expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce());
      expect(store.isWorking).toBe(false);

      if (action === "edit") store.editQueuedPrompt();
      else store.removeQueuedPrompt();
      resolveConfig({ ok: true, data: CONFIG });
      await sending;
      await Promise.resolve();

      expect(fetchMock).toHaveBeenCalledOnce();
      expect(store.queuedPrompt).toBeNull();
      expect(store.queuedPromptNeedsAttention).toBe(false);
      expect(store.composerDraft).toBe(action === "edit" ? "Queued follow-up" : "");
      fetchMock.mockRestore();
    },
  );

  it("does not let Enter bypass a queued prompt that already owns the next turn", () => {
    const store = new AgentChatStore(root() as never);
    const send = vi.spyOn(store, "sendMessage").mockResolvedValue(undefined);
    store.queuedPrompt = "Already queued";
    store.setComposerDraft("Do not jump ahead");

    store.submitDraft();

    expect(send).not.toHaveBeenCalled();
    expect(store.composerDraft).toBe("Do not jump ahead");
    expect(store.queuedPrompt).toBe("Already queued");
  });

  it("rejoins a busy conversation and re-sends the same idempotency key when it frees up", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-000000000015";
    const clientRequestId = "00000000-0000-4000-8000-000000000016";
    let resolveConfig!: (value: { ok: true; data: typeof CONFIG }) => void;
    actionsMock.getAgentConfigAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveConfig = resolve;
        }),
    );
    actionsMock.getAgentConversationAction.mockImplementationOnce(() => new Promise(() => undefined));
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            disposition: "running",
            conversationId,
            userMessageId: "00000000-0000-4000-8000-000000000017",
            clientRequestId,
            retryAllowed: false,
          }),
          {
            status: 409,
            headers: {
              "content-type": "application/json",
              "x-conversation-id": conversationId,
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({
              seq: 0,
              type: "delta",
              text: "Finished in the other tab.",
            })}`,
            `data: ${JSON.stringify({
              seq: 1,
              type: "message_committed",
              messageId: "assistant-running",
            })}`,
            `data: ${JSON.stringify({
              seq: 2,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              assistantMessageId: "assistant-running",
              affectedResources: [],
              errorMessage: null,
            })}`,
            "",
          ].join("\n\n"),
          {
            headers: {
              "content-type": "text/event-stream",
              "x-conversation-id": conversationId,
            },
          },
        ),
      )
      .mockImplementation((_input, init) => {
        const request = JSON.parse(String(init?.body)) as { text: string };
        const assistantMessageId = request.text === "Long request" ? "assistant-running" : "assistant-queued";
        return Promise.resolve(
          new Response(
            [
              `data: ${JSON.stringify({
                seq: 1,
                type: "message_replay",
                messageId: assistantMessageId,
                parts: [{ type: "text", text: `Completed ${request.text}` }],
              })}`,
              `data: ${JSON.stringify({
                seq: 2,
                type: "turn_done",
                isError: false,
                terminalCode: "completed",
                stopReason: null,
                assistantMessageId,
                affectedResources: [],
                errorMessage: null,
              })}`,
              "",
            ].join("\n\n"),
            {
              headers: {
                "content-type": "text/event-stream",
                "x-conversation-id": conversationId,
              },
            },
          ),
        );
      });
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Long request", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000105",
    });
    await vi.waitFor(() => expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce());
    expect(store.isWorking).toBe(true);
    store.setComposerDraft("Queue this while the first turn reconciles");
    store.submitDraft();
    expect(store.queuedPrompt).toBe("Queue this while the first turn reconciles");
    expect(fetchMock).toHaveBeenCalledOnce();

    resolveConfig({ ok: true, data: CONFIG });
    await sending;
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.queuedPrompt).toBe("Queue this while the first turn reconciles");
    await vi.advanceTimersByTimeAsync(5250);
    for (let attempt = 0; attempt < 10 && (fetchMock.mock.calls.length < 4 || store.isWorking); attempt += 1)
      await vi.advanceTimersByTimeAsync(1);

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(`/api/agent/conversations/${conversationId}/stream`);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toMatchObject({
      conversationId,
      clientRequestId,
      text: "Long request",
      retry: false,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toMatchObject({
      conversationId,
      text: "Queue this while the first turn reconciles",
    });
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        messageId: "assistant-running",
        text: "Completed Long request",
      }),
    );
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        messageId: "assistant-queued",
        text: "Completed Queue this while the first turn reconciles",
      }),
    );
    expect(store.items.filter((item) => item.kind === "assistant")).toHaveLength(2);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("keeps a proven running turn stoppable through a slow config handoff", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000025";
    const clientRequestId = "00000000-0000-4000-8000-000000000026";
    let resolveConfig!: (value: { ok: true; data: typeof CONFIG }) => void;
    let resolveReattach!: (value: Response) => void;
    actionsMock.getAgentConfigAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveConfig = resolve;
        }),
    );
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ disposition: "running", conversationId, clientRequestId }), {
          status: 409,
          headers: { "content-type": "application/json", "x-conversation-id": conversationId },
        }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReattach = resolve;
          }),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Stop the recovered turn", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000105",
    });
    await vi.waitFor(() => expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce());

    expect(store.isWorking).toBe(true);
    expect(store.canInterrupt).toBe(true);
    store.interrupt();
    await vi.waitFor(() => expect(actionsMock.cancelAgentTurnAction).toHaveBeenCalledOnce());
    expect(store.streamStatus).toBe("stopping");
    expect(store.canInterrupt).toBe(false);

    resolveConfig({ ok: true, data: CONFIG });
    await sending;
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(store.streamStatus).toBe("stopping");
    expect(store.canInterrupt).toBe(false);

    resolveReattach(
      new Response(
        'data: {"seq":1,"type":"turn_done","isError":true,"terminalCode":"cancelled","affectedResources":[]}\n\n',
        { headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId } },
      ),
    );
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(store.isWorking).toBe(false);
    });
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "This response was stopped." }),
    );
    fetchMock.mockRestore();
  });

  it("reconciles the original busy-turn prompt even if refreshed usage becomes blocked", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000018";
    const clientRequestId = "00000000-0000-4000-8000-000000000019";
    const blockedConfig = {
      ...CONFIG,
      usage: { ...CONFIG.usage, blockedReason: "credits_exhausted" as const },
    };
    let resolveConfig!: (value: { ok: true; data: typeof blockedConfig }) => void;
    actionsMock.getAgentConfigAction
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveConfig = resolve;
          }),
      )
      .mockResolvedValue({ ok: true, data: blockedConfig });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ disposition: "running", conversationId, clientRequestId }), {
          status: 409,
          headers: { "content-type": "application/json", "x-conversation-id": conversationId },
        }),
      )
      .mockResolvedValueOnce(
        new Response('data: {"seq":1,"type":"turn_done","isError":false,"affectedResources":[]}\n\n', {
          headers: { "content-type": "text/event-stream" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify("limit"), {
          status: 429,
          headers: { "content-type": "application/json", "x-conversation-id": conversationId },
        }),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Preserve this prompt", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000105",
    });
    await vi.waitFor(() => expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce());
    expect(store.isWorking).toBe(true);

    resolveConfig({ ok: true, data: blockedConfig });
    await sending;
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(store.isWorking).toBe(false);
    });

    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toMatchObject({
      clientRequestId,
      conversationId,
      text: "Preserve this prompt",
    });
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        messageId: clientRequestId,
        text: "Preserve this prompt",
        retry: false,
      }),
    );
    fetchMock.mockRestore();
  });

  it("stores a validated saved-view destination from the live activity result", () => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "activity",
      id: "view-write",
      activity: {
        kind: "views.configure",
        affectedResources: [],
        risk: "write",
        viewSurfaceKey: "records:10000000-0000-4000-8000-000000000101",
        viewAction: "update",
        viewKey: "__all__",
      },
    });
    handleEvent({
      seq: 2,
      type: "activity_result",
      id: "view-write",
      isError: false,
      status: "done",
      viewHref: "/records/10000000-0000-4000-8000-000000000101?view=__all__",
    });

    const activity = store.items.find(
      (item): item is Extract<AgentChatItem, { kind: "activity" }> => item.kind === "activity",
    );
    expect(activity?.activity.viewHref).toBe("/records/10000000-0000-4000-8000-000000000101?view=__all__");

    handleEvent({
      seq: 3,
      type: "activity",
      id: "invalid-view-write",
      activity: {
        kind: "views.configure",
        affectedResources: [],
        risk: "write",
      },
    });
    handleEvent({
      seq: 4,
      type: "activity_result",
      id: "invalid-view-write",
      isError: false,
      status: "done",
      viewHref: "https://example.com/records/10000000-0000-4000-8000-000000000101?view=__all__",
    });
    const invalid = store.items.find(
      (item): item is Extract<AgentChatItem, { kind: "activity" }> =>
        item.kind === "activity" && item.providerCallId === "invalid-view-write",
    );
    expect(invalid?.activity.viewHref).toBeUndefined();
  });

  it("keeps bounded result context in the live transcript without replacing an input target", () => {
    const store = new AgentChatStore(root() as never);
    const { handleEvent } = store as unknown as { handleEvent: (event: Record<string, unknown>) => void };
    let seq = 0;
    for (const [id, context, resultContext, isError] of [
      ["source", undefined, { labels: ["About us"] }, false],
      ["query", { labels: ["Voice"] }, { labels: ["Voice and tone"] }, false],
      ["invalid", undefined, { labels: ["a", "b", "c", "d"] }, false],
      ["failed", undefined, { labels: ["False success"] }, true],
    ] as const) {
      handleEvent({
        seq: seq++,
        type: "activity",
        id,
        activity: {
          kind: "records.read",
          resource: "wiki",
          risk: "read",
          affectedResources: [],
          ...(context ? { context } : {}),
        },
      });
      handleEvent({ seq: seq++, type: "activity_result", id, isError, context: resultContext });
    }
    expect(store.items.filter((item) => item.kind === "activity").map((item) => item.activity.context)).toEqual([
      { labels: ["About us"] },
      { labels: ["Voice"] },
      undefined,
      undefined,
    ]);
  });

  it("requests one route refresh after successful mutations even without mapped resources", () => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "activity",
      id: "write-1",
      activity: {
        kind: "workspace.configure",
        affectedResources: [],
        risk: "write",
      },
    });
    handleEvent({
      seq: 2,
      type: "activity_result",
      id: "write-1",
      isError: false,
    });
    handleEvent({
      seq: 3,
      type: "activity",
      id: "write-2",
      activity: {
        kind: "team.manage",
        affectedResources: [],
        risk: "sensitive",
      },
    });
    handleEvent({
      seq: 4,
      type: "activity_result",
      id: "write-2",
      isError: false,
    });

    expect(store.routeRefreshRevision).toBe(0);
    handleEvent({
      seq: 5,
      type: "turn_done",
      isError: true,
      terminalCode: "partial",
      assistantMessageId: "assistant-mutating",
      affectedResources: [],
    });
    handleEvent({
      seq: 6,
      type: "turn_done",
      isError: true,
      terminalCode: "partial",
      assistantMessageId: "assistant-mutating",
      affectedResources: [],
    });

    expect(store.routeRefreshRevision).toBe(1);
    expect(store.takeRouteRefreshRequest()).toBe(true);
    expect(store.takeRouteRefreshRequest()).toBe(false);
  });

  it("does not request a route refresh for reads or unsuccessful mutations", () => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "activity",
      id: "read-1",
      activity: {
        kind: "records.read",
        resource: "wiki",
        affectedResources: [],
        risk: "read",
      },
    });
    handleEvent({
      seq: 2,
      type: "activity_result",
      id: "read-1",
      isError: false,
    });
    handleEvent({
      seq: 3,
      type: "activity",
      id: "write-error",
      activity: {
        kind: "records.update",
        resource: "wiki",
        affectedResources: [],
        risk: "write",
      },
    });
    handleEvent({
      seq: 4,
      type: "activity_result",
      id: "write-error",
      isError: true,
    });
    handleEvent({
      seq: 5,
      type: "activity",
      id: "write-cancelled",
      activity: {
        kind: "records.update",
        resource: "wiki",
        affectedResources: [],
        risk: "write",
      },
    });
    handleEvent({
      seq: 6,
      type: "activity_result",
      id: "write-cancelled",
      isError: false,
      status: "cancelled",
    });
    handleEvent({ seq: 7, type: "turn_done", affectedResources: [] });

    expect(store.routeRefreshRevision).toBe(0);
    expect(store.takeRouteRefreshRequest()).toBe(false);
  });

  it("uses affected resources as a refresh fallback when activity events were missed", () => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "turn_done",
      assistantMessageId: "assistant-fallback",
      affectedResources: ["wiki"],
    });

    expect(store.routeRefreshRevision).toBe(1);
  });

  it("uses the authoritative terminal mutation flag when all activity events were missed", () => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "turn_done",
      assistantMessageId: "assistant-authoritative",
      affectedResources: [],
      hasSuccessfulMutation: true,
    });

    expect(store.routeRefreshRevision).toBe(1);
    expect(store.routeSyncStatus).toBe("queued");
  });

  it.each([
    { isError: false, terminalCode: "completed", stopReason: null, expectedStatus: "done" },
    { isError: true, terminalCode: "partial", stopReason: "provider_error", expectedStatus: "error" },
    { isError: true, terminalCode: "cancelled", stopReason: "cancelled", expectedStatus: "cancelled" },
  ])("settles a running activity when the terminal event ends as $terminalCode", (terminal) => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 0,
      type: "activity",
      id: "activity-with-missed-result",
      activity: {
        kind: "records.read",
        resource: "wiki",
        affectedResources: [],
        risk: "read",
      },
    });
    handleEvent({
      seq: 1,
      type: "turn_done",
      isError: terminal.isError,
      terminalCode: terminal.terminalCode,
      stopReason: terminal.stopReason,
      affectedResources: [],
    });

    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "activity",
        providerCallId: "activity-with-missed-result",
        status: terminal.expectedStatus,
      }),
    );
  });

  it.each([
    { terminalCode: "completed", stopReason: null, isError: false, expectedResolution: "timeout" },
    { terminalCode: "partial", stopReason: "provider_error", isError: true, expectedResolution: "timeout" },
    { terminalCode: "cancelled", stopReason: "cancelled", isError: true, expectedResolution: "cancelled" },
  ])("terminalizes an unresolved approval when canonical $terminalCode details are unavailable", (terminal) => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;
    store.items = [{ kind: "user", id: "terminal-user", messageId: "terminal-user", text: "Apply it" }];
    handleEvent({
      seq: 0,
      type: "approval_request",
      requestId: "approval-with-missed-resolution",
      activity: {
        kind: "records.delete",
        resource: "wiki",
        affectedResources: ["wiki"],
        risk: "sensitive",
      },
    });

    handleEvent({
      seq: 1,
      type: "turn_done",
      isError: terminal.isError,
      terminalCode: terminal.terminalCode,
      stopReason: terminal.stopReason,
      assistantMessageId: "unavailable-canonical-message",
      affectedResources: [],
    });

    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "approval",
        requestId: "approval-with-missed-resolution",
        pendingDecision: null,
        submittedDecision: null,
        retryDecision: null,
        resolution: terminal.expectedResolution,
      }),
    );
  });

  it("completes a soft route refresh without clearing a newer queued refresh", () => {
    const store = new AgentChatStore(root() as never);

    runInAction(() => {
      store.streamStatus = "finalizing";
    });
    store.markRouteSyncRefreshing();
    store.markRouteSyncComplete();
    expect(store.routeSyncStatus).toBe("idle");
    expect(store.streamStatus).toBe("idle");

    store.markRouteSyncRefreshing();
    runInAction(() => {
      store.routeSyncStatus = "queued";
      store.streamStatus = "finalizing";
    });
    store.markRouteSyncComplete();
    expect(store.routeSyncStatus).toBe("queued");
    expect(store.streamStatus).toBe("finalizing");
  });

  it("reconnects an active durable stream from the next confirmed sequence", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000051";
    actionsMock.getAgentConversationAction.mockResolvedValueOnce({
      ok: true,
      data: {
        activeTurn: true,
        messages: [],
        nextCursor: null,
      },
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response('data: {"seq":4,"type":"delta","text":"Working"}\n\n', {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          `data: ${JSON.stringify({
            seq: 5,
            type: "turn_done",
            assistantMessageId: "assistant-reconnected",
            affectedResources: [],
            hasSuccessfulMutation: true,
          })}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Apply the change");

    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(`/api/agent/conversations/${conversationId}/stream?startIndex=5`);
    expect(store.items).toContainEqual(expect.objectContaining({ kind: "assistant", text: "Working" }));
    expect(store.routeRefreshRevision).toBe(1);
    expect(store.streamStatus).toBe("finalizing");
    fetchMock.mockRestore();
  });

  it("hydrates the canonical answer when the terminal event arrives without message content", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000054";
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        activeTurn: false,
        messages: [
          {
            id: "assistant-canonical",
            role: "assistant",
            parts: [{ type: "text", text: "The complete saved answer." }],
          },
        ],
        nextCursor: null,
      },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        `data: ${JSON.stringify({
          seq: 0,
          type: "turn_done",
          assistantMessageId: "assistant-canonical",
          isError: false,
          terminalCode: "completed",
          stopReason: null,
          affectedResources: [],
        })}\n\n`,
        {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        },
      ),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Give me the complete answer");

    expect(store.items.filter((item) => item.kind === "assistant")).toEqual([
      expect.objectContaining({
        messageId: "assistant-canonical",
        text: "The complete saved answer.",
        streaming: false,
      }),
    ]);
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it.each(["failed", "hung"])("recovers a committed answer after the first canonical request %s", async (failure) => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-000000000071";
    if (failure === "failed")
      actionsMock.getAgentConversationAction.mockRejectedValueOnce(new Error("temporary history outage"));
    else actionsMock.getAgentConversationAction.mockImplementationOnce(() => new Promise(() => undefined));
    actionsMock.getAgentConversationAction.mockResolvedValueOnce({
      ok: true,
      data: {
        activeTurn: false,
        messages: [
          {
            id: "saved-terminal-answer",
            role: "assistant",
            parts: [{ type: "text", text: "The saved answer survived the history outage." }],
          },
        ],
        nextCursor: null,
      },
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          `data: ${JSON.stringify({ seq: 0, type: "turn_done", assistantMessageId: "saved-terminal-answer", isError: false, terminalCode: "completed", affectedResources: [] })}\n\n`,
          { headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId } },
        ),
      );
    const store = new AgentChatStore(root() as never);
    const sending = store.sendMessage("Recover the committed answer");
    await vi.advanceTimersByTimeAsync(5250);
    await sending;
    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        messageId: "saved-terminal-answer",
        text: "The saved answer survived the history outage.",
        streaming: false,
      }),
    );
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(store.hasInSessionTerminalResult).toBe(true);
    expect(store.isWorking).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    fetchMock.mockRestore();
  });

  it("retries a reattached canonical timeout with the client request id rather than the persisted user id", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-00000000005d";
    const persistedUserId = "00000000-0000-4000-8000-00000000005e";
    const clientRequestId = "00000000-0000-4000-8000-00000000005f";
    const assistantMessageId = "00000000-0000-4000-8000-000000000060";
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: true,
          messages: [
            {
              id: persistedUserId,
              role: "user",
              parts: [{ type: "text", text: "Recover the persisted turn" }],
              turn: {
                clientRequestId,
                status: "running",
                assistantMessageId: null,
                terminalCode: null,
              },
            },
          ],
          nextCursor: null,
        },
      })
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockImplementationOnce(() => new Promise(() => undefined));
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({ seq: 0, type: "delta", text: "Partial persisted answer" })}`,
            `data: ${JSON.stringify({ seq: 1, type: "message_committed", messageId: assistantMessageId })}`,
            `data: ${JSON.stringify({
              seq: 2,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              stopReason: null,
              assistantMessageId,
              affectedResources: [],
            })}`,
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({
              seq: 0,
              type: "message_replay",
              messageId: assistantMessageId,
              parts: [{ type: "text", text: "The complete persisted answer." }],
            })}`,
            `data: ${JSON.stringify({
              seq: 1,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              stopReason: null,
              assistantMessageId,
              affectedResources: [],
            })}`,
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    await store.selectConversationForEmbeddedViewer(conversationId);
    await vi.advanceTimersByTimeAsync(10_250);
    for (let attempt = 0; attempt < 10 && store.isWorking; attempt += 1) await vi.advanceTimersByTimeAsync(1);

    const turnError = store.items.findLast(
      (item): item is Extract<(typeof store.items)[number], { kind: "turn_error" }> => item.kind === "turn_error",
    );
    expect(turnError).toMatchObject({ messageId: clientRequestId, text: "Recover the persisted turn" });
    expect(store.items).toContainEqual(expect.objectContaining({ kind: "user", messageId: persistedUserId }));

    if (!turnError) throw new Error("Expected a recoverable reattached turn error.");
    store.retryFailedTurn(turnError);
    for (let attempt = 0; attempt < 10 && store.isWorking; attempt += 1) await vi.advanceTimersByTimeAsync(1);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      conversationId,
      clientRequestId,
      text: "Recover the persisted turn",
    });
    expect(store.items.filter((item) => item.kind === "user")).toEqual([
      expect.objectContaining({ messageId: persistedUserId }),
    ]);
    expect(store.items.filter((item) => item.kind === "assistant")).toEqual([
      expect.objectContaining({ messageId: assistantMessageId, text: "The complete persisted answer." }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("shows a recoverable turn error after bounded canonical reconciliation requests exhaust", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-00000000005a";
    const clientRequestId = "00000000-0000-4000-8000-00000000005b";
    actionsMock.getAgentConversationAction
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockImplementationOnce(() => new Promise(() => undefined));
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({ seq: 0, type: "delta", text: "Only part of the answer" })}`,
            `data: ${JSON.stringify({
              seq: 1,
              type: "message_committed",
              messageId: "unavailable-terminal-answer",
            })}`,
            `data: ${JSON.stringify({
              seq: 2,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              stopReason: null,
              assistantMessageId: "unavailable-terminal-answer",
              affectedResources: [],
            })}`,
            "",
          ].join("\n\n"),
          {
            headers: {
              "content-type": "text/event-stream",
              "x-conversation-id": conversationId,
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({
              seq: 0,
              type: "message_replay",
              messageId: "unavailable-terminal-answer",
              parts: [{ type: "text", text: "The complete answer after retry." }],
            })}`,
            `data: ${JSON.stringify({
              seq: 1,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              stopReason: null,
              assistantMessageId: "unavailable-terminal-answer",
              affectedResources: [],
            })}`,
            "",
          ].join("\n\n"),
          {
            headers: {
              "content-type": "text/event-stream",
              "x-conversation-id": conversationId,
            },
          },
        ),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Keep this retryable", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
    });
    await vi.advanceTimersByTimeAsync(10_250);
    await sending;

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        messageId: clientRequestId,
        text: "Keep this retryable",
        pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
        retry: false,
      }),
    );
    const turnError = store.items.findLast(
      (item): item is Extract<(typeof store.items)[number], { kind: "turn_error" }> => item.kind === "turn_error",
    );
    expect(turnError && store.canRetryFailedTurn(turnError)).toBe(true);
    expect(store.hasInSessionTerminalResult).toBe(false);
    expect(store.isWorking).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    if (!turnError) throw new Error("Expected a recoverable turn error.");
    store.retryFailedTurn(turnError);
    for (let attempt = 0; attempt < 10 && store.isWorking; attempt += 1) await vi.advanceTimersByTimeAsync(1);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.items.filter((item) => item.kind === "assistant")).toEqual([
      expect.objectContaining({
        messageId: "unavailable-terminal-answer",
        text: "The complete answer after retry.",
        streaming: false,
      }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("does not turn a cancelled terminal snapshot timeout into a transport retry", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-00000000005c";
    actionsMock.getAgentConversationAction.mockImplementationOnce(() => new Promise(() => undefined));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        `data: ${JSON.stringify({
          seq: 0,
          type: "turn_done",
          isError: true,
          terminalCode: "cancelled",
          stopReason: "cancelled",
          assistantMessageId: "cancelled-terminal-answer",
          affectedResources: [],
        })}\n\n`,
        {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        },
      ),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Stop this terminal result");
    await vi.advanceTimersByTimeAsync(5000);
    await sending;

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledOnce();
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(store.hasInSessionTerminalResult).toBe(true);
    expect(store.isWorking).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    fetchMock.mockRestore();
  });

  it("replaces a truncated current turn with every authoritative persisted message part", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000059";
    const canonicalActivity = {
      kind: "records.update",
      resource: "wiki",
      affectedResources: ["wiki"],
      risk: "write",
    };
    const canonicalApproval = {
      kind: "records.delete",
      resource: "wiki",
      affectedResources: ["wiki"],
      risk: "sensitive",
    };
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        activeTurn: false,
        messages: [
          {
            id: "assistant-authoritative-parts",
            role: "assistant",
            parts: [
              { type: "activity", id: "write-authoritative", status: "done", activity: canonicalActivity },
              { type: "approval", id: "approval-authoritative", status: "approved", activity: canonicalApproval },
              { type: "text", text: "The complete authoritative answer." },
            ],
          },
        ],
        nextCursor: null,
      },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        [
          `data: ${JSON.stringify({ seq: 0, type: "activity", id: "write-authoritative", activity: canonicalActivity })}`,
          `data: ${JSON.stringify({
            seq: 1,
            type: "approval_request",
            requestId: "approval-authoritative",
            activity: canonicalApproval,
          })}`,
          `data: ${JSON.stringify({ seq: 2, type: "delta", text: "The truncated answer" })}`,
          `data: ${JSON.stringify({
            seq: 3,
            type: "message_committed",
            messageId: "assistant-authoritative-parts",
          })}`,
          `data: ${JSON.stringify({
            seq: 4,
            type: "turn_done",
            isError: false,
            terminalCode: "completed",
            stopReason: null,
            assistantMessageId: "assistant-authoritative-parts",
            affectedResources: ["wiki"],
          })}`,
          "",
        ].join("\n\n"),
        {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        },
      ),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Return the whole result");

    expect(store.items).not.toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "The truncated answer" }),
    );
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        messageId: "assistant-authoritative-parts",
        text: "The complete authoritative answer.",
      }),
    );
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "activity", providerCallId: "write-authoritative", status: "done" }),
    );
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "approval", requestId: "approval-authoritative", resolution: "approve" }),
    );
    fetchMock.mockRestore();
  });

  it("turns a timed-out admission into a visible idempotent retry instead of loading forever", async () => {
    vi.useFakeTimers();
    const clientRequestId = "00000000-0000-4000-8000-000000000056";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => rejectFetchWhenAborted(init));
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Recover this admission", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
    });
    await vi.advanceTimersByTimeAsync(15000);
    await sending;

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(store.isWorking).toBe(false);
    expect(store.streamStatus).toBe("idle");
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        messageId: clientRequestId,
        text: "Recover this admission",
        retry: false,
      }),
    );
    expect(
      store.canRetryFailedTurn(store.items.at(-1) as Extract<(typeof store.items)[number], { kind: "turn_error" }>),
    ).toBe(true);
    fetchMock.mockRestore();
  });

  it("recovers an inactive stream connection while the durable turn keeps running", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-000000000055";
    const stalledStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"seq":0,"type":"progress","phase":"working"}\n\n'));
      },
    });
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: true,
          messages: [],
          nextCursor: null,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: false,
          messages: [
            {
              id: "assistant-after-inactivity",
              role: "assistant",
              parts: [{ type: "text", text: "Recovered without stopping the run." }],
            },
          ],
          nextCursor: null,
        },
      });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(stalledStream, {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          `data: ${JSON.stringify({
            seq: 1,
            type: "turn_done",
            assistantMessageId: "assistant-after-inactivity",
            isError: false,
            affectedResources: [],
          })}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Keep running through a dead connection");
    await vi.advanceTimersByTimeAsync(61000);
    await sending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(`/api/agent/conversations/${conversationId}/stream?startIndex=1`);
    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        text: "Recovered without stopping the run.",
      }),
    );
    expect(store.isWorking).toBe(false);
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("recovers from a failed snapshot when a later snapshot confirms the saved result", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000bf";
    const clientRequestId = "00000000-0000-4000-8000-0000000000c0";
    const assistantMessageId = "snapshot-retry-assistant";
    actionsMock.getAgentConversationAction
      .mockRejectedValueOnce(new Error("temporary snapshot outage"))
      .mockResolvedValueOnce({
        ok: true,
        data: {
          activeTurn: false,
          messages: [
            {
              id: "snapshot-retry-user-db-id",
              role: "user",
              parts: [{ type: "text", text: "Recover after the snapshot outage" }],
              turn: {
                clientRequestId,
                status: "completed",
                assistantMessageId,
                terminalCode: "completed",
              },
            },
            {
              id: assistantMessageId,
              role: "assistant",
              parts: [{ type: "text", text: "The later snapshot recovered the answer." }],
            },
          ],
          nextCursor: null,
        },
      });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("", {
          headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId },
        }),
      )
      .mockResolvedValueOnce(new Response("", { headers: { "content-type": "text/event-stream" } }));
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Recover after the snapshot outage", { messageId: clientRequestId });
    await vi.advanceTimersByTimeAsync(250);
    await sending;

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.items.filter((item) => item.kind === "assistant")).toEqual([
      expect.objectContaining({
        messageId: assistantMessageId,
        text: "The later snapshot recovered the answer.",
        streaming: false,
      }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(store.isWorking).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    fetchMock.mockRestore();
  });

  it("refreshes a proven mutation when two unavailable snapshots end in a recoverable turn", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000c1";
    const clientRequestId = "00000000-0000-4000-8000-0000000000c2";
    actionsMock.getAgentConversationAction
      .mockRejectedValueOnce(new Error("first snapshot outage"))
      .mockRejectedValueOnce(new Error("second snapshot outage"));
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({
              seq: 0,
              type: "activity",
              id: "snapshot-failure-write",
              activity: {
                kind: "records.update",
                resource: "wiki",
                affectedResources: ["wiki"],
                risk: "write",
              },
            })}`,
            `data: ${JSON.stringify({
              seq: 1,
              type: "activity_result",
              id: "snapshot-failure-write",
              isError: false,
              status: "done",
            })}`,
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId } },
        ),
      )
      .mockResolvedValueOnce(new Response("", { headers: { "content-type": "text/event-stream" } }));
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Do not reconnect forever", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
    });
    await vi.advanceTimersByTimeAsync(250);
    await sending;

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        messageId: clientRequestId,
        text: "Do not reconnect forever",
        pageRoute: "/en/records/10000000-0000-4000-8000-000000000101",
        retry: false,
      }),
    );
    const error = store.items.findLast(
      (item): item is Extract<(typeof store.items)[number], { kind: "turn_error" }> => item.kind === "turn_error",
    );
    expect(error && store.canRetryFailedTurn(error)).toBe(true);
    expect(store.routeRefreshRevision).toBe(1);
    expect(store.hasPendingRouteReload).toBe(true);
    expect(store.isWorking).toBe(false);
    expect(store.streamStatus).toBe("finalizing");
    expect(vi.getTimerCount()).toBe(0);
    fetchMock.mockRestore();
  });

  it("treats repeated null snapshots as unavailable and stops reconnecting empty streams", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000c3";
    const clientRequestId = "00000000-0000-4000-8000-0000000000c4";
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: false,
        failure: { kind: "not_found", issues: [{ code: "custom", path: [], message: "unavailable" }] },
      })
      .mockResolvedValueOnce({
        ok: false,
        failure: { kind: "not_found", issues: [{ code: "custom", path: [], message: "unavailable" }] },
      });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("", {
          headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId },
        }),
      )
      .mockResolvedValueOnce(new Response("", { headers: { "content-type": "text/event-stream" } }));
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Recover from null snapshots", {
      messageId: clientRequestId,
      pageRoute: "/en/records/10000000-0000-4000-8000-000000000105",
    });
    await vi.advanceTimersByTimeAsync(250);
    await sending;

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        messageId: clientRequestId,
        text: "Recover from null snapshots",
        pageRoute: "/en/records/10000000-0000-4000-8000-000000000105",
        retry: false,
      }),
    );
    const error = store.items.findLast(
      (item): item is Extract<(typeof store.items)[number], { kind: "turn_error" }> => item.kind === "turn_error",
    );
    expect(error && store.canRetryFailedTurn(error)).toBe(true);
    expect(store.isWorking).toBe(false);
    expect(store.streamStatus).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
    fetchMock.mockRestore();
  });

  it("stops recovering a broken stream once the workspace changed, without a recovery error or report", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000c5";
    actionsMock.getAgentConversationAction.mockRejectedValue(WORKSPACE_CHANGED_ERROR);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("", {
        headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId },
      }),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Recover in a changed workspace");
    await vi.advanceTimersByTimeAsync(10_000);
    await sending;

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledOnce();
    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("stops rejoining a stream that answers with a changed workspace and reports nothing", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000c6";
    actionsMock.getAgentConversationAction.mockResolvedValueOnce({
      ok: true,
      data: { activeTurn: true, messages: [], nextCursor: null },
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("", {
          headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              kind: "conflict",
              issues: [{ code: "custom", path: [], message: "Reload the page", customCode: "workspaceChanged" }],
            },
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Rejoin in a changed workspace");
    await vi.advanceTimersByTimeAsync(10_000);
    await sending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("stops reconciling a finished turn once the workspace changed, without a recovery error", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-0000000000c7";
    actionsMock.getAgentConversationAction.mockRejectedValue(WORKSPACE_CHANGED_ERROR);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        `data: ${JSON.stringify({
          seq: 0,
          type: "turn_done",
          isError: false,
          terminalCode: "completed",
          assistantMessageId: "unseen-terminal-answer",
          affectedResources: [],
        })}\n\n`,
        {
          headers: { "content-type": "text/event-stream", "x-conversation-id": conversationId },
        },
      ),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Finish in a changed workspace");
    await vi.advanceTimersByTimeAsync(10_000);
    await sending;

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledOnce();
    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("bounds a hung recovery snapshot and rejoins the still-running durable turn", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-000000000057";
    actionsMock.getAgentConversationAction
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValueOnce({ ok: true, data: { activeTurn: true, messages: [], nextCursor: null } });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("", {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      )
      .mockRejectedValueOnce(new TypeError("temporary reconnect outage"))
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({
              seq: 0,
              type: "message_replay",
              messageId: "assistant-after-snapshot-timeout",
              parts: [{ type: "text", text: "Recovered after the snapshot timed out." }],
            })}`,
            `data: ${JSON.stringify({
              seq: 1,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              stopReason: null,
              assistantMessageId: "assistant-after-snapshot-timeout",
              affectedResources: [],
            })}`,
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Survive a hung snapshot");
    await vi.advanceTimersByTimeAsync(17000);
    await sending;

    expect(actionsMock.getAgentConversationAction).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain(`/api/agent/conversations/${conversationId}/stream`);
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "Recovered after the snapshot timed out." }),
    );
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("aborts a hung reconnect request and continues rejoining the durable turn", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-000000000058";
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({ ok: true, data: { activeTurn: true, messages: [], nextCursor: null } })
      .mockResolvedValueOnce({ ok: true, data: { activeTurn: true, messages: [], nextCursor: null } });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("", {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      )
      .mockImplementationOnce((_input, init) => rejectFetchWhenAborted(init))
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({
              seq: 0,
              type: "message_replay",
              messageId: "assistant-after-reconnect-timeout",
              parts: [{ type: "text", text: "Recovered after reconnecting again." }],
            })}`,
            `data: ${JSON.stringify({
              seq: 1,
              type: "turn_done",
              isError: false,
              terminalCode: "completed",
              stopReason: null,
              assistantMessageId: "assistant-after-reconnect-timeout",
              affectedResources: [],
            })}`,
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Survive a hung reconnect");
    await vi.advanceTimersByTimeAsync(17000);
    await sending;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain(`/api/agent/conversations/${conversationId}/stream`);
    expect(store.items).toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "Recovered after reconnecting again." }),
    );
    expect(reportApplicationErrorMock).not.toHaveBeenCalled();
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("reports a reconnect outage once while retries continue", async () => {
    vi.useFakeTimers();
    const conversationId = "00000000-0000-4000-8000-000000000053";
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        activeTurn: true,
        messages: [],
        nextCursor: null,
      },
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response('data: {"seq":1,"type":"delta","text":"Working"}\n\n', {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      )
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new TypeError("still offline"))
      .mockResolvedValueOnce(
        new Response('data: {"seq":2,"type":"turn_done","isError":false,"affectedResources":[]}\n\n', {
          headers: { "content-type": "text/event-stream" },
        }),
      );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Keep reconnecting");
    await vi.advanceTimersByTimeAsync(2000);
    await sending;

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(reportApplicationErrorMock).toHaveBeenCalledOnce();
    vi.useRealTimers();
    fetchMock.mockRestore();
  });

  it("ignores a duplicate durable event received after reconnecting", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000052";
    const descriptor = {
      kind: "records.update",
      resource: "wiki",
      affectedResources: [],
      risk: "write",
    };
    actionsMock.getAgentConversationAction.mockResolvedValueOnce({
      ok: true,
      data: {
        activeTurn: true,
        messages: [],
        nextCursor: null,
      },
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(`data: ${JSON.stringify({ seq: 0, type: "activity", id: "write-1", activity: descriptor })}\n\n`, {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          [
            `data: ${JSON.stringify({ seq: 0, type: "activity", id: "write-1", activity: descriptor })}`,
            `data: ${JSON.stringify({ seq: 1, type: "activity_result", id: "write-1", isError: false })}`,
            `data: ${JSON.stringify({
              seq: 2,
              type: "turn_done",
              assistantMessageId: "assistant-deduped",
              affectedResources: [],
              hasSuccessfulMutation: true,
            })}`,
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Apply once");

    expect(store.items.filter((item) => item.kind === "activity" && item.providerCallId === "write-1")).toHaveLength(1);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("startIndex=1");
    expect(store.routeRefreshRevision).toBe(1);
    fetchMock.mockRestore();
  });

  it("detects completed replay mutations and deduplicates the same logical turn", async () => {
    const clientRequestId = "00000000-0000-4000-8000-000000000031";
    const replay = [
      `data: ${JSON.stringify({
        seq: 1,
        type: "message_replay",
        messageId: "assistant-replayed-mutation",
        parts: [
          {
            type: "activity",
            id: "write-replayed",
            activity: {
              kind: "workspace.configure",
              affectedResources: [],
              risk: "write",
            },
            status: "done",
          },
        ],
        createdAt: "2026-08-28T10:00:00.000Z",
      })}`,
      `data: ${JSON.stringify({
        seq: 2,
        type: "turn_done",
        isError: false,
        terminalCode: "completed",
        assistantMessageId: "assistant-replayed-mutation",
        affectedResources: [],
      })}`,
      "",
    ].join("\n\n");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(replay, {
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Apply the change", { messageId: clientRequestId });
    expect(store.routeRefreshRevision).toBe(1);
    expect(store.takeRouteRefreshRequest()).toBe(true);

    await store.sendMessage("Apply the change", {
      appendUser: false,
      messageId: clientRequestId,
    });

    expect(store.routeRefreshRevision).toBe(1);
    expect(store.takeRouteRefreshRequest()).toBe(false);
    fetchMock.mockRestore();
  });

  it("requests a fallback route refresh when a stream ends after a successful mutation", async () => {
    const stream = [
      `data: ${JSON.stringify({
        seq: 1,
        type: "activity",
        id: "write-before-eof",
        activity: {
          kind: "records.update",
          resource: "wiki",
          affectedResources: [],
          risk: "write",
        },
      })}`,
      `data: ${JSON.stringify({
        seq: 2,
        type: "activity_result",
        id: "write-before-eof",
        isError: false,
        status: "done",
      })}`,
      "",
    ].join("\n\n");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream, {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Apply the change");

    expect(store.routeRefreshRevision).toBe(1);
    expect(store.takeRouteRefreshRequest()).toBe(true);
    expect(store.takeRouteRefreshRequest()).toBe(false);
    fetchMock.mockRestore();
  });

  it("requests a fallback route refresh when a successful mutation stream is stopped", async () => {
    const encoder = new TextEncoder();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  [
                    `data: ${JSON.stringify({
                      seq: 1,
                      type: "activity",
                      id: "write-before-stop",
                      activity: {
                        kind: "records.update",
                        resource: "wiki",
                        affectedResources: [],
                        risk: "write",
                      },
                    })}`,
                    `data: ${JSON.stringify({
                      seq: 2,
                      type: "activity_result",
                      id: "write-before-stop",
                      isError: false,
                      status: "done",
                    })}`,
                    "",
                  ].join("\n\n"),
                ),
              );
              init?.signal?.addEventListener(
                "abort",
                () => controller.error(new DOMException("Aborted", "AbortError")),
                { once: true },
              );
            },
          }),
          {
            headers: {
              "content-type": "text/event-stream",
              "x-conversation-id": "00000000-0000-4000-8000-000000000081",
            },
          },
        ),
      ),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Apply then stop");
    await vi.waitFor(() =>
      expect(store.items).toContainEqual(
        expect.objectContaining({
          kind: "activity",
          providerCallId: "write-before-stop",
          status: "done",
        }),
      ),
    );
    expect(store.routeRefreshRevision).toBe(0);

    store.interrupt();
    await sending;

    expect(store.routeRefreshRevision).toBe(1);
    expect(store.takeRouteRefreshRequest()).toBe(true);
    fetchMock.mockRestore();
  });

  it("resets terminal tracking and refreshes after a reattached stream ends following a mutation", async () => {
    const stream = [
      `data: ${JSON.stringify({
        seq: 1,
        type: "activity",
        id: "reattached-write",
        activity: {
          kind: "records.create",
          resource: "messages",
          affectedResources: [],
          risk: "write",
        },
      })}`,
      `data: ${JSON.stringify({
        seq: 2,
        type: "activity_result",
        id: "reattached-write",
        isError: false,
        status: "done",
      })}`,
      `data: ${JSON.stringify({
        seq: 3,
        type: "turn_done",
        isError: false,
        hasSuccessfulMutation: true,
        affectedResources: [],
      })}`,
      "",
    ].join("\n\n");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream, {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await (
      store as unknown as {
        reattachStream: (conversationId: string, loadVersion: number) => Promise<void>;
      }
    ).reattachStream("00000000-0000-4000-8000-000000000041", 0);

    expect(store.routeRefreshRevision).toBe(1);
    await vi.waitFor(() => expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce());
    expect(actionsMock.listAgentConversationsAction).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("refreshes config and history after a read-only reattached turn", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('data: {"seq":1,"type":"turn_done","isError":false,"affectedResources":[]}\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await (
      store as unknown as {
        reattachStream: (conversationId: string, loadVersion: number) => Promise<void>;
      }
    ).reattachStream("00000000-0000-4000-8000-000000000042", 0);

    expect(store.routeRefreshRevision).toBe(0);
    await vi.waitFor(() => {
      expect(actionsMock.getAgentConfigAction).toHaveBeenCalledOnce();
      expect(actionsMock.listAgentConversationsAction).toHaveBeenCalledOnce();
    });
    fetchMock.mockRestore();
  });

  it("drops a superseded retry chip and keeps the surviving attempt", () => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;
    const descriptor = {
      kind: "records.create",
      resource: "wiki",
      affectedResources: [],
      risk: "write",
    };

    handleEvent({ seq: 1, type: "activity", id: "f1", activity: descriptor });
    handleEvent({ seq: 2, type: "activity_result", id: "f1", isError: true });
    handleEvent({ seq: 3, type: "activity_superseded", id: "f1" });
    handleEvent({ seq: 4, type: "activity", id: "f2", activity: descriptor });
    handleEvent({ seq: 5, type: "activity_result", id: "f2", isError: false });

    const chips = store.items.filter((item) => item.kind === "activity");
    expect(chips).toHaveLength(1);
    expect(chips[0]).toMatchObject({ providerCallId: "f2", status: "done" });
  });

  it("keeps only a human-safe activity descriptor as the streamed tool completes", () => {
    const store = new AgentChatStore(root() as never);
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "activity",
      id: "tool-1",
      activity: {
        kind: "records.read",
        resource: "wiki",
        affectedResources: [],
        risk: "read",
      },
    });
    handleEvent({
      seq: 2,
      type: "activity_result",
      id: "tool-1",
      isError: false,
    });

    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "activity",
        id: expect.any(String),
        providerCallId: "tool-1",
        status: "done",
        activity: expect.objectContaining({
          kind: "records.read",
          resource: "wiki",
        }),
      }),
    );
  });

  it("scopes reused provider tool ids to the current stream without mutating persisted activity", () => {
    const store = new AgentChatStore(root() as never);
    store.items = [
      {
        kind: "activity",
        id: "persisted-local-id",
        providerCallId: "tool-1",
        turnKey: "message-old",
        activity: {
          kind: "records.read",
          resource: "wiki",
          affectedResources: [],
          risk: "read",
        },
        status: "done",
      },
    ];
    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;

    handleEvent({
      seq: 1,
      type: "activity",
      id: "tool-1",
      activity: {
        kind: "records.read",
        resource: "widgets",
        affectedResources: [],
        risk: "read",
      },
    });
    handleEvent({
      seq: 2,
      type: "activity_result",
      id: "tool-1",
      isError: false,
    });

    const activities = store.items.filter((item) => item.kind === "activity");
    expect(activities).toHaveLength(2);
    expect(new Set(activities.map((item) => item.id)).size).toBe(2);
    expect(activities[0]).toMatchObject({
      id: "persisted-local-id",
      status: "done",
      turnKey: "message-old",
    });
    expect(activities[1]).toMatchObject({
      providerCallId: "tool-1",
      status: "done",
      turnKey: "stream-0",
    });
  });

  it("shows a repair state when a successful HTTP stream closes without a terminal event", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('data: {"seq":1,"type":"delta","text":"Partial"}\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Do the work", {
      messageId: "00000000-0000-4000-8000-000000000099",
    });

    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "turn_error",
        text: "Do the work",
        retry: false,
      }),
    );
    expect(store.isWorking).toBe(false);
    expect(store.routeRefreshRevision).toBe(0);
    fetchMock.mockRestore();
  });

  it("does not auto-send a queued prompt after an inactive snapshot with no terminal event", async () => {
    const encoder = new TextEncoder();
    let closeStream!: () => void;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('data: {"seq":1,"type":"delta","text":"Working"}\n\n'));
            closeStream = () => controller.close();
          },
        }),
        {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": "00000000-0000-4000-8000-000000000090",
          },
        },
      ),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("First prompt");
    await vi.waitFor(() =>
      expect(store.items).toContainEqual(expect.objectContaining({ kind: "assistant", text: "Working" })),
    );
    store.setComposerDraft("Queued prompt");
    store.submitDraft();
    closeStream();
    await sending;

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(store.queuedPrompt).toBe("Queued prompt");
    expect(store.queuedPromptNeedsAttention).toBe(true);
    expect(store.isWorking).toBe(false);
    expect(store.routeRefreshRevision).toBe(1);
    expect(store.routeSyncStatus).toBe("waiting");
    expect(store.streamStatus).toBe("idle");
    expect(store.items.filter((item) => item.kind === "turn_interrupted")).toHaveLength(1);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    fetchMock.mockRestore();
  });

  it("shows a durable non-retry notice for an uncertain turn with no saved assistant response", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000111";
    const clientRequestId = "00000000-0000-4000-8000-000000000112";
    const userMessage = {
      id: "persisted-user-uncertain",
      role: "user",
      parts: [{ type: "text", text: "Check my deals" }],
      createdAt: new Date(0),
      turn: {
        clientRequestId,
        status: "uncertain",
        assistantMessageId: null,
        terminalCode: null,
      },
    };
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        id: conversationId,
        activeTurn: false,
        messages: [userMessage],
        nextCursor: null,
      },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", {
        headers: {
          "content-type": "text/event-stream",
          "x-conversation-id": conversationId,
        },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Check my deals", { messageId: clientRequestId });

    expect(store.items.filter((item) => item.kind === "turn_interrupted")).toEqual([
      expect.objectContaining({ messageId: clientRequestId }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "assistant" }));
    expect(store.hasInSessionTerminalResult).toBe(false);
    expect(store.isWorking).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();

    const reloaded = new AgentChatStore(root() as never);
    await reloaded.selectConversation(conversationId);
    expect(reloaded.items.filter((item) => item.kind === "turn_interrupted")).toEqual([
      expect.objectContaining({ messageId: userMessage.id }),
    ]);
    expect(reloaded.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(fetchMock).toHaveBeenCalledOnce();

    reloaded.newConversation();
    expect(reloaded.items).toEqual([]);
    expect(reloaded.conversationId).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock.mockRestore();
  });

  it.each(["completed", "partial", "cancelled"])(
    "restores a saved %s result when its terminal stream event was lost",
    async (terminalCode) => {
      const conversationId = "00000000-0000-4000-8000-000000000113";
      const clientRequestId = "00000000-0000-4000-8000-000000000114";
      actionsMock.getAgentConversationAction.mockResolvedValue({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: false,
          messages: [
            {
              id: "persisted-user-completed",
              role: "user",
              parts: [{ type: "text", text: "Check my deals" }],
              turn: {
                clientRequestId,
                status: "completed",
                assistantMessageId: "saved-assistant",
                terminalCode,
              },
            },
            {
              id: "saved-assistant",
              role: "assistant",
              parts: [{ type: "text", text: "The saved result." }],
            },
          ],
          nextCursor: null,
        },
      });
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response('data: {"seq":1,"type":"delta","text":"Incomplete streamed result"}\n\n', {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      );
      const store = new AgentChatStore(root() as never);

      await store.sendMessage("Check my deals", { messageId: clientRequestId });

      expect(store.items.filter((item) => item.kind === "assistant")).toEqual([
        expect.objectContaining({
          messageId: "saved-assistant",
          text: "The saved result.",
          streaming: false,
        }),
      ]);
      expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_interrupted" }));
      expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
      expect((store as unknown as { activeTurnFailed: boolean }).activeTurnFailed).toBe(terminalCode !== "completed");
      expect(store.isWorking).toBe(false);
      expect(fetchMock).toHaveBeenCalledOnce();
      fetchMock.mockRestore();
    },
  );

  it.each(["missing-answer", "different-request"])(
    "does not treat %s metadata as a confirmed successful response",
    async (scenario) => {
      const conversationId = "00000000-0000-4000-8000-000000000115";
      const clientRequestId = "00000000-0000-4000-8000-000000000116";
      actionsMock.getAgentConversationAction.mockResolvedValue({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: false,
          messages: [
            {
              id: "persisted-user-unconfirmed",
              role: "user",
              parts: [{ type: "text", text: "Check my deals" }],
              turn: {
                clientRequestId: scenario === "different-request" ? "another-request" : clientRequestId,
                status: "completed",
                assistantMessageId: "saved-assistant",
                terminalCode: "completed",
              },
            },
            ...(scenario === "different-request"
              ? [
                  {
                    id: "saved-assistant",
                    role: "assistant",
                    parts: [{ type: "text", text: "Another request's answer" }],
                  },
                ]
              : []),
          ],
          nextCursor: null,
        },
      });
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response("", {
          headers: {
            "content-type": "text/event-stream",
            "x-conversation-id": conversationId,
          },
        }),
      );
      const store = new AgentChatStore(root() as never);

      await store.sendMessage("Check my deals", { messageId: clientRequestId });

      expect(store.items.filter((item) => item.kind === "turn_interrupted")).toHaveLength(1);
      expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "assistant" }));
      expect(store.hasInSessionTerminalResult).toBe(false);
      expect(fetchMock).toHaveBeenCalledOnce();
      fetchMock.mockRestore();
    },
  );

  it("does not apply a late recovery snapshot after navigation to a new conversation", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000117";
    let resolveSnapshot!: (snapshot: {
      ok: true;
      data: { activeTurn: boolean; messages: never[]; nextCursor: null };
    }) => void;
    actionsMock.getAgentConversationAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSnapshot = resolve;
        }),
    );
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", {
        headers: {
          "content-type": "text/event-stream",
          "x-conversation-id": conversationId,
        },
      }),
    );
    const store = new AgentChatStore(root() as never);
    const sending = store.sendMessage("Check my deals");
    await vi.waitFor(() => expect(actionsMock.getAgentConversationAction).toHaveBeenCalled());

    (store as unknown as { beginNewConversation: () => void }).beginNewConversation();
    resolveSnapshot({ ok: true, data: { activeTurn: false, messages: [], nextCursor: null } });
    await sending;

    expect(store.conversationId).toBeNull();
    expect(store.items).toEqual([]);
    expect(store.routeRefreshRevision).toBe(0);
    expect(store.isWorking).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock.mockRestore();
  });

  it("keeps the exact request identity and does not re-submit an uncertain busy-turn recovery", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000120";
    const clientRequestId = "00000000-0000-4000-8000-000000000121";
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        id: conversationId,
        activeTurn: false,
        nextCursor: null,
        messages: [
          {
            id: "another-user",
            role: "user",
            parts: [{ type: "text", text: "Another question" }],
            turn: {
              clientRequestId: "another-request",
              status: "completed",
              assistantMessageId: "another-assistant",
              terminalCode: "completed",
            },
          },
          { id: "another-assistant", role: "assistant", parts: [{ type: "text", text: "Another answer" }] },
        ],
      },
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ disposition: "running", conversationId, clientRequestId }), {
          status: 409,
          headers: { "content-type": "application/json", "x-conversation-id": conversationId },
        }),
      )
      .mockResolvedValueOnce(new Response("", { headers: { "content-type": "text/event-stream" } }));
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Check my deals", { messageId: clientRequestId });
    await vi.waitFor(() => expect(store.items).toContainEqual(expect.objectContaining({ kind: "turn_interrupted" })));
    await Promise.resolve();

    expect(store.items.filter((item) => item.kind === "turn_interrupted")).toEqual([
      expect.objectContaining({ messageId: clientRequestId }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "assistant" }));
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(store.hasInSessionTerminalResult).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === "POST")).toHaveLength(1);
    fetchMock.mockRestore();
  });

  it("does not replay a completed history result when a reattached stream has no known request identity", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000122";
    actionsMock.getAgentConversationAction.mockResolvedValue({
      ok: true,
      data: {
        id: conversationId,
        activeTurn: false,
        nextCursor: null,
        messages: [
          {
            id: "unknown-user",
            role: "user",
            parts: [{ type: "text", text: "Unknown question" }],
            turn: {
              clientRequestId: "unknown-request",
              status: "completed",
              assistantMessageId: "unknown-assistant",
              terminalCode: "completed",
            },
          },
          { id: "unknown-assistant", role: "assistant", parts: [{ type: "text", text: "Unconfirmed answer" }] },
        ],
      },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    const store = new AgentChatStore(root() as never);
    store.conversationId = conversationId;
    store.items = [{ kind: "user", id: "local-user", messageId: "local-request", text: "Check my deals" }];

    await (store as unknown as { reattachStream: (id: string, version: number) => Promise<void> }).reattachStream(
      conversationId,
      0,
    );

    expect(store.items.filter((item) => item.kind === "turn_interrupted")).toEqual([
      expect.objectContaining({ messageId: "local-request" }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "assistant" }));
    expect(store.hasInSessionTerminalResult).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock.mockRestore();
  });

  it("shows an interrupted notice when admission reports an already uncertain request", async () => {
    const clientRequestId = "00000000-0000-4000-8000-000000000123";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ disposition: "uncertain" }), {
        status: 409,
        headers: { "content-type": "application/json" },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await store.sendMessage("Check my deals", { messageId: clientRequestId });

    expect(store.items.filter((item) => item.kind === "turn_interrupted")).toEqual([
      expect.objectContaining({ messageId: clientRequestId }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock.mockRestore();
  });

  it("shows the interruption notice after reattaching a persisted active turn", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000118";
    const userMessage = {
      id: "persisted-user-reattached",
      role: "user",
      parts: [{ type: "text", text: "Check my deals" }],
      turn: {
        clientRequestId: "reattached-request",
        status: "running",
        assistantMessageId: null,
        terminalCode: null,
      },
    };
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: true,
          messages: [userMessage],
          nextCursor: null,
        },
      })
      .mockResolvedValue({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: false,
          messages: [
            {
              ...userMessage,
              turn: { ...userMessage.turn, status: "uncertain" },
            },
          ],
          nextCursor: null,
        },
      });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    const store = new AgentChatStore(root() as never);

    await store.selectConversation(conversationId);
    await vi.waitFor(() => expect(store.isWorking).toBe(false));

    expect(store.items.filter((item) => item.kind === "turn_interrupted")).toEqual([
      expect.objectContaining({ messageId: userMessage.id }),
    ]);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toContain(`/api/agent/conversations/${conversationId}/stream`);
    fetchMock.mockRestore();
  });

  it("hydrates uncertain notices in older history without duplicating them or retrying the turn", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000119";
    actionsMock.getAgentConversationAction
      .mockResolvedValueOnce({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: false,
          nextCursor: "50",
          messages: [
            {
              id: "newer-user",
              role: "user",
              parts: [{ type: "text", text: "A later question" }],
            },
          ],
        },
      })
      .mockResolvedValue({
        ok: true,
        data: {
          id: conversationId,
          activeTurn: false,
          nextCursor: "40",
          messages: [
            {
              id: "older-user",
              role: "user",
              parts: [{ type: "text", text: "An older question" }],
              turn: {
                clientRequestId: "older-request",
                status: "uncertain",
                assistantMessageId: null,
                terminalCode: null,
              },
            },
          ],
        },
      });
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const store = new AgentChatStore(root() as never);

    await store.selectConversation(conversationId);
    await store.loadOlderMessages();
    await store.loadOlderMessages();

    expect(store.items.map((item) => item.kind)).toEqual(["user", "turn_interrupted", "user"]);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("marks in-flight activity as cancelled after the stop request is accepted", async () => {
    const store = new AgentChatStore(root() as never);
    store.items = [
      {
        kind: "activity",
        id: expect.any(String),
        providerCallId: "tool-1",
        activity: {
          kind: "records.read",
          resource: "wiki",
          affectedResources: [],
          risk: "read",
        },
        status: "running",
      },
    ];
    store.conversationId = "00000000-0000-4000-8000-000000000091";
    store.isWorking = true;
    (store as unknown as { activeTurnAdmissionConfirmed: boolean }).activeTurnAdmissionConfirmed = true;

    store.interrupt();

    await vi.waitFor(() =>
      expect(store.items[0]).toMatchObject({
        kind: "activity",
        status: "cancelled",
      }),
    );

    expect(store.isWorking).toBe(true);
    expect(store.streamStatus).toBe("stopping");
  });

  it("accepts an authoritative done result after Stop optimistically cancelled an in-flight write", async () => {
    const store = new AgentChatStore(root() as never);
    store.items = [
      {
        kind: "activity",
        id: "activity-stop-race",
        providerCallId: "write-stop-race",
        turnKey: "stream-0",
        activity: {
          kind: "records.update",
          resource: "wiki",
          affectedResources: [],
          risk: "write",
        },
        status: "running",
      },
    ];
    store.conversationId = "00000000-0000-4000-8000-000000000095";
    store.isWorking = true;
    (store as unknown as { activeTurnAdmissionConfirmed: boolean }).activeTurnAdmissionConfirmed = true;

    store.interrupt();
    await vi.waitFor(() => expect(store.items[0]).toMatchObject({ status: "cancelled" }));

    const handleEvent = (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent;
    handleEvent({ seq: 1, type: "activity_result", id: "write-stop-race", isError: false, status: "done" });
    handleEvent({ seq: 1, type: "activity_result", id: "write-stop-race", isError: false, status: "done" });
    handleEvent({ seq: 2, type: "turn_done", isError: true, terminalCode: "cancelled", affectedResources: [] });

    expect(store.items[0]).toMatchObject({ status: "done" });
    expect(store.routeRefreshRevision).toBe(1);
  });

  it("does not rewrite an already-submitted approval when Stop is accepted", async () => {
    const store = new AgentChatStore(root() as never);
    store.items = [
      {
        kind: "approval",
        id: "approval-stop-race",
        requestId: "request-stop-race",
        activity: {
          kind: "records.delete",
          resource: "wiki",
          affectedResources: ["wiki"],
          risk: "sensitive",
        },
        pendingDecision: null,
        submittedDecision: "approve",
        retryDecision: null,
        resolution: null,
      },
    ];
    store.conversationId = "00000000-0000-4000-8000-000000000094";
    store.isWorking = true;
    (store as unknown as { activeTurnAdmissionConfirmed: boolean }).activeTurnAdmissionConfirmed = true;

    store.interrupt();
    await vi.waitFor(() =>
      expect(store.items).toContainEqual(
        expect.objectContaining({ kind: "assistant", text: "This response was stopped." }),
      ),
    );

    expect(store.items[0]).toMatchObject({
      kind: "approval",
      submittedDecision: "approve",
      resolution: null,
    });

    (
      store as unknown as {
        handleEvent: (event: Record<string, unknown>) => void;
      }
    ).handleEvent({ seq: 1, type: "approval_resolved", requestId: "request-stop-race", decision: "approve" });
    expect(store.items[0]).toMatchObject({
      kind: "approval",
      submittedDecision: null,
      resolution: "approve",
    });
  });

  it("returns to a retryable live state when cancellation delivery keeps failing", async () => {
    vi.useFakeTimers();
    actionsMock.cancelAgentTurnAction.mockRejectedValue(new Error("cancel unavailable"));
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000091";
    store.isWorking = true;
    (store as unknown as { activeTurnAdmissionConfirmed: boolean }).activeTurnAdmissionConfirmed = true;

    store.interrupt();
    await vi.advanceTimersByTimeAsync(6000);

    expect(actionsMock.cancelAgentTurnAction).toHaveBeenCalledTimes(4);
    expect(store.streamStatus).toBe("reconnecting");
    expect(store.canInterrupt).toBe(true);
    expect(store.items).not.toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        text: "This response was stopped.",
      }),
    );
    expect(toastMock.error).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("bounds cancellation attempts that never respond and returns to a live state", async () => {
    vi.useFakeTimers();
    actionsMock.cancelAgentTurnAction.mockImplementation(() => new Promise(() => undefined));
    const conversationId = "00000000-0000-4000-8000-0000000000bd";
    const store = new AgentChatStore(root() as never);
    store.conversationId = conversationId;
    store.isWorking = true;
    (store as unknown as { activeTurnAdmissionConfirmed: boolean }).activeTurnAdmissionConfirmed = true;

    store.interrupt();
    expect(store.streamStatus).toBe("stopping");

    await vi.advanceTimersByTimeAsync(26000);

    expect(actionsMock.cancelAgentTurnAction).toHaveBeenCalledTimes(4);
    expect(actionsMock.cancelAgentTurnAction).toHaveBeenNthCalledWith(1, { conversationId });
    expect(actionsMock.cancelAgentTurnAction).toHaveBeenNthCalledWith(4, { conversationId });
    expect(store.streamStatus).toBe("reconnecting");
    expect(store.canInterrupt).toBe(true);
    expect(store.items).not.toContainEqual(
      expect.objectContaining({ kind: "assistant", text: "This response was stopped." }),
    );
    expect(toastMock.error).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops retrying Stop at a workspace-changed refusal and shows no failure", async () => {
    vi.useFakeTimers();
    actionsMock.cancelAgentTurnAction.mockResolvedValue(WORKSPACE_CHANGED);
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000091";
    store.isWorking = true;
    (store as unknown as { activeTurnAdmissionConfirmed: boolean }).activeTurnAdmissionConfirmed = true;

    store.interrupt();
    await vi.advanceTimersByTimeAsync(26000);

    expect(actionsMock.cancelAgentTurnAction).toHaveBeenCalledOnce();
    expect(notifyWorkspaceChangedMock).toHaveBeenCalledOnce();
    expect(store.streamStatus).toBe("stopping");
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not label a completed turn as cancelled when Stop finds no running turn", async () => {
    actionsMock.cancelAgentTurnAction.mockResolvedValueOnce({
      ok: true,
      data: { cancelling: false },
    });
    const store = new AgentChatStore(root() as never);
    store.conversationId = "00000000-0000-4000-8000-000000000091";
    store.isWorking = true;
    store.items = [
      {
        kind: "activity",
        id: "activity-1",
        providerCallId: "tool-1",
        activity: {
          kind: "records.read",
          resource: "wiki",
          affectedResources: [],
          risk: "read",
        },
        status: "running",
      },
    ];
    (store as unknown as { activeTurnAdmissionConfirmed: boolean }).activeTurnAdmissionConfirmed = true;

    store.interrupt();
    await vi.waitFor(() => expect(store.streamStatus).toBe("reconnecting"));

    expect(store.items[0]).toMatchObject({ status: "running" });
    expect(store.items).not.toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        text: "This response was stopped.",
      }),
    );
    expect(store.canInterrupt).toBe(true);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("does not offer Stop before a new turn has been durably admitted", async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Start safely");
    await vi.waitFor(() => expect(store.isWorking).toBe(true));
    expect(store.canInterrupt).toBe(false);
    store.interrupt();
    expect(actionsMock.cancelAgentTurnAction).not.toHaveBeenCalled();

    resolveFetch(
      new Response('data: {"seq":1,"type":"turn_done"}\n\n', {
        headers: {
          "content-type": "text/event-stream",
          "x-conversation-id": "00000000-0000-4000-8000-000000000093",
        },
      }),
    );
    await sending;
    expect(store.isWorking).toBe(false);
    fetchMock.mockRestore();
  });

  it("returns the composer to idle after aborting an active response", async () => {
    vi.stubGlobal("window", { location: { pathname: "/en/dashboard" } });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              init?.signal?.addEventListener(
                "abort",
                () => controller.error(new DOMException("Aborted", "AbortError")),
                {
                  once: true,
                },
              );
            },
          }),
          {
            headers: {
              "content-type": "text/event-stream",
              "x-conversation-id": "00000000-0000-4000-8000-000000000092",
            },
          },
        ),
      ),
    );
    const store = new AgentChatStore(root() as never);

    const sending = store.sendMessage("Stop this response");
    await vi.waitFor(() => expect(store.canInterrupt).toBe(true));
    store.interrupt();
    expect(store.isWorking).toBe(true);
    expect(store.streamStatus).toBe("stopping");
    await sending;

    expect(store.isWorking).toBe(false);
    expect(store.items).not.toContainEqual(expect.objectContaining({ kind: "turn_error" }));
    expect(store.items).toContainEqual(
      expect.objectContaining({
        kind: "assistant",
        text: "This response was stopped.",
        streaming: false,
      }),
    );
    fetchMock.mockRestore();
    vi.unstubAllGlobals();
  });

  it("converts legacy persisted tool activity without exposing its detail after reload", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000001";
    actionsMock.getAgentConfigAction.mockResolvedValueOnce({
      ok: true,
      data: { ...CONFIG, conversationId },
    });
    actionsMock.getAgentConversationAction.mockResolvedValueOnce({
      ok: true,
      data: {
        id: conversationId,
        title: "Contacts",
        messages: [
          {
            id: "message-1",
            role: "assistant",
            createdAt: "2026-08-05T12:00:00.000Z",
            parts: [
              {
                type: "tool_use",
                id: "tool-1",
                name: "query_crm_records",
                input: { typeId: "contact-type" },
                status: "done",
                resultPreview: "Found 12 contacts.",
              },
              { type: "text", text: "You have 12 contacts." },
            ],
          },
        ],
      },
    });
    const store = new AgentChatStore(root() as never);

    await expect(store.loadConfig()).resolves.toBe("ready");

    expect(store.items).toMatchObject([
      {
        kind: "activity",
        id: expect.any(String),
        providerCallId: "tool-1",
        status: "done",
        activity: expect.objectContaining({ kind: "records.read" }),
      },
      { kind: "assistant", text: "You have 12 contacts.", streaming: false },
    ]);
  });
});

class FakeHTMLElement {
  isConnected = true;
  marker = true;
  scrollIntoView = vi.fn();
  constructor(private readonly rects = 1) {}
  getClientRects = () => Array.from({ length: this.rects });
}

describe("AgentUiControlStore", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function uiRoot(readable: (resource: string) => boolean = () => true) {
    return { ...root(), appMode: "cloud", userStore: { canAccess: readable } };
  }

  it("self-navigates the connected-account walkthrough and reaches its connect control", async () => {
    const elements = new Map([
      ["nav-settings-connections", new FakeHTMLElement()],
      ["settings-channels-connect", new FakeHTMLElement()],
    ]);
    vi.stubGlobal("HTMLElement", FakeHTMLElement);
    vi.stubGlobal("document", {
      activeElement: null,
      getElementById: vi.fn((id: string) => elements.get(id) ?? null),
      querySelector: () => null,
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const navigate = vi.fn().mockResolvedValue("navigated");
    const store = new AgentUiControlStore(uiRoot() as never);
    store.registerNavigate(navigate);

    try {
      await expect(
        store.startGuidedTour([
          {
            targetId: "nav-settings-connections",
            note: "Open connected accounts.",
          },
          {
            targetId: "settings-channels-connect",
            note: "Choose WhatsApp here.",
          },
        ]),
      ).resolves.toMatchObject({ ok: true });
      expect(navigate).toHaveBeenCalledWith("/settings/connections");
      expect(store.active?.targetId).toBe("nav-settings-connections");

      store.nextStep();
      await vi.waitFor(() => expect(store.active?.targetId).toBe("settings-channels-connect"));
      expect(navigate).toHaveBeenLastCalledWith("/settings/connections");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("searches backward past unavailable tour targets", async () => {
    vi.useFakeTimers();

    const elements = new Map([
      ["nav-automations", new FakeHTMLElement()],
      ["automations-filter", new FakeHTMLElement()],
    ]);
    vi.stubGlobal("HTMLElement", FakeHTMLElement);
    vi.stubGlobal("document", {
      activeElement: null,
      getElementById: vi.fn((id: string) => elements.get(id) ?? null),
      querySelector: () => null,
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const store = new AgentUiControlStore(uiRoot() as never);
    store.registerNavigate(vi.fn().mockResolvedValue("navigated"));

    try {
      await expect(
        store.startGuidedTour([
          {
            targetId: "nav-automations",
            note: "Routines run your saved instructions.",
          },
          { targetId: "automations-add", note: "Add a routine from here." },
          {
            targetId: "automations-filter",
            note: "Search narrows the current list.",
          },
        ]),
      ).resolves.toMatchObject({ ok: true });
      expect(store.active?.stepIndex).toBe(0);
      store.nextStep();
      await vi.advanceTimersByTimeAsync(2500);
      expect(store.active?.stepIndex).toBe(2);

      store.previousStep();
      await vi.advanceTimersByTimeAsync(2500);
      expect(store.active?.stepIndex).toBe(0);
      expect(store.active?.targetId).toBe("nav-automations");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reports a guided-tour failure when none of its allowed targets exist", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("HTMLElement", FakeHTMLElement);
    vi.stubGlobal("document", {
      activeElement: null,
      getElementById: vi.fn().mockReturnValue(null),
      querySelector: () => null,
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const store = new AgentUiControlStore(uiRoot() as never);
    store.registerNavigate(vi.fn().mockResolvedValue("navigated"));

    try {
      const started = store.startGuidedTour([
        {
          targetId: "nav-dashboard",
          note: "The dashboard summarises your business.",
        },
        {
          targetId: "dashboard-add-widget",
          note: "Add a widget for a new view.",
        },
      ]);
      await vi.advanceTimersByTimeAsync(5000);
      await expect(started).resolves.toEqual({
        ok: false,
        result: "None of the tour targets are reachable right now.",
      });
      expect(store.active).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not resurrect a tour ended during an awaited navigation", async () => {
    let resolveNavigation!: (value: "navigated") => void;
    vi.stubGlobal("HTMLElement", FakeHTMLElement);
    vi.stubGlobal("document", {
      activeElement: null,
      getElementById: vi.fn().mockReturnValue(null),
      querySelector: () => null,
    });
    const store = new AgentUiControlStore(uiRoot() as never);
    store.registerNavigate(
      () =>
        new Promise((resolve) => {
          resolveNavigation = resolve;
        }),
    );

    const started = store.startGuidedTour([
      {
        targetId: "nav-dashboard",
        note: "The dashboard summarises your business.",
      },
      {
        targetId: "dashboard-add-widget",
        note: "Add a widget for a new view.",
      },
    ]);
    store.end();
    resolveNavigation("navigated");
    await expect(started).resolves.toMatchObject({ ok: false });

    expect(store.active).toBeNull();
    vi.unstubAllGlobals();
  });

  it("waits for a cross-page stop to render instead of skipping it and ending the tour", async () => {
    vi.useFakeTimers();

    const rendered = new Set(["settings-billing-refresh"]);
    const elements = new Map(
      ["settings-billing-refresh", "settings-members-add", "settings-roles-add"].map((id) => [
        id,
        new FakeHTMLElement(),
      ]),
    );
    vi.stubGlobal("HTMLElement", FakeHTMLElement);
    vi.stubGlobal("document", {
      activeElement: null,
      getElementById: vi.fn((id: string) => (rendered.has(id) ? (elements.get(id) ?? null) : null)),
      querySelector: () => null,
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const navigate = vi.fn((path: string) => {
      setTimeout(() => {
        if (path === "/settings/members") rendered.add("settings-members-add");
        if (path === "/settings/roles") rendered.add("settings-roles-add");
      }, 700);
      return Promise.resolve("navigated" as const);
    });
    const store = new AgentUiControlStore(uiRoot() as never);
    store.registerNavigate(navigate);

    await expect(
      store.startGuidedTour([
        { targetId: "settings-billing-refresh", note: "Refresh the status." },
        { targetId: "settings-members-add", note: "Invite a member." },
        { targetId: "settings-roles-add", note: "Add a role." },
      ]),
    ).resolves.toMatchObject({ ok: true });

    store.nextStep();
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.active?.targetId).toBe("settings-members-add");
    expect(navigate).toHaveBeenLastCalledWith("/settings/members");

    store.nextStep();
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.active?.targetId).toBe("settings-roles-add");
    expect(store.active?.stepIndex).toBe(2);
  });

  it("skips a tour stop on a page the role cannot open without navigating there", async () => {
    vi.useFakeTimers();

    const elements = new Map([
      ["nav-dashboard", new FakeHTMLElement()],
      ["settings-members-add", new FakeHTMLElement()],
    ]);
    vi.stubGlobal("HTMLElement", FakeHTMLElement);
    vi.stubGlobal("document", {
      activeElement: null,
      getElementById: vi.fn((id: string) => elements.get(id) ?? null),
      querySelector: () => null,
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const navigate = vi.fn().mockResolvedValue("navigated");
    const store = new AgentUiControlStore(uiRoot((resource) => resource !== "api") as never);
    store.registerNavigate(navigate);

    await expect(
      store.startGuidedTour([
        { targetId: "nav-dashboard", note: "Start here." },
        { targetId: "settings-webhooks-add", note: "Add a webhook." },
        { targetId: "settings-members-add", note: "Invite a member." },
      ]),
    ).resolves.toMatchObject({ ok: true });

    store.nextStep();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.active?.targetId).toBe("settings-members-add");
    expect(navigate).not.toHaveBeenCalledWith("/settings/webhooks");
  });

  it("skips a tour stop that is mounted but has no layout", async () => {
    vi.useFakeTimers();

    const elements = new Map([
      ["nav-settings-connections", new FakeHTMLElement(1)],
      ["connected-account-signature", new FakeHTMLElement(0)],
      ["settings-channels-connect", new FakeHTMLElement(1)],
    ]);
    vi.stubGlobal("HTMLElement", FakeHTMLElement);
    vi.stubGlobal("document", {
      activeElement: null,
      getElementById: vi.fn((id: string) => elements.get(id) ?? null),
      querySelector: () => null,
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const store = new AgentUiControlStore(uiRoot() as never);
    store.registerNavigate(vi.fn().mockResolvedValue("navigated"));

    await expect(
      store.startGuidedTour([
        { targetId: "nav-settings-connections", note: "Open channels." },
        { targetId: "connected-account-signature", note: "Turn on the signature." },
        { targetId: "settings-channels-connect", note: "Connect one." },
      ]),
    ).resolves.toMatchObject({ ok: true });

    store.nextStep();
    await vi.advanceTimersByTimeAsync(2500);
    expect(store.active?.targetId).toBe("settings-channels-connect");
    expect(store.active?.stepIndex).toBe(2);
  });

  it("repeats the exact navigation allowlist check on the client", async () => {
    const store = new AgentUiControlStore(uiRoot() as never);
    const navigate = vi.fn().mockResolvedValue("navigated");
    store.registerNavigate(navigate);

    await expect(store.navigate({ targetId: "javascript:alert(1)" })).resolves.toMatchObject({
      ok: false,
    });
    await expect(store.navigate({ targetId: "https://example.com" })).resolves.toMatchObject({
      ok: false,
    });
    await expect(store.navigate({ targetId: "//example.com" })).resolves.toMatchObject({
      ok: false,
    });
    await expect(store.navigate({ entity: "contact", recordId: "../../admin" })).resolves.toMatchObject({
      ok: false,
    });
    expect(navigate).not.toHaveBeenCalled();

    await expect(store.navigate({ targetId: "nav-automations" })).resolves.toEqual({
      ok: true,
      result: "Navigated to /automations.",
    });
    expect(navigate).toHaveBeenCalledWith("/automations");
  });
});
