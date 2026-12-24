import type { Root } from "react-dom/client";
import type { ReactNode } from "react";
import type * as ReactDOM from "react-dom";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resourceHints = vi.hoisted(() => ({
  preconnect: vi.fn(),
  prefetchDNS: vi.fn(),
}));
const appEnv = vi.hoisted(() => ({ APP_MODE: "cloud" as "cloud" | "self-hosted" }));

vi.mock("@/env", () => ({ env: appEnv }));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof ReactDOM>()),
  preconnect: resourceHints.preconnect,
  prefetchDNS: resourceHints.prefetchDNS,
}));

import { BrowserFrame } from "../browser-frame";
import { DEMO_RECORD_LIST_PATHS, ProductDemo } from "../product-demo";
import { DocsDemo } from "@/components/docs/docs-demo";
import { localProductDemoSrc } from "../product-demo-src";

const observer = {
  callback: undefined as IntersectionObserverCallback | undefined,
  disconnect: vi.fn(),
  observe: vi.fn(),
  options: undefined as IntersectionObserverInit | undefined,
};
const roots = new Set<Root>();

function mount(node: ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.add(root);

  act(() => root.render(node));

  return host;
}

function setIntersection(isIntersecting: boolean): void {
  act(() => {
    observer.callback?.([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  appEnv.APP_MODE = "cloud";
  observer.callback = undefined;
  observer.disconnect.mockReset();
  observer.observe.mockReset();
  observer.options = undefined;
  resourceHints.preconnect.mockReset();
  resourceHints.prefetchDNS.mockReset();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        observer.callback = callback;
        observer.options = options;
      }

      disconnect = observer.disconnect;
      observe = observer.observe;
    },
  );
});

afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  roots.clear();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("BrowserFrame", () => {
  it.each([
    ["article", <ProductDemo key="article" path={DEMO_RECORD_LIST_PATHS.contacts} />],
    ["standalone", <ProductDemo key="standalone" path={DEMO_RECORD_LIST_PATHS.contacts} presentation="standalone" />],
    ["docs", <DocsDemo key="docs" src="https://demo.customermates.com/en/dashboard" title="Demo" />],
  ])("shows the live app in the shared product window with one width cap on %s", (_, component) => {
    const host = mount(component);
    const frame = host.querySelector("[data-live-preview]");
    expect(frame?.classList.contains("max-w-live-preview")).toBe(true);
    expect(frame?.querySelector("[data-homepage-window]")).not.toBeNull();
    expect(frame?.textContent).not.toContain("BrowserFrame.live");
    expect(frame?.querySelector('a[target="_blank"]')).toBeNull();
  });

  it.each([
    [
      "load-ahead",
      <BrowserFrame
        key="load-ahead"
        loadAhead
        embed={false}
        src="https://demo.customermates.com/en/dashboard?agentChat=open"
        title="Demo"
      />,
    ],
    ["article", <ProductDemo key="article" path={DEMO_RECORD_LIST_PATHS.contacts} />],
    ["standalone", <ProductDemo key="standalone" path={DEMO_RECORD_LIST_PATHS.contacts} presentation="standalone" />],
    ["docs", <DocsDemo key="docs" src="https://demo.customermates.com/en/dashboard" title="Demo" />],
  ])("links to the hosted demo instead of loading it on a self-hosted instance (%s)", (_, component) => {
    appEnv.APP_MODE = "self-hosted";
    const host = mount(component);
    setIntersection(true);

    expect(host.querySelector("iframe")).toBeNull();
    expect(resourceHints.prefetchDNS).not.toHaveBeenCalled();
    expect(resourceHints.preconnect).not.toHaveBeenCalled();
    expect(
      Array.from(host.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')).filter(
        (link) =>
          link.textContent?.includes("BrowserFrame.open") && link.href.startsWith("https://demo.customermates.com/"),
      ),
    ).toHaveLength(1);
  });

  it("routes product previews locally only during development", () => {
    const src = "https://demo.customermates.com/de/contacts?agentChat=closed";
    vi.stubEnv("BASE_URL", "http://localhost:4015/");
    vi.stubEnv("NODE_ENV", "development");
    expect(localProductDemoSrc(src)).toBe("http://localhost:4015/de/contacts?agentChat=closed");
    expect(localProductDemoSrc("https://example.com/preview")).toBe("https://example.com/preview");
    vi.stubEnv("NODE_ENV", "production");
    expect(localProductDemoSrc(src)).toBe(src);
  });

  it("keeps shared frames lazy until they intersect", () => {
    const host = mount(<ProductDemo path="/dashboard" />);

    expect(observer.options).toBeUndefined();
    expect(host.querySelector("iframe")).toBeNull();
    expect(resourceHints.preconnect).not.toHaveBeenCalled();
    expect(resourceHints.prefetchDNS).not.toHaveBeenCalled();

    setIntersection(false);
    expect(host.querySelector("iframe")).toBeNull();

    setIntersection(true);
    const frame = host.querySelector("iframe");
    expect(frame?.getAttribute("loading")).toBe("lazy");
    expect(frame?.getAttribute("src")).toBe(
      "https://demo.customermates.com/en/w/small-business/dashboard?agentChat=closed",
    );
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("warms the origin and eagerly mounts a load-ahead frame at the observer boundary", () => {
    const host = mount(
      <BrowserFrame loadAhead src="https://demo.customermates.com/en/dashboard?agentChat=open" title="Demo" />,
    );

    expect(observer.options).toStrictEqual({ rootMargin: "400px 0px" });
    expect(resourceHints.prefetchDNS).toHaveBeenCalledWith("https://demo.customermates.com");
    expect(resourceHints.preconnect).toHaveBeenCalledWith("https://demo.customermates.com");
    expect(host.querySelector("iframe")).toBeNull();

    setIntersection(true);
    expect(host.querySelector("iframe")?.getAttribute("loading")).toBe("eager");
  });

  it("shows the solution capture first, then cross-fades into the solution workspace once the frame loads", () => {
    vi.useFakeTimers();
    try {
      const host = mount(<ProductDemo path="/dashboard" solutionId="agencies" />);
      const poster = host.querySelector<HTMLElement>("[data-browser-frame-poster]");

      expect(host.querySelector('[data-product-demo-solution="agencies"]')).not.toBeNull();
      expect(poster?.classList.contains("opacity-100")).toBe(true);
      expect(poster?.querySelectorAll("img")).toHaveLength(2);
      expect(poster?.querySelector('[data-browser-frame-poster-theme="dark"]')?.className).toContain("not-dark:hidden");
      expect(host.querySelector(".animate-pulse")).toBeNull();
      expect(host.querySelector("iframe")).toBeNull();

      setIntersection(true);
      const frame = host.querySelector("iframe");
      expect(frame?.getAttribute("src")).toBe(
        "https://demo.customermates.com/en/w/agencies/dashboard?agentChat=closed",
      );
      expect(frame?.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-popups allow-forms");
      expect(frame?.getAttribute("loading")).toBe("lazy");

      act(() => {
        frame?.dispatchEvent(new Event("load"));
        vi.advanceTimersByTime(500);
      });
      expect(frame?.classList.contains("opacity-100")).toBe(true);
      expect(poster?.classList.contains("opacity-0")).toBe(true);
      expect(poster?.getAttribute("aria-hidden")).toBe("true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the capture visible behind the hosted-demo link on a self-hosted instance", () => {
    appEnv.APP_MODE = "self-hosted";
    const host = mount(<ProductDemo path="/dashboard" solutionId="smb" />);

    expect(host.querySelector("iframe")).toBeNull();
    expect(host.querySelector("[data-browser-frame-poster]")?.classList.contains("opacity-100")).toBe(true);
    expect(host.querySelector<HTMLAnchorElement>('a[target="_blank"]')?.href).toBe(
      "https://demo.customermates.com/en/w/small-business/dashboard?agentChat=closed",
    );
  });
});
