import type { ComponentType, ReactElement, ReactNode } from "react";
import type { WikiGraph } from "@/features/wiki/wiki-graph.schema";
import type { WikiPageDto } from "@/features/wiki/wiki.schema";
import type { WikiPageStore } from "../wiki-page.store";

import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { WorkspaceVisit } from "@/tests/helpers/workspace-visit";

type Sheet = { open: boolean; state: string; store: WikiPageStore };

const harness = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  toast: vi.fn(),
  topBar: null as unknown,
  update: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => harness.router }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: harness.toast }));
vi.mock("@/app/actions", () => ({ upsertP13nAction: vi.fn() }));
vi.mock("../../actions", () => ({ updateWikiPageAction: harness.update }));
vi.mock("@/app/components/topbar-actions-context", () => ({
  useSetTopBarActions: (actions: unknown) => {
    harness.topBar = actions;
  },
}));
vi.mock("@/app/components/agent-chat/suggested-questions", () => ({ AgentStarterActions: () => null }));
vi.mock("@/components/wiki/wiki-homepage-setup", () => ({
  EMPTY_WIKI_HOMEPAGE_SETUP_STATE: { status: "idle", homepage: null, domain: null, pages: [] },
  useLiveWikiSetupState: (state: unknown) => state,
  useWikiSetupFailureBody: () => "",
}));
vi.mock("@/components/wiki/wiki-setup-progress", () => ({ WikiSetupProgress: () => null }));
vi.mock("../use-wiki-graph-positions", () => ({ useWikiGraphPositions: () => ({ nodes: [], pin: vi.fn() }) }));
vi.mock("../wiki-graph-view", () => ({ WikiGraphView: () => null }));
vi.mock("../wiki-page-actions", () => ({ WikiPageActions: () => null }));
vi.mock("../wiki-page-list", () => ({ WikiPageList: () => null }));
vi.mock("../wiki-page-sheet", () => ({
  WikiPageDocument: () => null,
  WikiPageSheet: ({ open, state, store }: Sheet) =>
    open && state === "page" ? createElement(TestAppForm, { store }, createElement(WikiPageTitle, { store })) : null,
}));
vi.mock("../wiki-proposals", () => ({ WikiProposals: () => null }));
vi.mock("../wiki-proposals-entry", () => ({ WikiProposalsEntry: () => null }));
vi.mock("../wiki-proposals.store", () => ({
  WikiProposalsStore: vi.fn(function wikiProposalsStore() {
    return { bind: vi.fn(), dispose: vi.fn(), setOpen: vi.fn() };
  }),
}));

import { AppForm } from "@/components/forms/form-context";
import { WikiPageTitle } from "../wiki-page-title";
import { WikiPageView } from "../wiki-page-view";
import { WikiRouteScope } from "../wiki-route-scope";

const TestAppForm = AppForm as ComponentType<{ children?: ReactNode; store: WikiPageStore }>;
const DAY = new Date("2026-10-01T08:00:00.000Z");
const LATER = new Date("2026-10-01T09:00:00.000Z");
const page = (id: string, title: string): WikiPageDto => ({
  id,
  title,
  markdown: "Text",
  kind: "knowledge",
  whenToUse: null,
  createdAt: DAY,
  updatedAt: DAY,
});
const REFUNDS = page("10000000-0000-4000-8000-000000000001", "Refunds");
const PRICES = page("10000000-0000-4000-8000-000000000002", "Prices");
const GRAPH: WikiGraph = {
  nodes: [REFUNDS, PRICES].map(({ id, title }) => ({
    id,
    title,
    kind: "knowledge",
    whenToUse: null,
    updatedAt: DAY,
    inbound: 0,
    outbound: 0,
    missing: 0,
    records: 0,
    x: 0.5,
    y: 0.5,
    pinned: false,
  })),
  links: [],
  recordTypes: [],
  truncated: false,
  syncing: false,
};

const navigationGuard = () => visit.rootStore.navigationGuard;
const titleField = () => document.getElementById("title") as HTMLInputElement | null;

let visit: WorkspaceVisit;

function knowledgeBase(shown: WikiPageDto | null, view = "first"): ReactElement {
  return createElement(
    WikiRouteScope,
    null,
    createElement(WikiPageView, { key: view, graph: GRAPH, initialPage: shown, requestedPageId: shown?.id }),
  );
}

