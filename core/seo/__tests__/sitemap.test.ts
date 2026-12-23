import type { ContentLocale } from "@/i18n/locale-registry";
import type { LocalizedRoute } from "../sitemap";

import { describe, expect, it } from "vitest";

import { buildAlternateLanguages } from "../alternates";
import { assembleSitemap, latestDate, resolvePageLastModified, resolvePostUpdate } from "../sitemap";

import { CONTENT_LOCALES, DEFAULT_LOCALE } from "@/i18n/locale-registry";

const BASE_URL = "https://example.test";

const PARTIALLY_TRANSLATED_CONTENT_LOCALE = "yy" as ContentLocale;
const APPLICATION_ONLY_LOCALE = "zz" as ContentLocale;

function route(locale: ContentLocale, routePath: string): LocalizedRoute {
  return { locale, routePath };
}

function urls(entries: ReturnType<typeof assembleSitemap>): string[] {
  return entries.map((entry) => entry.url);
}

describe("sitemap assembly", () => {
  it("emits one url per locale that actually has the page", () => {
    const entries = assembleSitemap(
      [route("en", "/pricing"), route("de", "/pricing"), route("en", "/blog/only-english")],
      BASE_URL,
    );

    expect(urls(entries)).toEqual([
      `${BASE_URL}/en/pricing`,
      `${BASE_URL}/de/pricing`,
      `${BASE_URL}/en/blog/only-english`,
    ]);
  });

  it("never emits a locale that has no page", () => {
    const entries = assembleSitemap([route("en", "/pricing"), route("de", "/pricing")], BASE_URL);

    expect(urls(entries).some((url) => url.includes(`/${APPLICATION_ONLY_LOCALE}/`))).toBe(false);
    expect(JSON.stringify(entries)).not.toContain(APPLICATION_ONLY_LOCALE);
  });

  it("lists only translated locales in the alternate set", () => {
    const entries = assembleSitemap(
      [
        route("en", "/pricing"),
        route("de", "/pricing"),
        route(PARTIALLY_TRANSLATED_CONTENT_LOCALE, "/pricing"),
        route("en", "/blog/only-english"),
      ],
      BASE_URL,
    );

    const pricing = entries.find((entry) => entry.url === `${BASE_URL}/en/pricing`);
    expect(Object.keys(pricing?.alternates?.languages ?? {}).sort()).toEqual(
      ["de", "en", "x-default", PARTIALLY_TRANSLATED_CONTENT_LOCALE].sort(),
    );

    const onlyEnglish = entries.find((entry) => entry.url === `${BASE_URL}/en/blog/only-english`);
    expect(onlyEnglish?.alternates, "a single-locale page must not advertise a one-entry hreflang set").toBeUndefined();
  });

  it("keeps every alternate target present in the sitemap", () => {
    const entries = assembleSitemap(
      [route("en", "/pricing"), route("de", "/pricing"), route("en", "/blog/only-english")],
      BASE_URL,
    );

    const emitted = new Set(urls(entries));

    for (const entry of entries) {
      for (const [language, href] of Object.entries(entry.alternates?.languages ?? {})) {
        if (language === "x-default") continue;
        expect(emitted.has(href as string), `hreflang ${language} -> ${href as string} is not in the sitemap`).toBe(
          true,
        );
      }
    }
  });

  it("makes the alternate sets reciprocal", () => {
    const entries = assembleSitemap([route("en", "/pricing"), route("de", "/pricing")], BASE_URL);

    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));

    for (const entry of entries) {
      for (const [language, href] of Object.entries(entry.alternates?.languages ?? {})) {
        if (language === "x-default") continue;
        const counterpart = byUrl.get(href as string);
        expect(counterpart?.alternates?.languages, `${href as string} must list alternates back`).toEqual(
          entry.alternates?.languages,
        );
      }
    }
  });

  it("omits lastmod entirely when the page declares no date", () => {
    const modified = new Date("2025-05-05T05:05:05.000Z");
    const entries = assembleSitemap(
      [{ locale: "en", routePath: "/pricing", lastModified: modified }, route("de", "/pricing")],
      BASE_URL,
    );

    expect(entries[0].lastModified).toBe(modified);
    expect(
      "lastModified" in entries[1],
      "a stamped-at-build lastmod tells Google every page changed at deploy time, which teaches it to ignore the field",
    ).toBe(false);
  });
});

