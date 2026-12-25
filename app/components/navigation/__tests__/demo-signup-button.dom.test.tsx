import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

import { SidebarProvider } from "@/components/ui/sidebar";

import { DemoSignupButton } from "../demo-signup-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const link = () => {
  const found = container.querySelector<HTMLAnchorElement>("[data-demo-signup]");
  if (!found) throw new Error("The button is missing");
  return found;
};
const hintsShown = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')]
    .filter(({ hidden }) => !hidden)
    .map(({ firstChild }) => firstChild?.textContent);
const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
const show = ({ menuOpen }: { menuOpen: boolean }) =>
  act(() =>
    root.render(
      <SidebarProvider defaultOpen={menuOpen}>
        <DemoSignupButton />
      </SidebarProvider>,
    ),
  );

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("demo sign-up button", () => {
  it("says above the button that nothing is saved in the shared demo", () => {
    show({ menuOpen: true });

    expect(container.textContent).toBe("DemoSignup.noteDemoSignup.cta");
    expect(link().getAttribute("href")).toContain("customermates.com");
  });

  it.each([
    { menuOpen: false, hints: ["DemoSignup.cta"] },
    { menuOpen: true, hints: [] },
  ])("says beside its arrow where it leads, only in the folded menu: $hints", async ({ menuOpen, hints }) => {
    show({ menuOpen });
    vi.spyOn(link(), "matches").mockReturnValue(true);
    act(() => link().focus());
    for (let frame = 0; frame < 3; frame += 1) await nextFrame();

    expect(document.querySelector('[data-slot="tooltip-content"]')).not.toBeNull();
    expect(hintsShown()).toEqual(hints);
  });
});
