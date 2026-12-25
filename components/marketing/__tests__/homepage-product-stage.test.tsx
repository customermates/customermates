import type { ProductStageTab } from "@/app/[locale]/(static)/components/solution-stage-tab";
import type { HomepageStageTab } from "@/core/fumadocs/schemas/homepage";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const motionState = vi.hoisted(() => ({ isInView: true, shouldAnimate: true, shouldReduceMotion: false }));
vi.mock("@/app/[locale]/(static)/components/homepage-motion", () => ({
  useHomepageMotion: () => ({ ref: { current: null }, ...motionState }),
}));
vi.mock("framer-motion", () => {
  function strip(tag: string) {
    function MotionMock({
      animate: _animate,
      initial: _initial,
      layoutId: _layoutId,
      transition: _transition,
      ...props
    }: Record<string, unknown> & { animate?: unknown; initial?: unknown; layoutId?: unknown; transition?: unknown }) {
      return createElement(tag, props);
    }

    return MotionMock;
  }

  return { motion: { circle: strip("circle"), p: strip("p"), span: strip("span") } };
});
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
import {
  HomepageProductStage,
  PRODUCT_STAGE_INTERVAL_MS,
} from "@/app/[locale]/(static)/components/homepage-product-stage";
import { LIVE_DEMO_PATIENCE_MS } from "@/components/marketing/live-demo-frame";
import { DEMO_RECORD_LIST_PATHS, DEMO_RECORD_TYPE_IDS } from "@/components/marketing/product-demo";
import { DEMO_READY_MESSAGE } from "@/core/marketing/demo-ready-message";

const tabs: HomepageStageTab[] = [
  { alt: "Inbox, using demo data", capture: "homepage-inbox", caption: "Inbox caption", label: "Inbox" },
  { alt: "Record, using demo data", capture: "homepage-record", caption: "Record caption", label: "Customers" },
  { alt: "Pipeline, using demo data", capture: "homepage-pipeline", caption: "Pipeline caption", label: "Pipeline" },
  {
    alt: "Dashboard, using demo data",
    capture: "homepage-dashboard",
    caption: "Dashboard caption",
    label: "Dashboard",
  },
  { alt: "Routines, using demo data", capture: "homepage-routines", caption: "Routines caption", label: "Routines" },
];

let root: ReturnType<typeof createRoot> | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  motionState.isInView = true;
  motionState.shouldAnimate = true;
  motionState.shouldReduceMotion = false;
});

function render(stageTabs: ProductStageTab[] = tabs, embed?: boolean) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      createElement(HomepageProductStage, {
        demoBaseUrl: "https://demo.example",
        demoLocale: "en",
        embed,
        label: "Product areas",
        live: { prompt: "Try it live" },
        locale: "en",
        tabs: stageTabs,
      }),
    ),
  );
  return host;
}

function tabButtons(host: HTMLElement) {
  return Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
}

function selectedLabel(host: HTMLElement) {
  return host.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
}

function progress(host: HTMLElement) {
  return host.querySelector("[data-homepage-stage-progress]")?.getAttribute("data-homepage-stage-progress");
}

function advance(milliseconds: number) {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

function press(target: HTMLElement, key: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
  });
}

it("advances every interval while visible, wraps around, and shows a running progress bar", () => {
  vi.useFakeTimers();
  const host = render();

  expect(selectedLabel(host)).toContain("Inbox");
  expect(progress(host)).toBe("running");
  advance(PRODUCT_STAGE_INTERVAL_MS - 1);
  expect(selectedLabel(host)).toContain("Inbox");
  advance(1);
  expect(selectedLabel(host)).toContain("Customers");

  for (let step = 0; step < tabs.length - 1; step += 1) advance(PRODUCT_STAGE_INTERVAL_MS);

  expect(selectedLabel(host)).toContain("Inbox");
});

it("stops for good once a visitor picks a tab", () => {
  vi.useFakeTimers();
  const host = render();

  act(() => tabButtons(host)[2].click());
  expect(selectedLabel(host)).toContain("Pipeline");
  expect(progress(host)).toBe("static");
  advance(PRODUCT_STAGE_INTERVAL_MS * 3);
  expect(selectedLabel(host)).toContain("Pipeline");
});

