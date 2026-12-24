import type { Root } from "react-dom/client";

import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useHeadingFocus } from "../use-heading-focus";

let container: HTMLDivElement;
let root: Root;

function Screen({ title, arrivesByItself, button }: { title: string; arrivesByItself?: boolean; button: boolean }) {
  const headingRef = useHeadingFocus({ title, arrivesByItself });
  return createElement(
    Fragment,
    null,
    createElement("h1", { ref: headingRef, tabIndex: -1 }, title),
    button ? createElement("button", { type: "button" }, "Back") : null,
  );
}

const show = (props: { title: string; arrivesByItself?: boolean; button?: boolean }) =>
  act(() => root.render(createElement(Screen, { button: true, ...props })));

const heading = () => container.querySelector("h1");
const button = () => container.querySelector("button");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  show({ title: "Drafting" });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("useHeadingFocus", () => {
  it("leaves the focus alone while the heading stays", () => {
    button()?.focus();
    show({ title: "Drafting" });

    expect(document.activeElement).toBe(button());
  });

  it("moves the focus to the heading of the next screen", () => {
    button()?.focus();
    show({ title: "Question" });

    expect(document.activeElement).toBe(heading());
  });

  it("does not take the focus from what somebody uses when the screen arrives by itself", () => {
    button()?.focus();
    show({ title: "Plan", arrivesByItself: true });

    expect(document.activeElement).toBe(button());
  });

  it("catches the focus when what had it is gone with the screen before", () => {
    button()?.focus();
    show({ title: "Plan", arrivesByItself: true, button: false });

    expect(document.activeElement).toBe(heading());
  });
});
