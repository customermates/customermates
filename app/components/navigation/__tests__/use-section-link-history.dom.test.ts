import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSectionLinkHistory } from "../use-section-link-history";

const ARTICLE = { __NA: true, page: "article" };
const FEATURE = { __NA: true, page: "feature" };

let root: Root;
let container: HTMLDivElement;

function Probe({ pathname }: { pathname: string }) {
  useSectionLinkHistory(pathname);
  return null;
}

function show(pathname: string) {
  act(() => root.render(createElement(Probe, { pathname })));
}

function firePopState(state: unknown) {
  window.dispatchEvent(new PopStateEvent("popstate", { state }));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("useSectionLinkHistory", () => {
  it("gives the entry of a section link the router state of its page, so that back leads to the page", () => {
    window.history.replaceState(ARTICLE, "", "/en/blog/article");
    show("/blog/article");

    window.history.pushState(null, "", "/en/blog/article#prices");
    firePopState(null);

    expect(window.history.state).toEqual(ARTICLE);
    expect(window.location.hash).toBe("#prices");
  });

  it("uses the page that is shown now, and leaves an entry with a state of its own alone", () => {
    window.history.replaceState(ARTICLE, "", "/en/blog/article");
    show("/blog/article");
    window.history.pushState(FEATURE, "", "/en/features/api");
    show("/features/api");

    firePopState(FEATURE);
    expect(window.history.state).toEqual(FEATURE);

    window.history.pushState(null, "", "/en/features/api#webhooks");
    firePopState(null);
    expect(window.history.state).toEqual(FEATURE);
  });

  it("loads the page anew when the entry of another page has no state", () => {
    const reload = vi.fn();
    window.history.replaceState(ARTICLE, "", "/en/blog/article");
    show("/blog/article");

    vi.stubGlobal("location", { pathname: "/en/features/api", reload });
    firePopState(null);

    expect(reload).toHaveBeenCalledOnce();
    expect(window.history.state).toEqual(ARTICLE);
  });
});
