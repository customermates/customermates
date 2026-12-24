import type { ProductStageTab } from "@/app/[locale]/(static)/components/solution-stage-tab";
import type { HomepageStageTab } from "@/core/fumadocs/schemas/homepage";
import type * as ReactDOM from "react-dom";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const motionState = vi.hoisted(() => ({ isInView: true, shouldAnimate: true, shouldReduceMotion: false }));
const resourceHints = vi.hoisted(() => ({ preconnect: vi.fn() }));
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof ReactDOM>()),
  preconnect: resourceHints.preconnect,
}));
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
import {
  HomepageProductStage,
  PRODUCT_STAGE_INTERVAL_MS,
} from "@/app/[locale]/(static)/components/homepage-product-stage";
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
  resourceHints.preconnect.mockReset();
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
    (element) => element.tabIndex >= 0 && !element.closest("[inert]"),
  );
}

it("gives the keyboard the demo once it is shown and the chosen tab, but never a picture", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();
  const [tab] = tabButtons(host);
  expect(keyboardStops(host)).toEqual([tab]);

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
}

function activeIframe(host: HTMLElement) {
  return host.querySelector<HTMLIFrameElement>('iframe[data-homepage-stage-iframe="active"]');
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

it("goes live on a wide viewport right after the page loads, before the stage is scrolled into view", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  motionState.isInView = false;
  motionState.shouldAnimate = false;
  const host = render();

  expect(activeIframe(host)?.getAttribute("src")).toBe(
    "https://demo.example/en/w/small-business/inbox?threadId=latest&agentChat=closed",
  );
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("loading");
  expect(resourceHints.preconnect).toHaveBeenCalledWith("https://demo.example");
});

it("keeps the static captures and never contacts the hosted demo on a self-hosted instance", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render(tabs, false);

  act(() => tabButtons(host)[2].click());

  expect(selectedLabel(host)).toContain("Pipeline");
  expect(host.querySelector("iframe")).toBeNull();
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("idle");
  expect(resourceHints.preconnect).not.toHaveBeenCalled();
});

it("shows every tab as its own live iframe, keeps rotating and loads the next area once the shown one has loaded", () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      disconnect() {}
      observe() {}
    },
  );
  stubWideViewport(true);
  const host = render();

  const inbox = activeIframe(host);
  expect(inbox?.getAttribute("title")).toBe("Try it live: Inbox");
  expect(host.querySelectorAll("iframe")).toHaveLength(1);
  expect(host.textContent).not.toContain("Try it live");

  act(() => {
    inbox?.dispatchEvent(new Event("load"));
  });
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("loading");
  expect(host.querySelector('iframe[data-homepage-stage-iframe="standby"]')?.getAttribute("src")).toBe(
    `https://demo.example/en/w/small-business${DEMO_RECORD_LIST_PATHS.contacts}?agentChat=closed`,
  );
  announceReady(inbox);
  expect(frame(host).getAttribute("data-homepage-stage-live")).toBe("ready");
  expect(progress(host)).toBe("running");
  expect(host.querySelectorAll("iframe")).toHaveLength(2);

  advance(PRODUCT_STAGE_INTERVAL_MS);
  expect(selectedLabel(host)).toContain("Customers");
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    `https://demo.example/en/w/small-business${DEMO_RECORD_LIST_PATHS.contacts}?agentChat=closed`,
  );
  announceReady(activeIframe(host));
  expect(activeIframe(host)?.hasAttribute("inert")).toBe(false);
  expect(host.querySelector('iframe[data-homepage-stage-iframe="standby"]')?.hasAttribute("inert")).toBe(true);
});

it("keeps rotating when a live iframe takes focus by itself, and stops when a visitor clicks into it", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();
  const stage = host.querySelector<HTMLElement>('[data-homepage-section="product-stage"]');

  if (!stage) throw new Error("stage missing");

  announceReady(activeIframe(host));
  act(() => {
    activeIframe(host)?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  advance(PRODUCT_STAGE_INTERVAL_MS);
  expect(selectedLabel(host)).toContain("Customers");

  act(() => {
    stage.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body }));
  });
  act(() => {
    activeIframe(host)?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  act(() => {
    stage.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
  });
  advance(PRODUCT_STAGE_INTERVAL_MS * 2);
  expect(selectedLabel(host)).toContain("Customers");
});

it("stops rotating on the live area a visitor picks", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render();

  announceReady(activeIframe(host));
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
  const resize = (wide: boolean) => {
    matches = wide;
    act(() => {
      for (const listener of listeners) listener();
    });
  };
  const host = render();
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
  expect(activeIframe(unrelated)?.getAttribute("src")).toBe(
    "https://demo.example/en/w/small-business/inbox?threadId=latest&agentChat=closed",
  );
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

  announceReady(activeIframe(host));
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
    icon: "engagements",
    id: "engagements",
    kind: "solution",
    label: "Engagements",
    poster,
  },
];

it("shows solution posters full width and opens each solution tab in its own workspace", () => {
  vi.useFakeTimers();
  stubWideViewport(true);
  const host = render(solutionTabs);

  expect(host.querySelector("[data-solution-stage-capture=calendar]")).not.toBeNull();
  expect(frame(host).className).not.toContain("max-w-[19rem]");
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    "https://demo.example/en/w/consultants/calendar?agentChat=closed",
  );
  act(() => tabButtons(host)[1].click());
  announceReady(host.querySelectorAll<HTMLIFrameElement>("iframe")[1] ?? null);
  expect(activeIframe(host)?.getAttribute("src")).toBe(
    "https://demo.example/en/w/consultants/records/a?view=b&agentChat=closed",
  );
});
