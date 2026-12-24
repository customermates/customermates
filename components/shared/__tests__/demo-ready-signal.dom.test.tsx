import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SkeletonShape } from "@/components/page-state/skeleton-shape";
import { Skeleton } from "@/components/ui/skeleton";
import { DEMO_READY_MESSAGE } from "@/core/marketing/demo-ready-message";

import { DEMO_SETTLED_MS, DemoReadySignal } from "../demo-ready-signal";

const surroundingPage = { postMessage: vi.fn() };
let host: HTMLDivElement;
let root: Root;

function render(page: ReactNode) {
  act(() =>
    root.render(
      <>
        {page}

        <DemoReadySignal />
      </>,
    ),
  );
}

async function wait(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  surroundingPage.postMessage.mockReset();
  vi.stubGlobal("parent", surroundingPage);
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("DemoReadySignal", () => {
  it.each([
    ["part", <Skeleton key="part" />],
    ["page", <SkeletonShape key="page" animated />],
  ])(
    "tells the page around the demo once no placeholder of a %s has been left for a moment",
    async (_, placeholder) => {
      render(placeholder);
      await wait(DEMO_SETTLED_MS * 10);
      expect(surroundingPage.postMessage).not.toHaveBeenCalled();

      render("widgets");
      await wait(DEMO_SETTLED_MS - 1);
      expect(surroundingPage.postMessage).not.toHaveBeenCalled();

      await wait(1);
      expect(surroundingPage.postMessage).toHaveBeenCalledExactlyOnceWith(DEMO_READY_MESSAGE, "*");
    },
  );

  it("does not wait for the shapes that stay behind the words of an empty page", async () => {
    render(<SkeletonShape animated={false} />);
    await wait(DEMO_SETTLED_MS);
    expect(surroundingPage.postMessage).toHaveBeenCalledOnce();
  });

  it("waits on when the next part of the page brings placeholders of its own", async () => {
    render("widgets");
    await wait(DEMO_SETTLED_MS - 1);
    render(<Skeleton />);
    await wait(DEMO_SETTLED_MS * 10);
    expect(surroundingPage.postMessage).not.toHaveBeenCalled();

    render("chart");
    await wait(DEMO_SETTLED_MS);
    expect(surroundingPage.postMessage).toHaveBeenCalledOnce();
  });

  it("says it only once", async () => {
    render("widgets");
    await wait(DEMO_SETTLED_MS);
    render(<Skeleton />);
    render("other widgets");
    await wait(DEMO_SETTLED_MS * 10);
    expect(surroundingPage.postMessage).toHaveBeenCalledOnce();
  });

  it("stays silent in a tab of its own", async () => {
    vi.stubGlobal("parent", window);
    const send = vi.spyOn(window, "postMessage");
    render("widgets");
    await wait(DEMO_SETTLED_MS * 10);
    expect(send).not.toHaveBeenCalled();
  });
});