it("moves selection and focus with arrow, Home and End keys and wraps at the ends", () => {
  vi.useFakeTimers();
  const host = render();
  const buttons = tabButtons(host);

  press(buttons[0], "ArrowLeft");
  expect(selectedLabel(host)).toContain("Routines");
  expect(document.activeElement).toBe(buttons[4]);
  press(buttons[4], "ArrowRight");
  expect(selectedLabel(host)).toContain("Inbox");
  expect(document.activeElement).toBe(buttons[0]);
  press(buttons[0], "End");
  expect(selectedLabel(host)).toContain("Routines");
  press(buttons[4], "Home");
  expect(selectedLabel(host)).toContain("Inbox");
  expect(buttons.map((button) => button.tabIndex)).toEqual([0, -1, -1, -1, -1]);
  advance(PRODUCT_STAGE_INTERVAL_MS * 2);
  expect(selectedLabel(host)).toContain("Inbox");
});

it("pauses while hovered and resumes with a full interval after the pointer leaves", () => {
  vi.useFakeTimers();
  const host = render();
  const stage = host.querySelector<HTMLElement>('[data-homepage-section="product-stage"]');

  if (!stage) throw new Error("stage missing");

  act(() => {
    stage.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body }));
  });
  expect(progress(host)).toBe("static");
  advance(PRODUCT_STAGE_INTERVAL_MS * 2);
  expect(selectedLabel(host)).toContain("Inbox");

  act(() => {
    stage.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
  });
  expect(progress(host)).toBe("running");
  advance(PRODUCT_STAGE_INTERVAL_MS);
  expect(selectedLabel(host)).toContain("Customers");
});

it("stops when keyboard focus enters the stage or a pointer touches the tabs", () => {
  vi.useFakeTimers();
  const focusHost = render();

  act(() => tabButtons(focusHost)[0].focus());
  advance(PRODUCT_STAGE_INTERVAL_MS * 2);
  expect(selectedLabel(focusHost)).toContain("Inbox");
  expect(document.activeElement).toBe(tabButtons(focusHost)[0]);

  act(() => root?.unmount());
  document.body.replaceChildren();
  const touchHost = render();

  act(() => {
    touchHost.querySelector('[role="tablist"]')?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  });
  advance(PRODUCT_STAGE_INTERVAL_MS * 2);
  expect(selectedLabel(touchHost)).toContain("Inbox");
});

it("keeps a static first frame with reduced motion and while off screen", () => {
  vi.useFakeTimers();
  motionState.shouldAnimate = false;
  motionState.shouldReduceMotion = true;
  const reducedHost = render();

  expect(progress(reducedHost)).toBe("static");
  advance(PRODUCT_STAGE_INTERVAL_MS * 3);
  expect(selectedLabel(reducedHost)).toContain("Inbox");

  act(() => root?.unmount());
  document.body.replaceChildren();
  motionState.shouldReduceMotion = false;
  const offscreenHost = render();

  advance(PRODUCT_STAGE_INTERVAL_MS * 3);
  expect(selectedLabel(offscreenHost)).toContain("Inbox");
});

it("wires tabs to panels, keeps inactive panels inert, and renders a chosen panel at once", () => {
  vi.useFakeTimers();
  const host = render();
  const buttons = tabButtons(host);
  const panels = Array.from(host.querySelectorAll<HTMLElement>('[role="tabpanel"]'));

  expect(host.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe("Product areas");
  for (const [index, button] of buttons.entries()) {
    expect(button.getAttribute("aria-controls")).toBe(panels[index].id);
    expect(panels[index].getAttribute("aria-labelledby")).toBe(button.id);
  }
  expect(panels.map((panel) => panel.hasAttribute("inert"))).toEqual([false, true, true, true, true]);
  expect(panels[4].querySelector("img")).toBeNull();
  expect(host.querySelector("[aria-live]")).toBeNull();

  act(() => buttons[4].click());

  expect(panels.map((panel) => panel.hasAttribute("inert"))).toEqual([true, true, true, true, false]);
  expect(panels[4].querySelector("img")?.getAttribute("alt")).toBe("Routines, using demo data");
  expect(panels[4].querySelector("source")?.getAttribute("media")).toBe("(min-width: 40rem)");
  expect(panels[0].querySelector("img")?.getAttribute("loading")).toBe("eager");
  expect(panels[4].querySelector("img")?.getAttribute("loading")).toBe("lazy");
});

function keyboardStops(host: HTMLElement) {
  return Array.from(host.querySelectorAll<HTMLElement>("*")).filter(
    (element) => element.tabIndex >= 0 && !element.closest("[inert]") && !element.classList.contains("lg:hidden"),
  );
}

it("gives the keyboard the demo or the button that opens it, and the chosen tab, but never a picture", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();
  const [tab] = tabButtons(host);
  expect(keyboardStops(host)).toEqual([demoButton(host), tab]);

  startDemo(host);
  announceReady(activeIframe(host));
  expect(keyboardStops(host)).toEqual([activeIframe(host), tab]);

  act(() => root?.unmount());
  document.body.replaceChildren();
  const selfHosted = render(tabs, false);
  expect(keyboardStops(selfHosted)).toEqual([tabButtons(selfHosted)[0]]);
});

