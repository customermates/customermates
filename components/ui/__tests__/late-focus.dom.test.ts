import { afterEach, describe, expect, it } from "vitest";

import { focusLost, lateFocus } from "../late-focus";

function field() {
  const element = document.createElement("input");
  document.body.append(element);
  return element;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

afterEach(() => {
  document.body.replaceChildren();
});

describe("late focus", () => {
  it("moves the focus while it is still where it was", async () => {
    const [start, target] = [field(), field()];
    start.focus();
    const moveFocus = lateFocus();

    moveFocus(() => target);
    await nextFrame();

    expect(document.activeElement).toBe(target);
  });

  it("moves the focus once the element that had it is gone", async () => {
    const [start, target] = [field(), field()];
    start.focus();
    const moveFocus = lateFocus();
    start.remove();
    expect(focusLost()).toBe(true);

    moveFocus(() => target);
    await nextFrame();

    expect(document.activeElement).toBe(target);
  });

  it("leaves somebody alone who has gone on to another field", async () => {
    const [start, target, elsewhere] = [field(), field(), field()];
    start.focus();
    const moveFocus = lateFocus();

    moveFocus(() => target);
    elsewhere.focus();
    await nextFrame();

    expect(document.activeElement).toBe(elsewhere);
  });

  it("leaves somebody alone who has opened an overlay meanwhile", async () => {
    const [start, target] = [field(), field()];
    start.focus();
    const moveFocus = lateFocus();
    const overlay = document.createElement("div");
    overlay.dataset.overlaySurface = "sheet";
    overlay.tabIndex = -1;
    document.body.append(overlay);
    overlay.focus();

    moveFocus(() => target);
    await nextFrame();

    expect(document.activeElement).toBe(overlay);
  });

  it("does nothing when there is no place to move to", async () => {
    const start = field();
    start.focus();

    lateFocus()(() => null);
    await nextFrame();

    expect(document.activeElement).toBe(start);
  });
});
