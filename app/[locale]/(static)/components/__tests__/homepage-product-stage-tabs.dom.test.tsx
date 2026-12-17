import type { ProductStageTab } from "../solution-stage-tab";
import type * as ReactDOM from "react-dom";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof ReactDOM>()),
  preconnect: vi.fn(),
}));
vi.mock("../homepage-motion", () => ({
  useHomepageMotion: () => ({ ref: { current: null }, isInView: true, shouldAnimate: false, shouldReduceMotion: true }),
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

import { HomepageProductStage } from "../homepage-product-stage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PHONE_MEDIA = "(max-width: 39.99rem)";

const image = { height: 1000, src: "/captures/solutions/stage/light/stage.webp", width: 1600 };
const poster = { dark: image, light: image };

function solutionTab(id: "dashboard" | "engagements" | "knowledge" | "agents", phone: boolean): ProductStageTab {
  return {
    alt: `${id}, using demo data`,
    caption: `${id} caption`,
    demoPath: `/en/w/consultants/${id}`,
    icon: id,
    id,
    kind: "solution",
    label: id,
    phonePoster: phone ? poster : undefined,
    poster,
  };
}

// The knowledge and agents tabs have no phone poster, so their buttons are hidden below the sm breakpoint.
const tabs = [
  solutionTab("dashboard", true),
  solutionTab("knowledge", false),
  solutionTab("engagements", true),
  solutionTab("agents", false),
];

let phone = true;
const listeners = new Set<() => void>();
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;

beforeEach(() => {
  phone = true;
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === PHONE_MEDIA && phone;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  listeners.clear();
  vi.unstubAllGlobals();
});

function render() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      createElement(HomepageProductStage, {
        demoBaseUrl: "https://demo.example",
        demoLocale: "en",
        embed: false,
        label: "Product areas",
        live: { prompt: "Try it live" },
        locale: "en",
        tabs,
      }),
    ),
  );
}

function tabButtons() {
  return [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
}

function tab(id: string) {
  const button = host.querySelector<HTMLButtonElement>(`[data-homepage-stage-tab="${id}"]`);
  if (!button) throw new Error(`tab ${id} missing`);
  return button;
}

function selected() {
  return host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-homepage-stage-tab");
}

function focusable() {
  return tabButtons()
    .filter((button) => button.tabIndex === 0)
    .map((button) => button.getAttribute("data-homepage-stage-tab"));
}

function press(target: HTMLElement, key: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
  });
}

function resize(toPhone: boolean) {
  phone = toPhone;
  act(() => {
    for (const listener of listeners) listener();
  });
}

describe("HomepageProductStage tabs at phone width", () => {
  it("hides tabs without a phone poster", () => {
    render();

    expect(tabButtons().map((button) => button.className.includes("max-sm:hidden"))).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });

  it("moves with the arrow keys among the visible tabs only and wraps at the ends", () => {
    render();

    press(tab("dashboard"), "ArrowRight");
    expect(selected()).toBe("engagements");
    expect(document.activeElement).toBe(tab("engagements"));

    press(tab("engagements"), "ArrowRight");
    expect(selected()).toBe("dashboard");
    expect(document.activeElement).toBe(tab("dashboard"));

    press(tab("dashboard"), "ArrowLeft");
    expect(selected()).toBe("engagements");

    press(tab("engagements"), "ArrowLeft");
    expect(selected()).toBe("dashboard");
  });

  it("goes to the first and last visible tab with Home and End", () => {
    render();

    press(tab("dashboard"), "End");
    expect(selected()).toBe("engagements");
    expect(document.activeElement).toBe(tab("engagements"));
    expect(focusable()).toEqual(["engagements"]);

    press(tab("engagements"), "Home");
    expect(selected()).toBe("dashboard");
    expect(document.activeElement).toBe(tab("dashboard"));
  });

  it("moves among every tab on a wider viewport", () => {
    phone = false;
    render();

    press(tab("dashboard"), "ArrowRight");
    expect(selected()).toBe("knowledge");

    press(tab("knowledge"), "End");
    expect(selected()).toBe("agents");
  });

  it("selects and keeps a visible tab focusable when the selected tab is hidden by a resize", () => {
    phone = false;
    render();

    act(() => tab("knowledge").click());
    expect(selected()).toBe("knowledge");

    resize(true);

    expect(selected()).toBe("engagements");
    expect(focusable()).toEqual(["engagements"]);

    resize(false);

    expect(selected()).toBe("engagements");
    expect(focusable()).toEqual(["engagements"]);
  });
});
