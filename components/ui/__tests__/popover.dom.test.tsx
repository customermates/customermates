import type { ComponentProps } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { focusOverlaySearch } from "../overlay-focus-target";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";

let host: HTMLDivElement;
let root: Root;

function stubPointer(touch: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: touch && query.startsWith("not all"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  stubPointer(false);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function opener() {
  const button = document.getElementById("opener");
  if (!button) throw new Error("The button is missing");
  return button;
}

function content() {
  return document.querySelector<HTMLElement>('[data-slot="popover-content"]');
}

async function settle(run: () => void) {
  await act(async () => {
    run();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function open(onOpenAutoFocus?: ComponentProps<typeof PopoverContent>["onOpenAutoFocus"]) {
  act(() =>
    root.render(
      <Popover>
        <PopoverTrigger id="opener">Notifications</PopoverTrigger>

        <PopoverContent {...(onOpenAutoFocus && { onOpenAutoFocus })}>
          <a href="#first">First entry</a>

          <input aria-label="Search" />
        </PopoverContent>
      </Popover>,
    ),
  );
  opener().focus();
  await settle(() => opener().click());
}

describe("PopoverContent", () => {
  it("takes the focus when it opens", async () => {
    await open();

    expect(content()).not.toBeNull();
    expect(document.activeElement).toBe(content());
  });

  it("gives the focus back to its button on Escape", async () => {
    await open();
    await settle(() =>
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );

    expect(content()).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it("leaves the first focus to a caller that chooses it", async () => {
    await open((event) => (event.currentTarget as HTMLElement).querySelector("input")?.focus());

    expect(document.activeElement).toBe(document.querySelector("input"));
  });

  it("leaves the focus where it is when the caller stops it", async () => {
    await open((event) => event.preventDefault());

    expect(content()).not.toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it("starts in the search when there is a keyboard", async () => {
    await open(focusOverlaySearch);

    expect(document.activeElement).toBe(document.querySelector("input"));
  });

  it("starts on the popover itself on a phone, so that no keyboard covers the list", async () => {
    stubPointer(true);
    await open(focusOverlaySearch);

    expect(document.activeElement).toBe(content());
  });
});
