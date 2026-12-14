import { describe, expect, it } from "vitest";

import {
  LEMON_SQUEEZY_AFFILIATE_SCRIPT_SRC,
  hasLemonSqueezyReferral,
  loadLemonSqueezyAffiliateOnReferral,
} from "../lemon-squeezy-affiliate";

type Listener = () => void;

function stubPage({ readyState = "complete", search = "" } = {}) {
  const listeners = new Map<string, Set<Listener>>();
  const idle: Listener[] = [];
  const timers: Listener[] = [];
  const appended: Array<{ async: boolean; src: string }> = [];

  const win = {
    addEventListener: (type: string, listener: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(listener);
    },
    cancelIdleCallback: () => undefined,
    location: { search },
    removeEventListener: (type: string, listener: Listener) => listeners.get(type)?.delete(listener),
    requestIdleCallback: (callback: Listener) => idle.push(callback),
    setTimeout: (callback: Listener) => timers.push(callback),
  } as unknown as Window;

  const doc = {
    body: { appendChild: (script: { async: boolean; src: string }) => appended.push(script) },
    createElement: () => ({ async: false, src: "" }),
    querySelector: () => (appended.length > 0 ? {} : null),
    readyState,
  } as unknown as Document;

  const settle = () => {
    for (const type of ["pointerdown", "keydown", "touchstart", "scroll", "load"])
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    for (const callback of idle.splice(0)) callback();
    for (const callback of timers.splice(0)) callback();
  };

  return { appended, doc, settle, win };
}

describe("Lemon Squeezy affiliate script", () => {
  it("recognises the referral parameter on the landing URL", () => {
    expect(hasLemonSqueezyReferral("?aff=abc123")).toBe(true);
    expect(hasLemonSqueezyReferral("?utm_source=newsletter&aff=abc123")).toBe(true);
    expect(hasLemonSqueezyReferral("?utm_source=newsletter")).toBe(false);
    expect(hasLemonSqueezyReferral("?ref=abc123")).toBe(false);
    expect(hasLemonSqueezyReferral("")).toBe(false);
  });

  it("loads at once when the visitor lands through an affiliate link, before any client navigation can drop the code", () => {
    const page = stubPage({ search: "?aff=abc123" });

    loadLemonSqueezyAffiliateOnReferral(page.win, page.doc);

    expect(page.appended).toEqual([{ async: true, src: LEMON_SQUEEZY_AFFILIATE_SCRIPT_SRC }]);
    expect(page.win).toHaveProperty("lemonSqueezyAffiliateConfig", { store: "customermates" });
  });

  it.each(["", "?utm_source=newsletter", "?ref=abc123"])(
    "requests nothing from Lemon Squeezy on a visit without the referral parameter (%j), even after interaction and idle time",
    (search) => {
      const page = stubPage({ readyState: "interactive", search });

      loadLemonSqueezyAffiliateOnReferral(page.win, page.doc);
      page.settle();

      expect(page.appended).toHaveLength(0);
      expect(page.win).not.toHaveProperty("lemonSqueezyAffiliateConfig");
    },
  );

  it("adds the script only once when the layout mounts again on the same visit", () => {
    const page = stubPage({ search: "?aff=abc123" });

    loadLemonSqueezyAffiliateOnReferral(page.win, page.doc);
    loadLemonSqueezyAffiliateOnReferral(page.win, page.doc);
    page.settle();

    expect(page.appended).toHaveLength(1);
  });
});