function write(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(titleField(), text);
    titleField()?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const REFUSED = { ok: false, failure: { kind: "validation", issues: [{ path: ["title"], message: "Too long" }] } };

async function saveSlowly(answer: unknown = undefined) {
  let finish!: () => void;
  const saved = { ok: true, data: { ...REFUNDS, title: titleField()?.value, updatedAt: LATER } };
  harness.update.mockReturnValueOnce(new Promise((resolve) => (finish = () => resolve(answer ?? saved))));
  await act(async () => {
    titleField()?.form?.requestSubmit();
    await Promise.resolve();
  });
  return () =>
    act(async () => {
      finish();
      await Promise.resolve();
    });
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  visit = new WorkspaceVisit(() => ({
    appMode: "cloud",
    navigationGuard: new NavigationGuardController(),
    localeStore: { getTranslation: (key: string) => key },
    userStore: { user: { id: "me" }, can: () => true, canAccess: () => true },
  }));
});

afterEach(() => visit.end());

describe("a page of the Knowledge Base", () => {
  it("keeps what is being written while its route is read again", async () => {
    await visit.open("/wiki", knowledgeBase(REFUNDS));
    expect(titleField()?.value).toBe("Refunds");
    write("Refunds and returns");

    await visit.open("/wiki", knowledgeBase({ ...REFUNDS, title: "Refunds, edited elsewhere", updatedAt: LATER }));
    expect(titleField()?.value).toBe("Refunds and returns");
    expect(navigationGuard().isGuarding).toBe(true);
  });

  it("keeps it as well when the view is made anew, as after a change of the address", async () => {
    await visit.open("/wiki", knowledgeBase(REFUNDS));
    write("Refunds and returns");

    await visit.open("/wiki", knowledgeBase(REFUNDS, "second"));
    expect(titleField()?.value).toBe("Refunds and returns");
    expect(navigationGuard().isGuarding).toBe(true);
  });

  it("keeps a new page that has no address yet", async () => {
    await visit.open("/wiki", knowledgeBase(null));
    expect(titleField()).toBeNull();
    act(() => (harness.topBar as ReactElement<{ onCreate: () => void }>).props.onCreate());
    write("Returns");

    await visit.open("/wiki", knowledgeBase(null, "second"));
    expect(titleField()?.value).toBe("Returns");
  });

  it("is as it was saved when somebody comes back, and guards nothing in between", async () => {
    await visit.open("/wiki", knowledgeBase(REFUNDS));
    write("Refunds and returns");

    await visit.leave();
    expect(navigationGuard().isGuarding).toBe(false);
    expect(navigationGuard().isRouteRefreshBlocked).toBe(false);

    await visit.open("/wiki", knowledgeBase(REFUNDS));
    expect(titleField()?.value).toBe("Refunds");
    expect(navigationGuard().isGuarding).toBe(false);
  });

  it("gives way to the page somebody comes back to", async () => {
    await visit.open("/wiki", knowledgeBase(REFUNDS));
    await visit.leave();
    await visit.open("/wiki", knowledgeBase(PRICES));
    expect(titleField()?.value).toBe("Prices");

    await visit.leave();
    await visit.open("/wiki", knowledgeBase(null));
    expect(titleField()).toBeNull();
  });

  it("reads its address again once it is saved", async () => {
    await visit.open("/wiki", knowledgeBase(REFUNDS));
    write("Refunds and returns");
    const finish = await saveSlowly();
    expect(harness.router.replace).not.toHaveBeenCalled();

    await finish();
    expect(harness.router.replace).toHaveBeenCalledExactlyOnceWith(`/wiki?page=${REFUNDS.id}`);
    expect(harness.router.refresh).toHaveBeenCalledOnce();
  });

  it("takes nobody back when it is saved after they left", async () => {
    await visit.open("/wiki", knowledgeBase(REFUNDS));
    write("Refunds and returns");
    const finish = await saveSlowly();
    await visit.leave();

    await finish();
    expect(harness.update).toHaveBeenCalledOnce();
    expect(harness.router.replace).not.toHaveBeenCalled();
    expect(harness.router.refresh).not.toHaveBeenCalled();
  });

  it("says that it could not be saved to whoever is still there, and to nobody on the next page", async () => {
    await visit.open("/wiki", knowledgeBase(REFUNDS));
    write("Refunds and returns");
    const finishHere = await saveSlowly(REFUSED);
    await finishHere();
    expect(harness.toast).toHaveBeenCalledOnce();

    const finishAway = await saveSlowly(REFUSED);
    await visit.leave();
    harness.toast.mockClear();
    await finishAway();
    expect(harness.update).toHaveBeenCalledTimes(2);
    expect(harness.toast).not.toHaveBeenCalled();
  });
});
