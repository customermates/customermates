import type { ErrorComponent } from "next/dist/client/components/error-boundary";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act, lazy, startTransition, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "next/dist/client/components/error-boundary";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ captureError: vi.fn(), notifyWorkspaceChanged: vi.fn() }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/styles/site", () => ({}));
vi.mock("@/app/fonts", () => ({ latin: { className: "", variable: "" } }));
vi.mock("@/core/errors/client-reporter", () => ({ captureError: harness.captureError }));
vi.mock("@/core/errors/report-application-error", () => ({ notifyWorkspaceChanged: harness.notifyWorkspaceChanged }));

import GlobalError from "@/app/global-error";
import { leavePage, watchLeavingPage } from "@/core/browser/leaving-page";
import { markWorkspaceChanged } from "@/core/errors/workspace-changed";

import ErrorPage from "../error";

const HALF_A_MINUTE = 30_000;

const cutOff = {
  "an answer": () => new TypeError("Error in input stream"),
  "a script": () => Object.assign(new Error("Loading chunk 6370 failed."), { name: "ChunkLoadError" }),
};

let container: HTMLDivElement;
let root: Root;
let stopWatching: () => void;

function OldPage({ failure }: { failure?: Error }) {
  if (failure) throw failure;
  return <p>Signing in …</p>;
}

function show(page: ReactNode, errorPage: typeof ErrorPage = ErrorPage) {
  root.render(<ErrorBoundary errorComponent={errorPage as ErrorComponent}>{page}</ErrorBoundary>);
}

function settle(change: () => void) {
  return act(() => {
    change();
    return Promise.resolve();
  });
}

function refreshInto(failure: Error, errorPage?: typeof ErrorPage) {
  return settle(() => startTransition(() => show(<OldPage failure={failure} />, errorPage)));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  stopWatching = watchLeavingPage();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => show(<OldPage />));
});

afterEach(async () => {
  await act(async () => vi.advanceTimersByTimeAsync(HALF_A_MINUTE));
  act(() => root.unmount());
  container.remove();
  stopWatching();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the error page while a page is being left", () => {
  it.each(Object.entries(cutOff))("stays away when %s is cut off, and the old page stays", async (_what, failure) => {
    window.dispatchEvent(new Event("beforeunload"));
    await refreshInto(failure());

    expect(container.textContent).toBe("Signing in …");
    expect(harness.captureError).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("stays away when a part that loads after the page is cut off", async () => {
    let cutPartOff: (failure: Error) => void = () => undefined;
    const LatePart = lazy(
      () =>
        new Promise<never>((_resolve, reject) => {
          cutPartOff = reject;
        }),
    );
    act(() =>
      show(
        <>
          <OldPage />

          <Suspense>
            <LatePart />
          </Suspense>
        </>,
      ),
    );
    window.dispatchEvent(new Event("beforeunload"));
    await settle(() => cutPartOff(cutOff["a script"]()));

    expect(container.textContent).toBe("Signing in …");
    expect(harness.captureError).not.toHaveBeenCalled();
  });

  it("stays away for the whole document too", async () => {
    act(() => show(<OldPage />, GlobalError));
    window.dispatchEvent(new Event("beforeunload"));
    await refreshInto(cutOff["an answer"](), GlobalError);

    expect(container.textContent).toBe("Signing in …");
  });

  it("stays away where the browser says nothing, as on an iPhone, when the app itself leaves", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    leavePage("/en/dashboard");
    vi.unstubAllGlobals();
    await refreshInto(cutOff["an answer"]());

    expect(assign).toHaveBeenCalledExactlyOnceWith("/en/dashboard");
    expect(container.textContent).toBe("Signing in …");
  });

  it("stays away when somebody clicks again because the next page takes long", async () => {
    window.dispatchEvent(new Event("beforeunload"));
    await refreshInto(cutOff["an answer"]());
    window.dispatchEvent(new Event("pointerdown"));
    await refreshInto(cutOff["an answer"]());

    expect(container.textContent).toBe("Signing in …");
  });

  it("stays away, and the notice about it too, when the workspace changes with the page", async () => {
    window.dispatchEvent(new Event("beforeunload"));
    await refreshInto(markWorkspaceChanged(new Error("The page belongs to another workspace")));

    expect(container.textContent).toBe("Signing in …");
    expect(harness.notifyWorkspaceChanged).not.toHaveBeenCalled();
  });

  it("stays away while a page that comes back from the browser's memory is loaded anew", async () => {
    const reload = vi.fn();
    window.dispatchEvent(new Event("pagehide"));
    await refreshInto(cutOff["an answer"]());
    await act(async () => vi.advanceTimersByTimeAsync(HALF_A_MINUTE - 1));
    vi.stubGlobal("location", { reload });
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    vi.unstubAllGlobals();
    await act(async () => vi.advanceTimersByTimeAsync(1));

    expect(reload).toHaveBeenCalledOnce();
    expect(container.textContent).toBe("Signing in …");
  });

  it("comes at once when somebody stayed after all and went on using the page", async () => {
    window.dispatchEvent(new Event("beforeunload"));
    window.dispatchEvent(new Event("pointerdown"));
    await refreshInto(new Error("The list could not be drawn"));

    expect(container.textContent).toContain("ErrorCard.title");
    expect(harness.captureError).toHaveBeenCalledOnce();
  });

  it("comes after all when the page is still there half a minute later", async () => {
    window.dispatchEvent(new Event("beforeunload"));
    await refreshInto(cutOff["an answer"]());
    await act(async () => vi.advanceTimersByTimeAsync(HALF_A_MINUTE));

    expect(container.textContent).toContain("ErrorCard.title");
  });

  it("comes at once when nobody leaves", async () => {
    await refreshInto(cutOff["an answer"]());

    expect(container.textContent).toContain("ErrorCard.title");
  });
});
