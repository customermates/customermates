import { afterEach, describe, expect, it } from "vitest";

import { focusLost, lateFocus, writesElsewhere } from "../late-focus";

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

describe("a focus on the window around the target", () => {
  it.each([
    ["a sheet", (element: HTMLElement) => (element.dataset.overlaySurface = "sheet")],
    ["a popover", (element: HTMLElement) => (element.dataset.slot = "popover-content")],
  ])("counts as lost in %s", (_label, mark) => {
    const around = document.createElement("div");
    around.tabIndex = -1;
    mark(around);
    const target = document.createElement("input");
    around.append(target);
    document.body.append(around);
    around.focus();

    expect(focusLost(target)).toBe(true);
    expect(focusLost(field())).toBe(false);
  });
});

describe("writing elsewhere", () => {
  it("is a field with the cursor outside the container", () => {
    const form = document.createElement("form");
    const inside = document.createElement("input");
    form.append(inside);
    document.body.append(form);
    expect(writesElsewhere(form)).toBe(false);

    field().focus();
    expect(writesElsewhere(form)).toBe(true);
    expect(writesElsewhere()).toBe(true);

    inside.focus();
    expect(writesElsewhere(form)).toBe(false);
    expect(writesElsewhere()).toBe(true);
  });

  it("is no button and no field of a window that is closing", () => {
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    expect(writesElsewhere()).toBe(false);

    const closing = document.createElement("div");
    closing.dataset.state = "closed";
    const target = document.createElement("input");
    closing.append(target);
    document.body.append(closing);
    target.focus();
    expect(writesElsewhere()).toBe(false);
  });
});
