import type { Root } from "react-dom/client";
import type { ReactNode } from "react";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const appEnv = vi.hoisted(() => ({ APP_MODE: "cloud" as "cloud" | "self-hosted" }));
const screen = vi.hoisted(() => ({ wide: true }));

vi.mock("@/env", () => ({ env: appEnv }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => screen.wide }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

import { HIT_HEIGHT_CLASS } from "@/components/ui/hit-area";
import { DEMO_READY_MESSAGE } from "@/core/marketing/demo-ready-message";

import { LIVE_DEMO_PATIENCE_MS } from "../live-demo-frame";
import { DEMO_RECORD_LIST_PATHS, LiveDemo, ProductDemo } from "../product-demo";
import { localProductDemoSrc } from "../product-demo-src";

const DASHBOARD = "https://demo.customermates.com/en/w/small-business/dashboard?agentChat=closed";

const observer = {
  callback: undefined as IntersectionObserverCallback | undefined,
  disconnect: vi.fn(),
  observe: vi.fn(),
};
const roots = new Set<Root>();

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.add(root);

  act(() => root.render(node));

  return { host, root };
}

function setIntersection(isIntersecting: boolean): void {
  act(() => {
    observer.callback?.([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
  });
}

function announceReady(frame: HTMLIFrameElement | null): void {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: DEMO_READY_MESSAGE, source: frame?.contentWindow }));
  });
}

function picture(host: HTMLElement) {
  const element = host.querySelector<HTMLElement>("[data-browser-frame-poster]");
  if (!element) throw new Error("the frame has no picture");
  return element;
}

