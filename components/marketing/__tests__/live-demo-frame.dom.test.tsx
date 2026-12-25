import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_READY_MESSAGE } from "@/core/marketing/demo-ready-message";

import { LIVE_DEMO_PATIENCE_MS, LiveDemoFrame } from "../live-demo-frame";

const observers = new Set<IntersectionObserverCallback>();
const onReady = vi.fn();
let host: HTMLDivElement;
let root: Root;

function render(ready = false, shown = ready) {
  act(() =>
    root.render(
      <LiveDemoFrame ready={ready} shown={shown} src="https://demo.example" title="Demo" onReady={onReady} />,
    ),
  );
  const frame = host.querySelector("iframe");
  if (!frame) throw new Error("the demo has no frame");
  return frame;
}

function say(data: unknown, source: MessageEventSource | null) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data, source }));
  });
}

function finishLoading(frame: HTMLIFrameElement) {
  act(() => {
    frame.dispatchEvent(new Event("load"));
  });
}

function scrollIntoView(isIntersecting: boolean) {
  act(() => {
    for (const callback of observers)
      callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
  });
}

function wait(milliseconds: number) {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  onReady.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}

      disconnect() {
        observers.delete(this.callback);
      }

      observe() {
        observers.add(this.callback);
      }
    },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  observers.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("LiveDemoFrame", () => {
  it("reports the demo as ready when the demo itself says so", () => {
    const frame = render();

    say("something else", frame.contentWindow);
    say(DEMO_READY_MESSAGE, window);
    expect(onReady).not.toHaveBeenCalled();

    say(DEMO_READY_MESSAGE, frame.contentWindow);
    expect(onReady).toHaveBeenCalledExactlyOnceWith(frame);
  });

  it("lets the pointer through to the picture until the demo is shown", () => {
    expect([...render().classList]).toEqual(expect.arrayContaining(["opacity-0", "pointer-events-none"]));
    expect([...render(true, false).classList]).toEqual(expect.arrayContaining(["opacity-0", "pointer-events-none"]));

    const shown = render(true);
    expect(shown.classList).toContain("opacity-100");
    expect(shown.classList).not.toContain("pointer-events-none");
  });

  it("takes the keyboard only once the demo is shown", () => {
    expect(render().hasAttribute("inert")).toBe(true);
    expect(render(true, false).hasAttribute("inert")).toBe(true);
    expect(render(true).hasAttribute("inert")).toBe(false);
  });

  it("shows a demo that says nothing once it has been in view for a while after loading", () => {
    const frame = render();

    wait(LIVE_DEMO_PATIENCE_MS * 2);
    expect(observers.size).toBe(0);

    finishLoading(frame);
    wait(LIVE_DEMO_PATIENCE_MS * 2);
    expect(onReady).not.toHaveBeenCalled();

    scrollIntoView(true);
    wait(LIVE_DEMO_PATIENCE_MS - 1);
    scrollIntoView(false);
    wait(LIVE_DEMO_PATIENCE_MS);
    expect(onReady).not.toHaveBeenCalled();

    scrollIntoView(true);
    wait(LIVE_DEMO_PATIENCE_MS);
    expect(onReady).toHaveBeenCalledExactlyOnceWith(frame);
  });

  it("starts to wait again when the demo loads another page", () => {
    const frame = render();
    finishLoading(frame);
    scrollIntoView(true);
    wait(LIVE_DEMO_PATIENCE_MS - 1);

    finishLoading(frame);
    scrollIntoView(true);
    wait(LIVE_DEMO_PATIENCE_MS - 1);
    expect(onReady).not.toHaveBeenCalled();

    wait(1);
    expect(onReady).toHaveBeenCalledOnce();
  });

  it("stops waiting and listening once the demo is ready", () => {
    const frame = render();
    finishLoading(frame);
    scrollIntoView(true);

    render(true);
    wait(LIVE_DEMO_PATIENCE_MS);
    expect(observers.size).toBe(0);

    say(DEMO_READY_MESSAGE, frame.contentWindow);
    expect(onReady).not.toHaveBeenCalled();
  });
});
