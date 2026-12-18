import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HomepageWorkspaceTabs } from "../homepage-workspace-tabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const labels = ["Consultants", "Agencies", "Small business", "Freelancers"];

function tabs() {
  return [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
}

function selectedLabel() {
  return container.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
}

function visiblePanel() {
  return container.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
}

function press(target: HTMLElement, key: string) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <HomepageWorkspaceTabs
        label="Workspaces"
        labels={labels}
        panels={labels.map((name) => (
          <p key={name}>{`${name} panel`}</p>
        ))}
      />,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("HomepageWorkspaceTabs", () => {
  it("links every tab to its panel and keeps only the selected tab in the tab order", () => {
    const list = container.querySelector('[role="tablist"]');
    expect(list?.getAttribute("aria-label")).toBe("Workspaces");

    for (const [index, tab] of tabs().entries()) {
      const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
      expect(tab.getAttribute("aria-selected")).toBe(String(index === 0));
      expect(tab.tabIndex).toBe(index === 0 ? 0 : -1);
    }
    expect(visiblePanel()?.textContent).toBe("Consultants panel");
  });

  it("moves to and activates the next and previous tab with the arrow keys, wrapping at the ends", () => {
    act(() => tabs()[0].focus());

    expect(press(tabs()[0], "ArrowRight").defaultPrevented).toBe(true);
    expect(selectedLabel()).toBe("Agencies");
    expect(document.activeElement).toBe(tabs()[1]);
    expect(visiblePanel()?.textContent).toBe("Agencies panel");

    press(tabs()[1], "ArrowLeft");
    press(tabs()[0], "ArrowLeft");
    expect(selectedLabel()).toBe("Freelancers");
    expect(document.activeElement).toBe(tabs()[3]);

    press(tabs()[3], "ArrowRight");
    expect(selectedLabel()).toBe("Consultants");
    expect(document.activeElement).toBe(tabs()[0]);
  });

  it("goes to the first and last tab with Home and End", () => {
    press(tabs()[0], "End");
    expect(selectedLabel()).toBe("Freelancers");
    expect(document.activeElement).toBe(tabs()[3]);
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([-1, -1, -1, 0]);

    press(tabs()[3], "Home");
    expect(selectedLabel()).toBe("Consultants");
    expect(document.activeElement).toBe(tabs()[0]);
  });

  it("leaves other keys to the browser", () => {
    const event = press(tabs()[0], "ArrowDown");

    expect(event.defaultPrevented).toBe(false);
    expect(selectedLabel()).toBe("Consultants");
  });
});