it("scrolls only the tab strip to bring the advanced tab into view", () => {
  vi.useFakeTimers();
  const host = render();
  const list = host.querySelector<HTMLElement>('[role="tablist"]');
  const scrollTo = vi.fn();
  const pageScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);

  if (!list) throw new Error("tablist missing");

  Object.defineProperty(list, "scrollWidth", { configurable: true, value: 800 });
  Object.defineProperty(list, "clientWidth", { configurable: true, value: 320 });
  list.scrollTo = scrollTo as typeof list.scrollTo;
  for (const [index, button] of tabButtons(host).entries())
    Object.defineProperty(button, "offsetLeft", { configurable: true, value: 16 + index * 160 });

  advance(PRODUCT_STAGE_INTERVAL_MS);

  expect(selectedLabel(host)).toContain("Customers");
  expect(scrollTo).toHaveBeenLastCalledWith({ behavior: "smooth", left: 176 });
  expect(pageScroll).not.toHaveBeenCalled();
  pageScroll.mockRestore();
});

function stubWideViewport(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches, media: query }));
  stubStageInView();
}

function stubStageInView() {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}

      disconnect() {}

      observe() {
        this.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      }
    },
  );
}

function activeIframe(host: HTMLElement) {
  return host.querySelector<HTMLIFrameElement>('iframe[data-homepage-stage-iframe="active"]');
}

function demoButton(host: HTMLElement) {
  return host.querySelector<HTMLButtonElement>("[data-live-demo-button]");
}

function startDemo(host: HTMLElement) {
  act(() => demoButton(host)?.click());
}

function announceReady(iframe: HTMLIFrameElement | null) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: DEMO_READY_MESSAGE, source: iframe?.contentWindow }));
  });
}

function frame(host: HTMLElement) {
  const element = host.querySelector<HTMLElement>("[data-homepage-stage-frame]");
  if (!element) throw new Error("stage frame missing");
  return element;
}

it("loads nothing of the demo before a visitor starts it, while the pictures go on changing", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();

  for (const label of ["Customers", "Pipeline", "Dashboard"]) {
    advance(PRODUCT_STAGE_INTERVAL_MS);
    expect(selectedLabel(host)).toContain(label);
  }

  expect(host.querySelector("iframe")).toBeNull();
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("idle");
});

it("opens the demo in place of the picture a visitor clicks", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();
  expect(demoButton(host)?.textContent).toBe("Try it live");
  expect(demoButton(host)?.hasAttribute("aria-busy")).toBe(false);

  startDemo(host);
  const inbox = activeIframe(host);
  expect(inbox?.getAttribute("src")).toBe(
    "https://demo.example/en/w/small-business/inbox?threadId=latest&agentChat=closed",
  );
  expect(inbox?.getAttribute("title")).toBe("Try it live: Inbox");
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("loading");
  expect(demoButton(host)?.getAttribute("aria-busy")).toBe("true");

  startDemo(host);
  advance(PRODUCT_STAGE_INTERVAL_MS * 2);
  expect(selectedLabel(host)).toContain("Inbox");
  expect(activeIframe(host)).toBe(inbox);

  announceReady(inbox);
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("ready");
  expect(demoButton(host)).toBeNull();
});

it("keeps the picture when the demo stays silent, and offers it in a new tab until it answers", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();
  const offer = () => host.querySelector<HTMLAnchorElement>('[role="status"] a');
  startDemo(host);

  advance(LIVE_DEMO_PATIENCE_MS - 1);
  expect(offer()).toBeNull();
  advance(1);
  expect(offer()?.href).toBe("https://demo.example/en/w/small-business/inbox?threadId=latest&agentChat=closed");
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("silent");
  expect(demoButton(host)).toBeNull();
  expect(activeIframe(host)?.classList).toContain("opacity-0");

  act(() => tabButtons(host)[2].click());
  expect(offer()?.href).toBe(
    `https://demo.example/en/w/small-business${DEMO_RECORD_LIST_PATHS.deals}?agentChat=closed`,
  );

  announceReady(activeIframe(host));
  expect(offer()).toBeNull();
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("ready");

  act(() => tabButtons(host)[1].click());
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("loading");
});

