import type { Root } from "react-dom/client";
import type * as LeavingPage from "../leaving-page";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HALF_A_MINUTE = 30_000;

const browser = { assign: vi.fn(), replace: vi.fn(), reload: vi.fn() };

let page: typeof LeavingPage;
let stopWatching: () => void;

function show(persisted: boolean) {
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.resetModules();
  vi.stubGlobal("location", browser);
  page = await import("../leaving-page");
  stopWatching = page.watchLeavingPage();
});

afterEach(() => {
  stopWatching();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a page that is being left", () => {
  it("is not left before anybody says so", () => {
    expect(page.isLeavingPage()).toBe(false);
  });

  it.each(["beforeunload", "pagehide"])("is left once the browser says %s", (event) => {
    window.dispatchEvent(new Event(event));

    expect(page.isLeavingPage()).toBe(true);
  });

  it("is left once the app opens another one", () => {
    page.leavePage("/en/dashboard");

    expect(browser.assign).toHaveBeenCalledExactlyOnceWith("/en/dashboard");
    expect(page.isLeavingPage()).toBe(true);
  });

  it("is left once the app puts another one in its place", () => {
    page.leavePage("/de/dashboard", { replace: true });

    expect(browser.replace).toHaveBeenCalledExactlyOnceWith("/de/dashboard");
    expect(browser.assign).not.toHaveBeenCalled();
    expect(page.isLeavingPage()).toBe(true);
  });

  it("is left once the app loads it anew", () => {
    page.reloadPage();

    expect(browser.reload).toHaveBeenCalledOnce();
    expect(page.isLeavingPage()).toBe(true);
  });

  it.each(["pointerdown", "keydown"])("is still here when somebody uses it: %s", (event) => {
    window.dispatchEvent(new Event("beforeunload"));
    document.body.dispatchEvent(new Event(event, { bubbles: true }));

    expect(page.isLeavingPage()).toBe(false);
  });

  it("is still here when nothing came after half a minute", () => {
    window.dispatchEvent(new Event("beforeunload"));
    vi.advanceTimersByTime(HALF_A_MINUTE - 1);
    expect(page.isLeavingPage()).toBe(true);

    vi.advanceTimersByTime(1);
    expect(page.isLeavingPage()).toBe(false);
  });
});

describe("a page that comes back from the browser's memory", () => {
  let root: Root | undefined;

  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
  });

  it("stays as the reader left it", () => {
    window.dispatchEvent(new Event("beforeunload"));
    window.dispatchEvent(new Event("pagehide"));
    show(true);

    expect(browser.reload).not.toHaveBeenCalled();
    expect(page.isLeavingPage()).toBe(false);
  });

  it("is loaded anew when the app had left it", () => {
    page.leavePage("/en/dashboard");
    window.dispatchEvent(new Event("pagehide"));
    show(true);

    expect(browser.reload).toHaveBeenCalledOnce();
  });

  it("is loaded anew when its error was held back", async () => {
    function ErrorPage() {
      page.useNextPage();
      return "Something went wrong";
    }

    window.dispatchEvent(new Event("beforeunload"));
    root = createRoot(document.createElement("div"));
    await act(() => Promise.resolve(root?.render(createElement(ErrorPage))));
    window.dispatchEvent(new Event("pagehide"));
    show(true);

    expect(browser.reload).toHaveBeenCalledOnce();
  });

  it("is not a page that is shown for the first time", () => {
    page.leavePage("/en/dashboard");
    show(false);

    expect(browser.reload).not.toHaveBeenCalled();
  });
});
