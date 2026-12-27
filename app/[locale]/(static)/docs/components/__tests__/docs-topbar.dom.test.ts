import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { AppMode } from "@/core/config/environment";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pathname: "" }));

vi.mock("next/navigation", () => ({ usePathname: () => state.pathname }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children),
}));
vi.mock("@/app/components/public-navigation/header-trial-link", () => ({
  HeaderTrialLink: () => createElement("a", { "data-header-trial": "" }),
}));
vi.mock("@/app/components/shell-header", () => ({
  ShellHeader: ({ actions, children }: { actions: ReactNode; children: ReactNode }) =>
    createElement("header", null, children, actions),
}));
vi.mock("@/components/shared/locale-menu", () => ({ LocaleMenu: () => null }));
vi.mock("@/components/shared/theme-switcher", () => ({ ThemeSwitcher: () => null }));

import { DocsTopBar } from "../docs-topbar";

import { SESSION_HINT_COOKIE_NAME } from "@/features/auth/session-hint";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(appMode: AppMode = "cloud") {
  act(() => root.render(createElement(DocsTopBar, { appMode })));
}

function docsRoot() {
  return container.querySelector('a[href="/docs"]')?.closest("li");
}

beforeEach(() => {
  state.pathname = "/en/docs/quickstart";
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.cookie = `${SESSION_HINT_COOKIE_NAME}=; Path=/; Max-Age=0`;
});

describe("DocsTopBar", () => {
  it("offers the trial on Cloud to visitors without a session", () => {
    render();
    expect(container.querySelector("[data-header-trial]")).not.toBeNull();

    render("self-hosted");
    expect(container.querySelector("[data-header-trial]")).toBeNull();
  });

  it("offers signed-in customers no trial, also when they open the docs from inside the app", () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    render();

    expect(document.documentElement.hasAttribute("data-session-hint")).toBe(false);
    expect(container.querySelector("[data-header-trial]")).toBeNull();
  });

  it("leaves the room on phones and tablets to the page title and keeps the start page's own name", () => {
    render();
    expect(docsRoot()?.className).toContain("max-lg:hidden");
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe("DocsSidebar.quickstart");

    state.pathname = "/en/docs";
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(docsRoot()?.className).not.toContain("max-lg:hidden");
  });

  it("leaves a page's own name out on the narrowest phones, but never the name of the start page", () => {
    render();
    expect(container.querySelector("nav")?.hasAttribute("data-narrow-hidden")).toBe(true);

    state.pathname = "/en/docs";
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(container.querySelector("nav")?.hasAttribute("data-narrow-hidden")).toBe(false);
  });
});