it("hands the keyboard from the button to the offer of a silent demo, and from there to the demo", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();

  act(() => demoButton(host)?.focus());
  startDemo(host);
  advance(LIVE_DEMO_PATIENCE_MS);
  expect(document.activeElement).toBe(host.querySelector('[role="status"] a'));

  announceReady(activeIframe(host));
  expect(document.activeElement).toBe(activeIframe(host));
});

it("hands the keyboard from the button to the demo it opened", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();

  act(() => demoButton(host)?.focus());
  startDemo(host);
  expect(document.activeElement).toBe(demoButton(host));

  announceReady(activeIframe(host));
  expect(document.activeElement).toBe(activeIframe(host));
});

it("opens the demo of the area a visitor reaches with an arrow key and leaves the keyboard there", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();

  press(tabButtons(host)[0], "ArrowRight");
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    `https://demo.example/en/w/small-business${DEMO_RECORD_LIST_PATHS.contacts}?agentChat=closed`,
  );

  announceReady(activeIframe(host));
  expect(document.activeElement).toBe(tabButtons(host)[1]);
});

it("keeps the static captures and never contacts the hosted demo on a self-hosted instance", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render(tabs, false);

  act(() => tabButtons(host)[2].click());

  expect(selectedLabel(host)).toContain("Pipeline");
  expect(host.querySelector("iframe, [data-live-demo-link], [data-live-demo-button]")).toBeNull();
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("idle");
});

it("keeps an opened area behind the next one and stops loading an area a visitor leaves early", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();
  startDemo(host);
  const inbox = activeIframe(host);
  announceReady(inbox);

  act(() => tabButtons(host)[1].click());
  const customers = activeIframe(host);
  expect(Array.from(host.querySelectorAll("iframe"))).toEqual([inbox, customers]);
  expect(inbox?.hasAttribute("inert")).toBe(true);

  act(() => tabButtons(host)[2].click());
  const pipeline = activeIframe(host);
  expect(Array.from(host.querySelectorAll("iframe"))).toEqual([inbox, pipeline]);
  announceReady(pipeline);
  expect(pipeline?.hasAttribute("inert")).toBe(false);

  act(() => tabButtons(host)[0].click());
  expect(activeIframe(host)).toBe(inbox);
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("ready");
});

it("stops rotating on the live area a visitor picks", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();

  act(() => tabButtons(host)[2].click());
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    `https://demo.example/en/w/small-business${DEMO_RECORD_LIST_PATHS.deals}?agentChat=closed`,
  );
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("loading");
  expect(progress(host)).toBe("static");
  announceReady(activeIframe(host));
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("ready");
  advance(PRODUCT_STAGE_INTERVAL_MS * 3);
  expect(selectedLabel(host)).toContain("Pipeline");
});

it("tilts the frame below the fold and straightens it once scrolled into view", () => {
  const prototypeRect = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ top: window.innerHeight * 0.9 } as DOMRect);
  const below = render();
  expect(frame(below).style.getPropertyValue("--stage-tilt")).toBe("12.00deg");
  expect(frame(below).style.getPropertyValue("--stage-scale")).toBe("0.9400");
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();

  prototypeRect.mockReturnValue({ top: 0 } as DOMRect);
  const inView = render();
  expect(frame(inView).style.getPropertyValue("--stage-tilt")).toBe("0.00deg");
  expect(frame(inView).style.getPropertyValue("--stage-scale")).toBe("1.0000");
  prototypeRect.mockRestore();
});

it("keeps the frame flat with reduced motion", () => {
  motionState.shouldAnimate = false;
  motionState.shouldReduceMotion = true;
  const prototypeRect = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ top: window.innerHeight * 0.9 } as DOMRect);
  const host = render();

  expect(frame(host).style.getPropertyValue("--stage-tilt")).toBe("");
  prototypeRect.mockRestore();
});

it("keeps the static captures on a phone-width viewport", () => {
  vi.useFakeTimers();
  stubWideViewport(false);
  const host = render();

  act(() => {
    frame(host).dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  });
  act(() => tabButtons(host)[1].click());

  expect(host.querySelector("iframe")).toBeNull();
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("idle");
});

it("links the picture to the live demo wherever the demo does not open in place", () => {
  vi.useFakeTimers();
  stubWideViewport(false);
  const host = render();
  const link = host.querySelector<HTMLAnchorElement>("[data-live-demo-link]");

  expect(link?.textContent).toBe("Try it live");
  expect(link?.href).toBe("https://demo.example/en/w/small-business/inbox?threadId=latest&agentChat=closed");
  expect(link?.target).toBe("_blank");
  expect([...(link?.classList ?? [])]).toEqual(expect.arrayContaining(["lg:hidden", "lg:noscript:flex"]));
  expect([...(demoButton(host)?.classList ?? [])]).toEqual(
    expect.arrayContaining(["max-lg:hidden", "noscript:hidden"]),
  );
});

