import type { Root } from "react-dom/client";

import { Suspense, act, useSyncExternalStore } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ mobile: false }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-is-mobile", () => ({
  useIsMobile: () =>
    useSyncExternalStore(
      () => () => undefined,
      () => state.mobile,
      () => false,
    ),
}));

import { SidebarMenuButton, SidebarProvider, SidebarTrigger } from "../sidebar";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let root: Root | undefined;

function mount({ defaultOpen = true }: { defaultOpen?: boolean } = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <SidebarProvider defaultOpen={defaultOpen}>
        <SidebarTrigger />

        <SidebarMenuButton asChild isActive>
          <a href="#contacts">Contacts</a>
        </SidebarMenuButton>

        <SidebarMenuButton asChild>
          <a href="#deals">Deals</a>
        </SidebarMenuButton>
      </SidebarProvider>,
    );
  });
}

function trigger() {
  return document.querySelector<HTMLElement>('[data-slot="sidebar-trigger"]');
}

beforeEach(() => {
  state.mobile = false;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

describe("Sidebar", () => {
  it("names the open page, and only that one", () => {
    mount();

    expect(document.querySelector('[href="#contacts"]')?.getAttribute("aria-current")).toBe("page");
    expect(document.querySelector('[href="#deals"]')?.hasAttribute("aria-current")).toBe(false);
  });

  it("says on its button whether it is open", () => {
    mount({ defaultOpen: false });
    expect(trigger()?.getAttribute("aria-expanded")).toBe("false");

    act(() => trigger()?.click());
    expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
  });

  it("says on a phone whether the drawer is open, not the hidden column", () => {
    state.mobile = true;
    mount({ defaultOpen: true });
    expect(trigger()?.getAttribute("aria-expanded")).toBe("false");

    act(() => trigger()?.click());
    expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
  });

  it("does not build a page again that has arrived but is not shown yet when the window is narrower than assumed", () => {
    const shell = (
      <SidebarProvider>
        <SidebarTrigger />

        <main>
          <Suspense fallback={<p>Loading</p>}>
            <p>Page</p>
          </Suspense>
        </main>
      </SidebarProvider>
    );
    const host = document.createElement("div");
    const arrived = '<!--$~--><template id="B:0"></template><p>Loading</p><!--/$-->';
    host.innerHTML = renderToString(shell).replace("<!--$--><p>Page</p><!--/$-->", arrived);
    document.body.append(host);
    expect(host.innerHTML).toContain(arrived);

    state.mobile = true;
    act(() => {
      root = hydrateRoot(host, shell);
    });

    expect(trigger()?.getAttribute("aria-expanded")).toBe("false");
    expect(host.innerHTML).toContain(arrived);
  });
});
