import type { ComponentProps, ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

function render(props: ComponentProps<typeof DocsTopBar>) {
  return renderToStaticMarkup(createElement(DocsTopBar, props));
}

beforeEach(() => {
  state.pathname = "/en/docs/quickstart";
});

describe("DocsTopBar", () => {
  it("offers the trial on Cloud, and only to visitors who are not signed in", () => {
    expect(render({ accountState: "unauthenticated", appMode: "cloud" })).toContain("data-header-trial");
    expect(render({ accountState: "allowed", appMode: "cloud" })).not.toContain("data-header-trial");
    expect(render({ accountState: "unauthenticated", appMode: "self-hosted" })).not.toContain("data-header-trial");
  });

  it("leaves the room on phones and tablets to the page title and keeps the start page's own name", () => {
    const docsRoot = /<li class="([^"]*)"[^>]*><a[^>]*>DocsSidebar\.introduction<\/a>/u;
    const page = render({ accountState: "unauthenticated", appMode: "cloud" });

    expect(docsRoot.exec(page)?.[1]).toContain("max-lg:hidden");
    expect(page).toMatch(/aria-current="page"[^>]*>DocsSidebar\.quickstart</u);

    state.pathname = "/en/docs";
    expect(docsRoot.exec(render({ accountState: "unauthenticated", appMode: "cloud" }))?.[1]).not.toContain(
      "max-lg:hidden",
    );
  });
});