it("returns to the pictures when the window gets narrow, and starts over when it gets wide again", () => {
  vi.useFakeTimers();
  let matches = true;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return matches;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  stubStageInView();
  const resize = (wide: boolean) => {
    matches = wide;
    act(() => {
      for (const listener of listeners) listener();
    });
  };
  const host = render();
  startDemo(host);
  announceReady(activeIframe(host));
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("ready");

  resize(false);
  expect(host.querySelector("iframe")).toBeNull();
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("idle");

  resize(true);
  expect(activeIframe(host)?.classList).toContain("opacity-0");
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("loading");
});

it("opens from a product-demo hash on load and ignores unrelated hashes", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  window.history.replaceState(null, "", "#product-demo-customers");
  const host = render();

  expect(selectedLabel(host)).toContain("Customers");
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    `https://demo.example/en/w/small-business${DEMO_RECORD_LIST_PATHS.contacts}?agentChat=closed`,
  );

  act(() => root?.unmount());
  document.body.replaceChildren();
  window.history.replaceState(null, "", "#pricing");
  const unrelated = render();

  expect(selectedLabel(unrelated)).toContain("Inbox");
  expect(unrelated.querySelector("iframe")).toBeNull();
  window.history.replaceState(null, "", "#");
});

it("opens the live data model focused on the deals list", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render([
    ...tabs,
    {
      alt: "Data model, using demo data",
      capture: "homepage-configure",
      caption: "Data model caption",
      label: "Data model",
    },
  ]);

  act(() => tabButtons(host)[5]?.click());

  expect(selectedLabel(host)).toContain("Data model");
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    `https://demo.example/en/w/small-business/configure?focus=list:${DEMO_RECORD_TYPE_IDS.deals}&agentChat=closed`,
  );
  announceReady(activeIframe(host));
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("ready");
});

const poster = {
  dark: { height: 1000, src: "/captures/solutions/stage/dark/consultants-calendar-en.webp", width: 1600 },
  light: { height: 1000, src: "/captures/solutions/stage/light/consultants-calendar-en.webp", width: 1600 },
};

const solutionTabs: ProductStageTab[] = [
  {
    alt: "Calendar, using demo data",
    caption: "Calendar caption",
    demoPath: "/en/w/consultants/calendar",
    hasOwnPoster: true,
    icon: "calendar",
    id: "calendar",
    kind: "solution",
    label: "Calendar",
    poster,
  },
  {
    alt: "Engagements, using demo data",
    area: "pipeline",
    caption: "Engagements caption",
    demoPath: "/en/w/consultants/records/a?view=b",
    hasOwnPoster: true,
    icon: "engagements",
    id: "engagements",
    kind: "solution",
    label: "Engagements",
    poster,
  },
];

it("changes by itself only between the areas that have a picture of their own", () => {
  vi.useFakeTimers();
  const [calendar, engagements] = solutionTabs;
  const host = render([
    calendar,
    {
      alt: "Knowledge Base, using demo data",
      caption: "Knowledge Base caption",
      demoPath: "/en/w/consultants/wiki",
      hasOwnPoster: false,
      icon: "knowledge",
      id: "knowledge",
      kind: "solution",
      label: "Knowledge Base",
      poster,
    },
    engagements,
  ]);
  expect(host.querySelector("[data-solution-stage-capture=engagements]")).not.toBeNull();

  advance(PRODUCT_STAGE_INTERVAL_MS);
  expect(selectedLabel(host)).toContain("Engagements");
  advance(PRODUCT_STAGE_INTERVAL_MS);
  expect(selectedLabel(host)).toContain("Calendar");

  act(() => tabButtons(host)[1].click());
  expect(selectedLabel(host)).toContain("Knowledge Base");
});

it("shows solution posters full width and opens each solution tab in its own workspace", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render(solutionTabs);

  expect(host.querySelector("[data-solution-stage-capture=calendar]")).not.toBeNull();
  expect(frame(host).className).not.toContain("max-w-[19rem]");
  startDemo(host);
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    "https://demo.example/en/w/consultants/calendar?agentChat=closed",
  );
  act(() => tabButtons(host)[1].click());
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    "https://demo.example/en/w/consultants/records/a?view=b&agentChat=closed",
  );
});