const EMBEDS: [string, ReactNode][] = [
  ["article", <ProductDemo key="article" path="/dashboard" />],
  ["standalone", <ProductDemo key="standalone" path="/dashboard" presentation="standalone" />],
  ["docs", <LiveDemo key="docs" src={DASHBOARD} title="Demo" />],
];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  appEnv.APP_MODE = "cloud";
  screen.wide = true;
  observer.callback = undefined;
  observer.disconnect.mockReset();
  observer.observe.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        observer.callback = callback;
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("BrowserFrame", () => {
  it.each(EMBEDS)("shows a still picture of the dashboard before anything of the demo loads (%s)", (_, component) => {
    const { host } = mount(component);
    const sources = [...picture(host).querySelectorAll("source, img")].map((image) =>
      decodeURIComponent(image.getAttribute("srcset") ?? ""),
    );

    expect(host.querySelector("iframe")).toBeNull();
    expect(picture(host).getAttribute("aria-hidden")).toBeNull();
    for (const theme of ["light", "dark"]) {
      expect(sources.filter((source) => source.includes(`/captures/solutions/${theme}/smb-en.webp`))).toHaveLength(1);
      expect(
        sources.filter((source) => source.includes(`/captures/solutions/stage/phone/${theme}/smb-dashboard-en.webp`)),
      ).toHaveLength(1);
    }
    expect([...picture(host).querySelectorAll("img")].map((image) => image.getAttribute("loading"))).toEqual([
      "lazy",
      "lazy",
    ]);
  });

  it.each(EMBEDS)("shows the live app in the shared product window with one width cap (%s)", (_, component) => {
    const { host } = mount(component);
    const frame = host.querySelector("[data-live-preview]");

    expect(frame?.classList.contains("max-w-live-preview")).toBe(true);
    expect(frame?.querySelector("[data-homepage-window]")).not.toBeNull();
  });

  it.each(EMBEDS)("loads nothing of the demo on a narrow screen and links the picture to it (%s)", (_, component) => {
    screen.wide = false;
    const { host } = mount(component);
    setIntersection(true);
    const link = host.querySelector<HTMLAnchorElement>("[data-live-demo-link]");

    expect(host.querySelector("iframe")).toBeNull();
    expect(link?.textContent).toBe("SolutionStage.livePrompt");
    expect(link?.href).toBe(DASHBOARD);
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toBe("nofollow noopener noreferrer");
    expect([...(link?.classList ?? [])]).toEqual(expect.arrayContaining(["lg:hidden", "lg:noscript:flex"]));
  });

  it.each(EMBEDS)("links to the hosted demo on every screen of a self-hosted instance (%s)", (_, component) => {
    appEnv.APP_MODE = "self-hosted";
    const { host } = mount(component);
    setIntersection(true);
    const link = host.querySelector<HTMLAnchorElement>("[data-live-demo-link]");

    expect(host.querySelector("iframe")).toBeNull();
    expect(link?.href).toBe(DASHBOARD);
    expect(link?.classList).not.toContain("lg:hidden");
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

  it("loads the demo of a wide screen once the frame is in view", () => {
    const { host } = mount(<ProductDemo path={DEMO_RECORD_LIST_PATHS.contacts} />);

    expect(host.querySelector("iframe")).toBeNull();

    setIntersection(false);
    expect(host.querySelector("iframe")).toBeNull();

    setIntersection(true);
    const frame = host.querySelector("iframe");
    expect(frame?.getAttribute("src")).toBe(
      `https://demo.customermates.com/en/w/small-business${DEMO_RECORD_LIST_PATHS.contacts}?agentChat=closed`,
    );
    expect(frame?.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-popups allow-forms");
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("names the picture after what it shows and the demo after the page it opens", () => {
    const { host } = mount(<ProductDemo path={DEMO_RECORD_LIST_PATHS.contacts} />);
    setIntersection(true);

    expect(new Set([...picture(host).querySelectorAll("img")].map((image) => image.alt))).toEqual(
      new Set(["Customermates dashboard with synthetic sample data"]),
    );
    expect(host.querySelector("iframe")?.title).toBe("Customermates contact list with synthetic sample data");
  });

  it("covers the picture only once the demo is ready, not when it has merely loaded", () => {
    const { host } = mount(<ProductDemo path="/dashboard" solutionId="agencies" />);
    setIntersection(true);
    const frame = host.querySelector("iframe");

    expect(host.querySelector('[data-product-demo-solution="agencies"]')).not.toBeNull();
    expect(frame?.getAttribute("src")).toBe("https://demo.customermates.com/en/w/agencies/dashboard?agentChat=closed");
    expect(picture(host).innerHTML).toContain("agencies-en.webp");

    act(() => {
      frame?.dispatchEvent(new Event("load"));
    });
    expect(frame?.classList).toContain("opacity-0");
    expect(picture(host).getAttribute("aria-hidden")).toBeNull();

    announceReady(frame);
    expect(frame?.classList).toContain("opacity-100");
    expect(picture(host).getAttribute("aria-hidden")).toBe("true");
  });

  it("offers a new tab when the demo takes too long, and takes the offer back once it is there", () => {
    const { host } = mount(<LiveDemo src={DASHBOARD} title="Demo" />);
    setIntersection(true);
    setIntersection(true);
    act(() => {
      vi.advanceTimersByTime(LIVE_DEMO_PATIENCE_MS - 1);
    });
    expect(host.querySelector('[role="status"]')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    const offer = host.querySelector('[role="status"]');
    expect(offer?.textContent).toContain("slow");
    expect(offer?.querySelector("a")?.href).toBe(DASHBOARD);
    expect(offer?.querySelector("a")?.rel).toBe("nofollow noopener noreferrer");
    expect(offer?.querySelector("a")?.className).toContain(HIT_HEIGHT_CLASS);
    expect(host.querySelector("iframe")?.classList).toContain("opacity-0");
    expect(picture(host).getAttribute("aria-hidden")).toBeNull();

    announceReady(host.querySelector("iframe"));
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(host.querySelector("iframe")?.classList).toContain("opacity-100");
    expect(document.activeElement).toBe(document.body);
  });

  it("describes the link of the offer by its sentence and hands the keyboard from there to a late demo", () => {
    const { host } = mount(<LiveDemo src={DASHBOARD} title="Demo" />);
    setIntersection(true);
    setIntersection(true);
    act(() => {
      vi.advanceTimersByTime(LIVE_DEMO_PATIENCE_MS);
    });
    const link = host.querySelector<HTMLAnchorElement>('[role="status"] a');
    const description = link?.getAttribute("aria-describedby");
    expect(description && document.getElementById(description)?.textContent).toContain("slow");

    act(() => link?.focus());
    announceReady(host.querySelector("iframe"));
    expect(document.activeElement).toBe(host.querySelector("iframe"));
  });

  it("returns to the picture when the window gets narrow, and starts over when it gets wide again", () => {
    const { host, root } = mount(<LiveDemo src={DASHBOARD} title="Demo" />);
    setIntersection(true);
    announceReady(host.querySelector("iframe"));
    expect(picture(host).getAttribute("aria-hidden")).toBe("true");

    screen.wide = false;
    act(() => root.render(<LiveDemo src={DASHBOARD} title="Demo" />));
    expect(host.querySelector("iframe")).toBeNull();
    expect(picture(host).getAttribute("aria-hidden")).toBeNull();

    screen.wide = true;
    act(() => root.render(<LiveDemo src={DASHBOARD} title="Demo" />));
    expect(host.querySelector("iframe")).toBeNull();
    setIntersection(true);
    expect(host.querySelector("iframe")?.classList).toContain("opacity-0");
  });
});
