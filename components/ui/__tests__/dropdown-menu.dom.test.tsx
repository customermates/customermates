import type { ComponentProps } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../dropdown-menu";

let container: HTMLDivElement;
let root: Root;

function render(menu: ComponentProps<typeof DropdownMenu> = {}, trigger: ComponentProps<"button"> = {}) {
  act(() =>
    root.render(
      <DropdownMenu {...menu}>
        <DropdownMenuTrigger asChild>
          <button type="button" {...trigger}>
            Stage
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent>
          <DropdownMenuItem>Won</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    ),
  );
}

function press(type: "pointerdown" | "pointercancel" | "click", pointerType: "touch" | "pen" | "mouse") {
  act(() => {
    container
      .querySelector("button")
      ?.dispatchEvent(
        Object.assign(new MouseEvent(type, { button: 0, bubbles: true, cancelable: true }), { pointerType }),
      );
  });
}

function tap(pointerType: "touch" | "pen" = "touch") {
  press("pointerdown", pointerType);
  press("click", pointerType);
}

const isOpen = () => document.querySelector('[role="menu"]') !== null;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("DropdownMenu", () => {
  it.each(["touch", "pen"] as const)("opens with a tap and not when a %s lands on the trigger", (pointerType) => {
    render();
    press("pointerdown", pointerType);
    expect(isOpen()).toBe(false);
    press("click", pointerType);
    expect(isOpen()).toBe(true);
  });

  it.each([
    ["touch", true],
    ["touch", false],
    ["pen", false],
  ] as const)("closes with a second tap (%s, modal: %s)", async (pointerType, modal) => {
    render({ modal });
    tap(pointerType);
    expect(isOpen()).toBe(true);
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    tap(pointerType);
    expect(isOpen()).toBe(false);
  });

  it("stays closed when the finger moves on to scroll", () => {
    render();
    press("pointerdown", "touch");
    press("pointercancel", "touch");
    expect(isOpen()).toBe(false);
    act(() => container.querySelector("button")?.click());
    expect(isOpen()).toBe(false);
  });

  it("opens as soon as the mouse button goes down", () => {
    render();
    press("pointerdown", "mouse");
    expect(isOpen()).toBe(true);
    press("click", "mouse");
    expect(isOpen()).toBe(true);
  });

  it("leaves a tap alone that the trigger uses for something else", () => {
    render({}, { onPointerDown: (event) => event.preventDefault() });
    tap();
    expect(isOpen()).toBe(false);
  });

  it("asks the owner of a controlled menu", () => {
    const onOpenChange = vi.fn();
    render({ open: false, onOpenChange });
    press("pointerdown", "touch");
    expect(onOpenChange).not.toHaveBeenCalled();
    press("click", "touch");
    expect(onOpenChange.mock.calls).toEqual([[true]]);
    expect(isOpen()).toBe(false);
  });
});
