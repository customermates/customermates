import type { AnchorHTMLAttributes, ReactNode } from "react";
import type * as PublicNavbarModelModule from "../public-navbar-model";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

type PublicNavbarModel = typeof PublicNavbarModelModule;

const navigation = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: { count?: number }) =>
    values?.count === undefined ? key : `${key}:${values.count}`,
}));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => navigation.pathname }));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({
    appearance: _appearance,
    children,
    external: _external,
    onNavigate: _onNavigate,
    prefetch: _prefetch,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    appearance?: string;
    children?: ReactNode;
    external?: boolean;
    onNavigate?: () => void;
    prefetch?: boolean;
  }) => createElement("a", props, children),
}));
vi.mock("@/components/shared/themed-image", () => ({ ThemedImage: () => createElement("img") }));
vi.mock("@/components/shared/locale-menu", () => ({
  LocaleMenu: () => createElement("span", { "data-locale-menu": "" }),
}));
vi.mock("@/components/shared/theme-switcher", () => ({
  ThemeSwitcher: () => createElement("span", { "data-theme-switcher": "" }),
}));
vi.mock("../public-navbar-menu", () => ({
  isPrimaryPublicNavLink: () => false,
  PublicNavbarMenu: () => null,
}));
vi.mock("../public-navbar-account-menu", () => ({ PublicNavbarAccountMenu: () => null }));
vi.mock("../public-navbar-sign-out-button", () => ({ PublicNavbarSignOutButton: () => null }));
vi.mock("../public-navbar-model", async (importOriginal) => ({
  ...(await importOriginal<PublicNavbarModel>()),
  resolvePublicNavGroups: () => [],
}));

import { PublicNavbar } from "../public-navbar";

function render(githubStars?: number | null, pathname = "/") {
  navigation.pathname = pathname;
  return renderToStaticMarkup(
    createElement(PublicNavbar, {
      accountState: "unauthenticated",
      appMode: "cloud",
      githubStars,
      hasValidSession: false,
    }),
  );
}

function desktopRight(html: string): string {
  const start = html.indexOf("justify-self-end");
  return html.slice(start, html.indexOf("xl:hidden", start));
}

describe("PublicNavbar", () => {
  it("puts the GitHub icon after language and theme, then Login and the trial, without dividers", () => {
    const right = desktopRight(render(1234));
    const order = [
      "data-locale-menu",
      "data-theme-switcher",
      "data-public-nav-github",
      "Common.actions.signIn",
      "data-public-nav-trial",
    ].map((marker) => right.indexOf(marker));

    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(right).toContain('aria-label="NavigationBar.public.githubStars:1234"');
    expect(right).toContain('href="https://github.com/customermates/customermates"');
    expect(right).not.toContain("data-public-nav-divider");
    expect(right).not.toContain("tabular-nums");
  });

  it("offers the trial beside the menu button on phones and tablets, with a short label on phones", () => {
    const html = render(1234);
    const compactRow = html.slice(html.indexOf("xl:hidden"));
    const trial = compactRow.slice(compactRow.indexOf("data-header-trial"));

    expect(compactRow.indexOf("data-header-trial")).toBeGreaterThan(-1);
    expect(compactRow.indexOf("data-header-trial")).toBeLessThan(compactRow.indexOf("NavigationBar.public.menu"));
    expect(trial.slice(0, trial.indexOf("</a>"))).toMatch(
      /href="\/auth\/signup".*sm:hidden">Common\.actions\.startTrialShort<.*max-sm:hidden">Common\.actions\.startTrial</,
    );
  });

  it.each(["/auth/signup", "/auth/verify-email"])(
    "offers Login but no second trial to somebody who is signing up on %s",
    (pathname) => {
      const html = render(1234, pathname);

      expect(html).toContain("Common.actions.signIn");
      expect(html).not.toContain("data-public-nav-trial");
      expect(html).not.toContain("data-header-trial");
    },
  );

  it("labels the GitHub icon without a count when the star count is unavailable", () => {
    const right = desktopRight(render(null));

    expect(right).toContain("data-public-nav-github");
    expect(right).toContain('aria-label="NavigationBar.public.github"');
  });
});
