import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const routeState = vi.hoisted(() => ({ locale: "en", pathname: "/dashboard" }));

vi.mock("next-intl", () => ({
  useLocale: () => routeState.locale,
}));

vi.mock("@/i18n/navigation", async () => {
  const { createElement } = await import("react");

  return {
    IntlLink: ({ children, href }: { children?: React.ReactNode; href: string }) =>
      createElement("span", { "data-href": href, "data-intl-link": "true" }, children),
    usePathname: () => routeState.pathname,
  };
});

import {
  AppLink,
  contentHrefForLocale,
  fallbackLanguageOfContentHref,
  protectedHrefFromContent,
  staticFileHref,
} from "../app-link";

import { CONTENT_LOCALES, isAppLocale, isRoutingLocale } from "@/i18n/locale-registry";

const APP_ONLY_LOCALE = "ja";

describe("contentHrefForLocale", () => {
  it("forces a document navigation to the default content locale from an app-only locale", () => {
    expect(contentHrefForLocale("/pricing", APP_ONLY_LOCALE)).toBe("/en/pricing");
    expect(contentHrefForLocale("/docs?tab=api#oauth", APP_ONLY_LOCALE)).toBe("/en/docs?tab=api#oauth");
    expect(contentHrefForLocale("/fr/blog", APP_ONLY_LOCALE)).toBe("/fr/blog");
    expect(contentHrefForLocale("/blog", APP_ONLY_LOCALE)).toBe("/en/blog");
    expect(contentHrefForLocale("/de/terms", APP_ONLY_LOCALE)).toBe("/de/terms");
    expect(contentHrefForLocale("/contact", APP_ONLY_LOCALE)).toBe("/en/contact");
  });

  it("keeps every registered locale on the client router, because each one publishes content", () => {
    expect(isRoutingLocale(APP_ONLY_LOCALE)).toBe(false);
    expect(isAppLocale(APP_ONLY_LOCALE)).toBe(false);
    for (const locale of CONTENT_LOCALES) {
      expect(contentHrefForLocale("/pricing", locale), locale).toBeNull();
      expect(contentHrefForLocale("/docs?tab=api#oauth", locale), locale).toBeNull();
      expect(contentHrefForLocale("/en/pricing", locale), locale).toBe(locale === "en" ? null : "/en/pricing");
      expect(fallbackLanguageOfContentHref("/docs/app-records", locale), locale).toBeNull();
    }
  });

  it("keeps French, a full content locale, on every content page", () => {
    expect(contentHrefForLocale("/pricing", "fr")).toBeNull();
    expect(contentHrefForLocale("/features/pipeline", "fr")).toBeNull();
    expect(contentHrefForLocale("/fr/pricing", APP_ONLY_LOCALE)).toBe("/fr/pricing");
    expect(contentHrefForLocale("/docs/app-records", "fr")).toBeNull();
    expect(contentHrefForLocale("/privacy", "fr")).toBeNull();
    expect(contentHrefForLocale("/contact", "fr")).toBeNull();
    expect(contentHrefForLocale("/for/consultants", "fr")).toBeNull();
    expect(contentHrefForLocale("/fr/blog", "de")).toBe("/fr/blog");
    expect(contentHrefForLocale("/pricing", "it")).toBeNull();
    expect(contentHrefForLocale("/docs/app-records", "it")).toBeNull();
  });

  it("links the English article from a language it is not published in", () => {
    const path = "/blog/crm-with-linkedin-and-email";
    expect(contentHrefForLocale(path, "fr")).toBe(`/en${path}`);
    expect(contentHrefForLocale(`/fr${path}`, "fr")).toBe(`/en${path}`);
    expect(contentHrefForLocale(path, "de")).toBeNull();
    expect(contentHrefForLocale(path, "en")).toBeNull();
    expect(fallbackLanguageOfContentHref(path, "fr")).toBe("en");
    expect(fallbackLanguageOfContentHref(path, "de")).toBeNull();
    expect(fallbackLanguageOfContentHref("/en/pricing", "fr")).toBeNull();

    routeState.locale = "fr";
    routeState.pathname = "/blog";
    const markup = renderToStaticMarkup(createElement(AppLink, { href: path }, "Comparaison"));
    expect(markup).toContain('hrefLang="en"');
    expect(markup).toContain('lang="en">en</span>');
  });

  it("sends an app-only locale to the default content locale without a partial-locale language mark", () => {
    routeState.locale = APP_ONLY_LOCALE;
    routeState.pathname = "/pricing";
    const fallback = renderToStaticMarkup(createElement(AppLink, { href: "/docs/app-records" }, "Fiches"));
    expect(fallback).toContain('href="/en/docs/app-records"');
    expect(fallback).not.toContain("hrefLang");
    expect(fallbackLanguageOfContentHref("/docs/app-records", APP_ONLY_LOCALE)).toBeNull();
    expect(fallbackLanguageOfContentHref("/docs/app-records", "fr")).toBeNull();

    routeState.locale = "fr";
    const published = renderToStaticMarkup(createElement(AppLink, { href: "/features/pipeline" }, "Pipeline"));
    expect(published).toContain('data-intl-link="true"');
    expect(published).not.toContain("hrefLang");
  });

  it("keeps content links on the client router when the current locale has content", () => {
    expect(contentHrefForLocale("/pricing", "en")).toBeNull();
    expect(contentHrefForLocale("/pricing", "de")).toBeNull();
    expect(contentHrefForLocale("/de/terms", "de")).toBeNull();
    expect(contentHrefForLocale("/en/terms", "de")).toBe("/en/terms");
  });

  it("does not rewrite app routes or external links", () => {
    expect(contentHrefForLocale("/dashboard", "fr")).toBeNull();
    expect(contentHrefForLocale("https://example.com/pricing", "fr")).toBeNull();
  });

  it("renders a native anchor only when changing from an app-only locale to content", () => {
    routeState.locale = APP_ONLY_LOCALE;
    routeState.pathname = "/dashboard";
    const hardNavigation = renderToStaticMarkup(
      createElement(AppLink, { href: "/docs?tab=api#oauth", prefetch: true }, "Docs"),
    );
    expect(hardNavigation).toContain('<a class="');
    expect(hardNavigation).toContain('href="/en/docs?tab=api#oauth"');
    expect(hardNavigation).not.toContain("data-intl-link");
    expect(hardNavigation).not.toContain("prefetch");

    routeState.locale = "de";
    const clientNavigation = renderToStaticMarkup(createElement(AppLink, { href: "/docs" }, "Docs"));
    expect(clientNavigation).toContain('data-intl-link="true"');
    expect(clientNavigation).toContain('data-href="/docs"');
  });

  it.each(CONTENT_LOCALES)("keeps a same-page anchor on the page in %s", (locale) => {
    routeState.locale = locale;
    routeState.pathname = "/docs/webhooks";

    expect(contentHrefForLocale("#which-events-exist", locale)).toBeNull();
    expect(fallbackLanguageOfContentHref("#which-events-exist", locale)).toBeNull();
    const markup = renderToStaticMarkup(createElement(AppLink, { href: "#which-events-exist" }, "catalog"));
    expect(markup).toContain('href="#which-events-exist"');
    expect(markup).not.toContain("data-intl-link");
    expect(markup).not.toContain(`/${locale}#`);
  });
});

