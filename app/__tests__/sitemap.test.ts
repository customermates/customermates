import { afterEach, describe, expect, it, vi } from "vitest";

import type { env } from "@/env";

const mockEnv = vi.hoisted(() => ({}) as { APP_MODE: "cloud" | "demo" | "self-hosted" });

vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<{ env: typeof env }>();
  return { env: Object.assign(mockEnv, { ...actual.env, BASE_URL: "https://crm.example.com", APP_MODE: "cloud" }) };
});

vi.mock("@/core/fumadocs/route-source-map", () => {
  const source = {
    getPage: () => ({ data: {} }),
    getPages: (locale: string) => [{ url: `/${locale}/blog/first-post`, data: {} }],
  };

  return { ROUTE_SOURCE_MAP: new Proxy({}, { get: () => ({ path: [], source }) }) };
});

import * as route from "../sitemap";

import { CONTENT_LOCALES, REGISTERED_LOCALES, isContentLocale } from "@/i18n/locale-registry";

describe("sitemap.xml", () => {
  afterEach(() => {
    mockEnv.APP_MODE = "cloud";
  });

  it("answers not found on a self-hosted instance", () => {
    mockEnv.APP_MODE = "self-hosted";

    expect(() => route.default()).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it.each(["cloud", "demo"] as const)("lists the public pages on %s", (mode) => {
    mockEnv.APP_MODE = mode;

    expect(route.default().length).toBeGreaterThan(0);
  });

  it("renders per request, so a self-hosted image lists its runtime BASE_URL", () => {
    const urls = route
      .default()
      .flatMap((entry) => [entry.url, ...Object.values(entry.alternates?.languages ?? {}).map(String)]);

    expect(route.dynamic).toBe("force-dynamic");
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => !url.startsWith("https://crm.example.com/"))).toEqual([]);
  });

  it("keeps the paid-search landing pages out of the sitemap and its alternates", () => {
    const urls = route
      .default()
      .flatMap((entry) => [entry.url, ...Object.values(entry.alternates?.languages ?? {}).map(String)]);

    expect(urls.filter((url) => /\/[a-z]{2}\/lp(?:\/|$)/u.test(new URL(url).pathname))).toEqual([]);
  });

  it("lists every content locale in the sitemap alternates", () => {
    const entries = route.default();

    for (const locale of CONTENT_LOCALES) {
      const prefix = `https://crm.example.com/${locale}`;
      expect(
        entries.some((entry) => entry.url === prefix || entry.url.startsWith(`${prefix}/`)),
        locale,
      ).toBe(true);
      expect(
        entries.some((entry) => entry.alternates?.languages?.[locale]),
        locale,
      ).toBe(true);
    }
  });

  it("keeps every locale without full content out of the sitemap and its alternates", () => {
    const entries = route.default();
    const locales = [...REGISTERED_LOCALES.filter((locale) => !isContentLocale(locale)), "ja"];

    expect(locales.length).toBeGreaterThan(0);
    for (const locale of locales) {
      const prefix = `https://crm.example.com/${locale}`;
      expect(entries.filter((entry) => entry.url === prefix || entry.url.startsWith(`${prefix}/`))).toEqual([]);
      for (const entry of entries)
        expect(Object.keys(entry.alternates?.languages ?? {}), entry.url).not.toContain(locale);
    }
  });
});