describe("sitemap page dates", () => {
  it("includes a blog post's real Git change when its declared dates are stale", () => {
    const gitDate = new Date("2026-08-30T10:00:00.000Z");

    for (const date of ["2026-03-01", new Date("2026-03-01")]) {
      expect(resolvePageLastModified({ blogPost: { date, updated: "2026-03-02" }, lastModified: gitDate })).toBe(
        gitDate,
      );
    }
  });

  it("keeps explicit editorial dates when Git history cannot prove a newer change", () => {
    for (const lastModified of [undefined, new Date("not-a-date"), new Date("2026-03-01")]) {
      expect(
        resolvePageLastModified({
          blogPost: { date: "2026-03-01", updated: "2026-10-08" },
          lastModified,
        })?.toISOString(),
      ).toBe("2026-10-08T00:00:00.000Z");
    }
  });

  it("never puts a blog modification before publication", () => {
    expect(
      resolvePageLastModified({
        blogPost: { date: "2026-05-02" },
        lastModified: new Date("2026-03-20"),
      })?.toISOString(),
    ).toBe("2026-05-02T00:00:00.000Z");
  });

  it("tells the reader of a change only when it came on a later day than the post", () => {
    const updateOf = (lastModified: string, updated?: string) =>
      resolvePostUpdate({ blogPost: { date: "2026-12-23", updated }, lastModified: new Date(lastModified) });

    expect(updateOf("2026-12-22T10:00:00.000Z")).toBeUndefined();
    expect(updateOf("2026-12-23T23:59:59.000Z")).toBeUndefined();
    expect(updateOf("2026-12-24T00:00:00.000Z")).toEqual(new Date("2026-12-24T00:00:00.000Z"));
    expect(updateOf("2026-12-23T18:00:00.000Z", "2026-12-28")).toEqual(new Date("2026-12-28"));
    expect(resolvePostUpdate({ lastModified: new Date("2026-12-24") })).toBeUndefined();
  });

  it("dates every other page by its Git-derived modification time", () => {
    const modified = new Date("2026-08-28T10:00:00.000Z");

    expect(resolvePageLastModified({ lastModified: modified })).toBe(modified);
  });

  it("omits the date when the page's own date is missing or invalid, without falling back to the other source", () => {
    for (const lastModified of [undefined, null, new Date("not-a-date")])
      expect(resolvePageLastModified({ lastModified })).toBeUndefined();

    expect(
      resolvePageLastModified({ blogPost: {}, lastModified: new Date("2026-08-28T10:00:00.000Z") }),
    ).toBeUndefined();
    expect(resolvePageLastModified({ blogPost: { date: "not-a-date" } })).toBeUndefined();
    expect(
      resolvePageLastModified({ blogPost: { date: "not-a-date" }, lastModified: new Date("2026-08-28T10:00:00.000Z") }),
    ).toBeUndefined();
  });
});

describe("latest date", () => {
  it("picks the newest date and ignores missing ones", () => {
    const hub = new Date("2026-08-30T18:09:29.000Z");
    const newestPost = new Date("2026-09-10T00:00:00.000Z");

    expect(latestDate([hub, undefined, new Date("2026-05-08T00:00:00.000Z"), newestPost])).toBe(newestPost);
    expect(latestDate([undefined, hub])).toBe(hub);
    expect(latestDate([undefined])).toBeUndefined();
    expect(latestDate([])).toBeUndefined();
  });
});

describe("alternate languages", () => {
  it("omits x-default when the default locale has no translation", () => {
    const languages = buildAlternateLanguages("/pricing", ["de", PARTIALLY_TRANSLATED_CONTENT_LOCALE], BASE_URL);

    expect(languages).toBeDefined();
    expect(languages).not.toHaveProperty("x-default");
    expect(Object.keys(languages ?? {}).sort()).toEqual(["de", PARTIALLY_TRANSLATED_CONTENT_LOCALE].sort());
  });

  it("returns nothing below two locales", () => {
    expect(buildAlternateLanguages("/pricing", ["en"], BASE_URL)).toBeUndefined();
    expect(buildAlternateLanguages("/pricing", [], BASE_URL)).toBeUndefined();
  });

  it("keeps the locale root path free of a trailing segment", () => {
    const languages = buildAlternateLanguages("/", [DEFAULT_LOCALE, "de"], BASE_URL);

    expect(languages).toEqual({
      en: `${BASE_URL}/en`,
      de: `${BASE_URL}/de`,
      "x-default": `${BASE_URL}/en`,
    });
  });

  it("preserves a query string in localized pagination alternates", () => {
    expect(buildAlternateLanguages("/blog?page=2", CONTENT_LOCALES, BASE_URL)).toEqual({
      de: `${BASE_URL}/de/blog?page=2`,
      en: `${BASE_URL}/en/blog?page=2`,
      es: `${BASE_URL}/es/blog?page=2`,
      fr: `${BASE_URL}/fr/blog?page=2`,
      it: `${BASE_URL}/it/blog?page=2`,
      nl: `${BASE_URL}/nl/blog?page=2`,
      pl: `${BASE_URL}/pl/blog?page=2`,
      pt: `${BASE_URL}/pt/blog?page=2`,
      "x-default": `${BASE_URL}/en/blog?page=2`,
    });
  });
});