describe("protectedHrefFromContent", () => {
  it("forces a locale-less document navigation from public content into protected application routes", () => {
    expect(protectedHrefFromContent("/dashboard?tab=sales#pipeline", "/pricing")).toBe("/dashboard?tab=sales#pipeline");
    expect(protectedHrefFromContent("/de/company/settings", "/de/pricing")).toBe("/company/settings");
  });

  it("does not rewrite links from application pages, public targets, or external origins", () => {
    expect(protectedHrefFromContent("/dashboard", "/settings/profile")).toBeNull();
    expect(protectedHrefFromContent("/contact", "/pricing")).toBeNull();
    expect(protectedHrefFromContent("https://example.com/dashboard", "/pricing")).toBeNull();
  });

  it("renders a native anchor for protected links on content pages", () => {
    routeState.locale = "de";
    routeState.pathname = "/pricing";
    const hardNavigation = renderToStaticMarkup(
      createElement(AppLink, { appearance: "unstyled", href: "/dashboard?tab=sales#pipeline" }, "Dashboard"),
    );

    expect(hardNavigation).toBe('<a href="/dashboard?tab=sales#pipeline">Dashboard</a>');
  });
});

describe("staticFileHref", () => {
  it("keeps same-origin links to public files as written, without a locale", () => {
    expect(staticFileHref("/templates/crm-template-en.xlsx")).toBe("/templates/crm-template-en.xlsx");
    expect(staticFileHref("/templates/crm-erp-field-ownership.csv?v=2#top")).toBe(
      "/templates/crm-erp-field-ownership.csv?v=2#top",
    );
    expect(staticFileHref("/downloads/sales-plan/sales-plan-template-en.csv")).toBe(
      "/downloads/sales-plan/sales-plan-template-en.csv",
    );
  });

  it("leaves pages, external and protocol-relative links alone", () => {
    expect(staticFileHref("/templates/client-tracker")).toBeNull();
    expect(staticFileHref("/templates")).toBeNull();
    expect(staticFileHref("https://example.com/file.csv")).toBeNull();
    expect(staticFileHref("//example.com/file.csv")).toBeNull();
    expect(contentHrefForLocale("/templates/crm-template-en.xlsx", "ja")).toBeNull();
  });

  it("renders a native anchor without a locale prefix for a file under a localized route", () => {
    for (const locale of ["en", "de", "ja"]) {
      routeState.locale = locale;
      routeState.pathname = "/features/knowledge-base";
      const file = renderToStaticMarkup(
        createElement(AppLink, { appearance: "unstyled", href: "/templates/knowledge-base-starter-en.zip" }, "Pack"),
      );

      expect(file, locale).toBe('<a href="/templates/knowledge-base-starter-en.zip">Pack</a>');
    }
  });
});
