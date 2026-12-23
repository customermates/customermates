import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { highlightFocusTarget } from "../focus-target";

describe("highlightFocusTarget", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    document.body.innerHTML = '<li data-focus-target="field:upper"></li>';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  it("keeps a repeated highlight for its full duration", () => {
    const element = document.querySelector("li");
    highlightFocusTarget({ kind: "field", id: "upper" });
    vi.advanceTimersByTime(2000);
    highlightFocusTarget({ kind: "field", id: "upper" });
    vi.advanceTimersByTime(1000);
    expect(element?.hasAttribute("data-focus-highlight")).toBe(true);
    vi.advanceTimersByTime(1400);
    expect(element?.hasAttribute("data-focus-highlight")).toBe(false);
  });

  it("marks the menu that holds a control on a phone", () => {
    document.body.innerHTML = '<button data-menu-anchors="automations-ask-ai automations-display-options"></button>';
    highlightFocusTarget({ kind: "control", id: "automations-display-options" });
    expect(document.querySelector("button")?.hasAttribute("data-focus-highlight")).toBe(true);
  });

  it("moves the mark to the menu that takes up the marked control", () => {
    document.body.innerHTML = '<button id="automations-display-options"></button>';
    highlightFocusTarget({ kind: "control", id: "automations-display-options" });
    vi.advanceTimersByTime(600);
    document.body.innerHTML = '<button data-menu-anchors="automations-ask-ai automations-display-options"></button>';
    vi.advanceTimersByTime(120);
    const menu = document.querySelector("button");
    expect(menu?.hasAttribute("data-focus-highlight")).toBe(true);
    vi.advanceTimersByTime(2400);
    expect(menu?.hasAttribute("data-focus-highlight")).toBe(false);
    vi.advanceTimersByTime(6000);
    expect(menu?.hasAttribute("data-focus-highlight")).toBe(false);
  });

  it("leaves the same control of the next page alone", () => {
    document.body.innerHTML = '<button id="records-display-options"></button>';
    highlightFocusTarget({ kind: "control", id: "records-display-options" });
    window.history.replaceState(null, "", "/records/deals");
    document.body.innerHTML = '<button id="records-display-options"></button>';
    vi.advanceTimersByTime(600);
    expect(document.querySelector("button")?.hasAttribute("data-focus-highlight")).toBe(false);
  });

  it("gives up on a control that is replaced again and again", () => {
    const replace = () => {
      document.body.innerHTML = '<button id="records-display-options"></button>';
    };
    replace();
    highlightFocusTarget({ kind: "control", id: "records-display-options" });
    for (let second = 0; second < 7; second += 1) {
      vi.advanceTimersByTime(1000);
      replace();
    }
    vi.advanceTimersByTime(600);
    expect(document.querySelector("button")?.hasAttribute("data-focus-highlight")).toBe(false);
  });
});
