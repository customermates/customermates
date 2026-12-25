import type { ComponentProps } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ mobile: true }));

vi.mock("next/navigation", () => ({ usePathname: () => "/en/docs/quickstart" }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-is-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/components/shared/themed-image", () => ({ ThemedImage: () => null }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, href, onClick, ...props }: ComponentProps<"a">) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
    >
      {children}
    </a>
  ),
}));

import { DocsSidebar } from "../docs-sidebar";

import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let root: Root;

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <SidebarProvider>
        <DocsSidebar />

        <SidebarTrigger />
      </SidebarProvider>,
    ),
  );
}

const click = (element: HTMLElement | null) => act(() => element?.click());
const openList = () => click(document.querySelector('[data-slot="sidebar-trigger"]'));
const linksInDrawer = () => [...document.querySelectorAll<HTMLAnchorElement>('[data-mobile="true"] a')];

beforeEach(() => {
  state.mobile = true;
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("DocsSidebar", () => {
  it("closes on a phone with whatever the reader chooses, so that it does not cover the page", () => {
    mount();
    openList();
    const targets = linksInDrawer().map((link) => link.getAttribute("href"));
    expect(targets).toEqual(expect.arrayContaining(["/", "/docs", "/docs/quickstart", "/docs/mcp"]));

    for (const [index, target] of targets.entries()) {
      if (linksInDrawer().length === 0) openList();
      click(linksInDrawer()[index]);
      expect(linksInDrawer(), `${target}`).toHaveLength(0);
    }
  });

  it("stays beside the page on a computer", () => {
    state.mobile = false;
    mount();

    click(document.querySelector('aside a[href="/docs/mcp"]'));
    expect(document.querySelector("aside")?.getAttribute("data-state")).toBe("expanded");
  });
});
