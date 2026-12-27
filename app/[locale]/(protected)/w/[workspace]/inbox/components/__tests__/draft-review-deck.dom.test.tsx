import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { RootStore } from "@/core/stores/root.store";
import type { ReviewDraft } from "@/ee/messaging/outbound/list-review-drafts.interactor";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: {} as Record<string, unknown> }));
const actions = vi.hoisted(() => ({
  countReviewDraftsAction: vi.fn(),
  discardDraftAction: vi.fn(),
  listReviewDraftsAction: vi.fn(),
  saveDraftAction: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatRelativeTime: () => "" }),
}));
vi.mock("@/components/modal/app-modal", () => ({
  AppModal: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? (
      <div data-state="open" role="dialog">
        {children}
      </div>
    ) : null,
  AppModalTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}));
vi.mock("../../actions", () => actions);

import { TooltipProvider } from "@/components/ui/tooltip";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { DraftReviewDeck } from "../draft-review-deck";
import { DraftReviewStore } from "../draft-review.store";

const REVISION = "2026-11-17T10:00:00.000Z";

function person(identifier: string, isSelf = false) {
  return { attendeeId: identifier, identifier, displayName: identifier, records: [], isSelf };
}

function draft(id: string) {
  return {
    draft: {
      id,
      provider: "linkedin",
      isDraft: true,
      draftRevision: REVISION,
      bodyText: `Body of ${id}`,
      subject: null,
      recipients: { to: [], cc: [], bcc: [] },
      attachmentsMeta: [],
    },
    thread: {
      id: `thread-${id}`,
      type: "single",
      provider: "linkedin",
      unipileThreadId: `chat_${id}`,
      participants: [person("Me", true), person(`Person ${id}`)],
    },
    history: [],
    accountLabel: null,
  } as unknown as ReviewDraft;
}

let host: HTMLDivElement;
let root: Root;
let store: DraftReviewStore;

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)));
const discardButton = () => host.querySelector<HTMLElement>('[aria-label="Inbox.draftReview.discard"]');
const question = () => document.querySelector('[data-slot="confirm-dialog"]');
const press = async (element: HTMLElement | null | undefined) => {
  act(() => {
    element?.focus();
    element?.click();
  });
  await settle();
  await settle();
};
const key = (init: KeyboardEventInit) =>
  act(
    () =>
      void document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
      ),
  );

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  Element.prototype.scrollTo = vi.fn() as never;
  harness.rootStore = {
    localeStore: { getTranslation: (translation: string) => translation },
    messagingThreadDetailStore: { thread: null, refresh: vi.fn() },
    messagingThreadsStore: { refreshInBackground: vi.fn() },
    navigationGuard: new NavigationGuardController(),
    userStore: { user: null },
  };
  store = new DraftReviewStore(harness.rootStore as unknown as RootStore);
  harness.rootStore.draftReviewStore = store;
  actions.listReviewDraftsAction.mockResolvedValue({
    ok: true,
    data: { items: [draft("first"), draft("second")], total: 2 },
  });
  actions.discardDraftAction.mockResolvedValue({ ok: true, data: {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <TooltipProvider>
        <DraftReviewDeck />
      </TooltipProvider>,
    ),
  );
  act(() => store.open());
  await settle();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the cursor in the text of a draft while it is saved", async () => {
  actions.saveDraftAction.mockReturnValue(new Promise(() => {}));
  act(() => store.startEdit());
  act(() => store.setEditBody("A better text"));
  await act(async () => {
    void store.saveEdit();
    await Promise.resolve();
  });

  const field = document.querySelector<HTMLTextAreaElement>('[aria-label="Inbox.draftReview.editLabel"]');
  expect(store.busy).toBe(true);
  expect([field?.disabled, field?.readOnly]).toEqual([false, true]);
});

describe("discarding a draft in the review", () => {
  it("asks first and gives the keyboard back when the draft stays", async () => {
    await press(discardButton());

    expect(actions.discardDraftAction).not.toHaveBeenCalled();
    expect(question()?.textContent).toContain("Inbox.draftReview.discardConfirmDescription:Person first");
    key({ key: "ArrowLeft" });
    expect(store.current?.draft.id).toBe("first");

    await press(document.getElementById("discard-draft-cancel"));
    expect(question()).toBeNull();
    expect(store.queue).toHaveLength(2);
    expect(document.activeElement).toBe(discardButton());
  });

  it("goes on with the keyboard at the next draft, and at the end inside the review", async () => {
    await press(discardButton());
    await press(document.getElementById("discard-draft"));

    expect(actions.discardDraftAction).toHaveBeenCalledWith({ messageId: "first", draftRevision: REVISION });
    expect(question()).toBeNull();
    expect(store.current?.draft.id).toBe("second");
    expect(document.activeElement).toBe(discardButton());

    await press(discardButton());
    await press(document.getElementById("discard-draft"));
    expect(store.queue).toHaveLength(0);
    expect(document.activeElement?.textContent).toBe("Common.actions.close");
  });

  it("discards the draft it asked about, also when another one has come to the front", async () => {
    await press(discardButton());
    act(() => store.bringToFront("second"));
    await press(document.getElementById("discard-draft"));

    expect(actions.discardDraftAction).toHaveBeenCalledOnce();
    expect(actions.discardDraftAction).toHaveBeenCalledWith({ messageId: "first", draftRevision: REVISION });
    expect(store.queue.map((entry) => entry.draft.id)).toEqual(["second"]);
  });

  it("closes the question when the draft could not be discarded, because another one may stand in front", async () => {
    actions.discardDraftAction.mockResolvedValue({ ok: false, error: { errors: ["Synthetic refusal"] } });
    actions.listReviewDraftsAction.mockResolvedValue({ ok: true, data: { items: [draft("second")], total: 1 } });
    await press(discardButton());
    await press(document.getElementById("discard-draft"));

    expect(question()).toBeNull();
    expect(actions.discardDraftAction).toHaveBeenCalledOnce();
    expect(store.current?.draft.id).toBe("second");
  });
});
