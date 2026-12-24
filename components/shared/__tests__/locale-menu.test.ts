import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/navigation-guard.context", () => ({ useNavigationGuard: () => null }));
const route = vi.hoisted(() => ({ pathname: "/pricing" }));

vi.mock("@/i18n/navigation", () => ({ usePathname: () => route.pathname }));

import { LocaleMenu } from "../locale-menu";

import { CONTENT_LOCALES, marketingLocalesForPath } from "@/i18n/locale-registry";

function markup(appMode: "cloud" | "self-hosted") {
  return renderToStaticMarkup(createElement(LocaleMenu, { appMode }));
}

describe("LocaleMenu", () => {
  it("shows emoji flags instead of loading them from flagcdn.com on a self-hosted instance", () => {
    const html = markup("self-hosted");

    expect(html).not.toContain("flagcdn.com");
    expect(html).toContain("\u{1F1E9}\u{1F1EA}");
    expect(html).toContain("\u{1F1FA}\u{1F1F8}");
  });

  it("keeps the lazy flag images on cloud and serves them from the app's own origin", () => {
    const html = markup("cloud");

    expect(html).toContain('src="/images/flags/de.svg"');
    expect(html).not.toMatch(/src="(?:https?:)?\/\//);
  });

  it("offers every content locale on every content page and never an unregistered one", () => {
    for (const pathname of ["/pricing", "/blog"]) {
      route.pathname = pathname;
      const html = markup("cloud");
      for (const locale of CONTENT_LOCALES) expect(html, `${pathname} ${locale}`).toContain(`hrefLang="${locale}"`);
      expect(html, pathname).not.toContain('hrefLang="ja"');
    }
    route.pathname = "/pricing";
  });

  it("offers only the languages a page exists in, and shows no menu on a page in one language", () => {
    route.pathname = "/blog/crm-with-linkedin-and-email";
    const offered = [...markup("cloud").matchAll(/hrefLang="([a-z]+)"/g)].map(([, locale]) => locale);
    expect(offered).toEqual([...marketingLocalesForPath(route.pathname)]);
    expect(offered.length).toBeLessThan(CONTENT_LOCALES.length);

    route.pathname = "/lp/crm-system";
    expect(markup("cloud")).toBe("");
    route.pathname = "/pricing";
  });

  it("marks each name with the language it is written in, so that a screen reader reads it out correctly", () => {
    const html = markup("cloud");
    for (const locale of CONTENT_LOCALES) expect(html).toContain(`hrefLang="${locale}" lang="${locale}"`);
  });
});
