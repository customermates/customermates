import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { observable, runInAction } from "mobx";
import { afterEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: {} as Record<string, unknown> }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/components/modal/app-modal", () => ({ AppModal: () => null, AppModalTitle: () => null }));

import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { DraftReviewDeck } from "../draft-review-deck";
import { draftDecision } from "../draft-review-shortcuts";

const KEEP = { key: "ArrowLeft" };
const SEND = { key: "Enter", ctrlKey: true };

function mount(html: string) {
  document.body.innerHTML = html;
}

function decide(target: string | null, init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  ((target && document.querySelector(target)) || document.body).dispatchEvent(event);
  return draftDecision(event);
}

const DECK = `
  <div role="dialog" data-state="open" id="deck">
    <div data-draft-review="">
      <button id="send">Send</button>
      <textarea id="editor"></textarea>
    </div>
    <button id="close">Close</button>
  </div>`;

describe("draft review keyboard shortcuts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("keeps with the left arrow, edits with E and sends only with Ctrl or Cmd and Enter", () => {
    mount(DECK);

    expect(decide("#send", KEEP)).toBe("keep");
    expect(decide("#send", { key: "e" })).toBe("edit");
    expect(decide("#send", SEND)).toBe("send");
    for (const key of ["ArrowRight", "ArrowUp", "Enter", "s"]) expect(decide("#send", { key }), key).toBeNull();

    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    expect(decide("#send", { key: "Enter", metaKey: true })).toBe("send");
    expect(decide("#send", SEND)).toBeNull();
  });

  it("acts on a key pressed inside the review or with nothing focused", () => {
    mount(DECK);

    for (const target of ["#send", "#close", null]) {
      expect(decide(target, KEEP)).toBe("keep");
      expect(decide(target, SEND)).toBe("send");
    }
  });

  it("stays out of the way while the user types, holds a key down or uses another modifier", () => {
    mount(DECK);

    for (const press of [KEEP, SEND]) {
      expect(decide("#editor", press)).toBeNull();
      expect(decide("#send", { ...press, repeat: true })).toBeNull();
      expect(decide("#send", { ...press, isComposing: true })).toBeNull();
      expect(decide("#send", { ...press, altKey: true })).toBeNull();
      expect(decide("#send", { ...press, shiftKey: true })).toBeNull();
      expect(decide("#send", { ...press, metaKey: true })).toBeNull();
    }
    expect(decide("#send", { ...KEEP, ctrlKey: true })).toBeNull();
  });

  it("never sends from a key pressed in the assistant panel or elsewhere on the page", () => {
    mount(`${DECK}
      <div role="dialog" data-agent-surface="" data-state="open"><button id="assistant">Ask</button></div>
      <main><button id="page">Page</button></main>`);

    expect(decide("#assistant", SEND)).toBeNull();
    expect(decide("#page", SEND)).toBeNull();
    expect(decide("#send", SEND)).toBe("send");
  });

  it("waits while a confirmation, a menu or another dialog is open on top", () => {
    for (const layer of [
      '<div role="alertdialog" data-state="open"><button id="confirm">Discard</button></div>',
      '<div role="menu" data-state="open"></div>',
      '<div role="dialog" data-state="open"></div>',
    ]) {
      mount(`${DECK}${layer}`);
      expect(decide("#send", SEND)).toBeNull();
    }

    mount(`${DECK}<div role="dialog" data-state="closed"></div>`);
    expect(decide("#send", SEND)).toBe("send");
  });

  it("does nothing when the review is not open", () => {
    mount("<main><button id='page'>Page</button></main>");

    expect(decide("#page", SEND)).toBeNull();
    expect(decide(null, SEND)).toBeNull();
  });
});

describe("a refresh of the page during the draft review", () => {
  it("waits until a changed draft is saved or given up", () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const navigationGuard = new NavigationGuardController();
    const draftReviewStore = observable({ isOpen: true, status: "ready", current: null, editDirty: true });
    const refresh = vi.fn();
    const root = createRoot(document.createElement("div"));
    harness.rootStore = { navigationGuard, draftReviewStore };
    act(() => root.render(createElement(DraftReviewDeck)));

    act(() => navigationGuard.requestRouteRefreshWhenSafe(refresh));
    expect(refresh).not.toHaveBeenCalled();

    act(() => runInAction(() => void (draftReviewStore.editDirty = false)));
    expect(refresh).toHaveBeenCalledOnce();
    act(() => root.unmount());
  });
});
