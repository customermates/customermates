import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ search: "", rootStore: null as unknown }));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(page.search) }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => page.rootStore }));

import { AgentPanelRoom } from "../agent-panel-room";

const COOKIE = "assistant_open_company-1";

let container: HTMLDivElement;
let root: Root | undefined;
let store: { enabled: boolean | null; isExpanded: boolean; remembersOpenState: boolean; takesRoom: boolean };

const room = () => container.querySelector("[data-agent-panel-room]")?.getAttribute("data-agent-panel-room") ?? null;
const remembered = () => new RegExp(`${COOKIE}=(\\w+)`).exec(document.cookie)?.[1];

function visit({
  appMode = "cloud",
  search = "",
  ...state
}: Partial<typeof store> & { appMode?: string; search?: string }) {
  store = observable({ enabled: true, isExpanded: false, remembersOpenState: true, takesRoom: false, ...state });
  page.search = search;
  page.rootStore = { agentChatStore: store, appMode, userStore: { user: { companyId: "company-1", id: "user-1" } } };
}

function change(state: Partial<typeof store>) {
  act(() => {
    runInAction(() => Object.assign(store, state));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container.remove();
  document.cookie = `${COOKIE}=; max-age=0`;
});

describe("the room beside the page in the first HTML", () => {
  it.each([
    ["the panel was left open", true, {}, true],
    ["the panel was left closed", false, {}, false],
    ["nothing is known yet", undefined, {}, false],
    ["a visitor comes to the demo, where the panel opens by itself", undefined, { appMode: "demo" }, true],
    ["a visitor of the demo closed the panel", false, { appMode: "demo" }, false],
    ["the address keeps the panel closed", true, { search: "agentChat=closed" }, false],
    ["the address opens the panel", false, { search: "agentChat=open" }, true],
  ])("when %s", (_, defaultOpen, situation, kept) => {
    visit(situation);

    container.innerHTML = renderToString(<AgentPanelRoom defaultOpen={defaultOpen} />);

    expect(room()).toBe(kept ? "" : null);
  });

  it("is taken over without a difference and then follows the panel", () => {
    visit({ takesRoom: true });
    container.innerHTML = renderToString(<AgentPanelRoom defaultOpen />);
    const mismatch = vi.fn();

    act(() => {
      root = hydrateRoot(container, <AgentPanelRoom defaultOpen />, { onRecoverableError: mismatch });
    });
    expect(mismatch).not.toHaveBeenCalled();
    expect(room()).toBe("");

    change({ isExpanded: true });
    expect(room()).toBe("expanded");
    change({ takesRoom: false });
    expect(room()).toBeNull();
  });
});

describe("what the next page is told", () => {
  it("says whether the panel is open", () => {
    visit({ takesRoom: true });
    act(() => {
      root = createRoot(container);
      root.render(<AgentPanelRoom />);
    });
    expect(remembered()).toBe("true");

    change({ takesRoom: false });
    expect(remembered()).toBe("false");
  });

  it("keeps what it was told while nobody knows whether there is an assistant", () => {
    document.cookie = `${COOKIE}=true`;
    visit({ enabled: null, takesRoom: true });
    act(() => {
      root = createRoot(container);
      root.render(<AgentPanelRoom />);
    });
    change({ takesRoom: false });
    expect(remembered()).toBe("true");

    change({ enabled: false });
    expect(remembered()).toBe("false");
  });

  it("says nothing while the address decides", () => {
    visit({ remembersOpenState: false, search: "agentChat=open", takesRoom: true });
    act(() => {
      root = createRoot(container);
      root.render(<AgentPanelRoom />);
    });

    expect(room()).toBe("");
    expect(remembered()).toBeUndefined();
  });
});
