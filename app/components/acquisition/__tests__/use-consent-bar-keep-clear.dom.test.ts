import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONSENT_KEEP_CLEAR } from "@/components/acquisition/consent-keep-clear";
import { useConsentBarKeepClear } from "../use-consent-bar-keep-clear";

const BAR_BOTTOM = 800;
const BAR_HEIGHT = 100;
const ABOVE_THE_BAR = { top: 500, bottom: 600 };
const UNDER_THE_BAR = { top: 650, bottom: 750 };

const observers: FakeResizeObserver[] = [];
let frames: FrameRequestCallback[] = [];

class FakeResizeObserver {
  readonly elements = new Set<Element>();
  constructor(readonly notify: () => void) {
    observers.push(this);
  }
  observe(element: Element) {
    this.elements.add(element);
  }
  unobserve(element: Element) {
    this.elements.delete(element);
  }
  disconnect() {
    this.elements.clear();
  }
}

function rect(area: { top: number; bottom: number }): DOMRect {
  return { ...area, height: area.bottom - area.top } as DOMRect;
}

function Bar() {
  const anchor = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const covering = useConsentBarKeepClear(true, anchor, bar, "/auth/signup");
  return createElement(
    "div",
    null,
    createElement("span", { ref: anchor, "data-anchor": "" }),
    createElement("div", { ref: bar, "data-bar": "", "data-covering": String(covering) }),
  );
}

function covering(): string | undefined {
  return document.querySelector<HTMLElement>("[data-bar]")?.dataset.covering;
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    const due = frames;
    frames = [];
    for (const frame of due) frame(0);
  });
}

function resized(element: Element) {
  for (const observer of observers) if (observer.elements.has(element)) observer.notify();
}

function signUpForm(area: { top: number; bottom: number }) {
  const card = document.createElement("section");
  const button = document.createElement("div");
  button.setAttribute(Object.keys(CONSENT_KEEP_CLEAR)[0] ?? "", "");
  const place = vi.spyOn(button, "getBoundingClientRect").mockReturnValue(rect(area));
  card.append(button);
  return { card, place };
}

let root: Root;
let main: HTMLElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => frames.push(frame));
  main = document.createElement("main");
  const container = document.createElement("div");
  document.body.append(main, container);
  root = createRoot(container);
  act(() => root.render(createElement(Bar)));
  const anchor = document.querySelector<HTMLElement>("[data-anchor]");
  const bar = document.querySelector<HTMLElement>("[data-bar]");
  if (!anchor || !bar) throw new Error("the bar did not render");
  vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue(rect({ top: BAR_BOTTOM, bottom: BAR_BOTTOM + 1 }));
  vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(BAR_HEIGHT);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  observers.length = 0;
  frames = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the room the consent bar leaves", () => {
  it("shows the bar while nothing lies under it", async () => {
    main.append(signUpForm(ABOVE_THE_BAR).card);

    await settle();

    expect(covering()).toBe("false");
  });

  it("makes way for a form that arrives after the page change", async () => {
    await settle();
    expect(covering()).toBe("false");

    main.append(signUpForm(UNDER_THE_BAR).card);
    await settle();

    expect(covering()).toBe("true");
  });

  it("makes way for every main button and every submit button without a mark of its own", async () => {
    for (const html of [
      '<a class="mk-button mk-button-primary" href="/de/auth/signup">Start</a>',
      '<form><button type="submit">Confirm</button></form>',
    ]) {
      main.innerHTML = html;
      const button = main.querySelector<HTMLElement>("a, button");
      if (!button) throw new Error("no button");
      const place = vi.spyOn(button, "getBoundingClientRect").mockReturnValue(rect(UNDER_THE_BAR));
      await settle();
      expect(covering(), html).toBe("true");

      place.mockReturnValue(rect(ABOVE_THE_BAR));
      document.dispatchEvent(new Event("scroll"));
      await settle();
      expect(covering(), html).toBe("false");
    }
  });

  it("leaves nothing behind when the bar closes", async () => {
    main.style.overflowY = "auto";
    main.append(signUpForm(UNDER_THE_BAR).card);
    await settle();
    expect(main.style.paddingBottom).not.toBe("");
    expect(observers.some((observer) => observer.elements.size > 0)).toBe(true);

    act(() => root.render(null));

    expect(main.style.paddingBottom).toBe("");
    expect(observers.every((observer) => observer.elements.size === 0)).toBe(true);
  });

  it("makes way when the form grows and pushes its button under the bar", async () => {
    const { card, place } = signUpForm(ABOVE_THE_BAR);
    main.append(card);
    await settle();
    expect(covering()).toBe("false");

    place.mockReturnValue(rect(UNDER_THE_BAR));
    resized(card);
    await settle();

    expect(covering()).toBe("true");
  });
});
