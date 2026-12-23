import { describe, expect, it } from "vitest";

import { RETIRED_ROUTE_PATHS } from "@/core/seo/route-aliases";

const E2E_BASE_URL = process.env.HUB_E2E_BASE_URL?.replace(/\/+$/u, "");

const CONCURRENCY = 8;

async function sitemapLocations(): Promise<string[]> {
  const response = await fetch(new URL("/sitemap.xml", E2E_BASE_URL), {
    signal: AbortSignal.timeout(60_000),
  });
  expect(response.status, "the sitemap itself must be served").toBe(200);
  const xml = await response.text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1]);
}

async function mapWithLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function run(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function canonicalOf(html: string): string {
  return /rel="canonical" href="([^"]+)"/u.exec(html)?.[1] ?? "";
}

function titleOf(html: string): string {
  return /<title>([\s\S]*?)<\/title>/u.exec(html)?.[1].trim() ?? "";
}

function previewPictureOf(html: string): string {
  const url = /property="og:image" content="([^"]+)"/u.exec(html)?.[1].replaceAll("&amp;", "&") ?? "";
  if (!url) return "";
  const { pathname, search } = new URL(url);
  return `${pathname}${search}`;
}

function kindOfPage(location: string): string {
  const [, , section = "", ...rest] = new URL(location).pathname.split("/");
  return `${section}/${rest.length}`;
}

function localeOf(location: string): string {
  return new URL(location).pathname.split("/")[1] ?? "";
}

// Two defects put URLs into the sitemap that never belonged there. Eight auth URLs were submitted with
// no noindex, and /docs/intro-page was submitted alongside /docs while both rendered the same MDX and
// each canonicalised to itself. Neither showed up as a failure anywhere: both returned 200. The only
// check that catches this class is asking the running server what it actually serves for every
// submitted URL, so this runs against a real build rather than the route registry that produced it.
describe("sitemap reachability", () => {
  it.skipIf(!E2E_BASE_URL)(
    "submits only URLs that answer 200 and point their canonical at themselves",
    async () => {
      const locations = await sitemapLocations();
      expect(locations.length, "the sitemap should not be empty").toBeGreaterThan(100);

      expect(
        new Set(locations).size,
        "a duplicate loc splits one page's signal across two identical entries",
      ).toBe(locations.length);

      const retired = new Set<string>(RETIRED_ROUTE_PATHS);
      const submittedRetired = locations.filter((location) =>
        retired.has(new URL(location).pathname.replace(/^\/[a-z]{2}(?=\/|$)/u, "")),
      );
      expect(submittedRetired, "a retired URL in the sitemap asks Google to crawl a redirect").toEqual([]);

      const pages = await mapWithLimit(locations, CONCURRENCY, async (location) => {
        const response = await fetch(location, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
        if (response.status !== 200)
          return { location, problem: `${location} answered ${response.status}`, picture: "", title: "" };

        const html = await response.text();
        const canonical = canonicalOf(html);

        return {
          location,
          problem: canonical === location ? null : `${location} canonicalises to ${canonical || "nothing"}`,
          picture: previewPictureOf(html),
          title: titleOf(html),
        };
      });

      expect(
        pages.map((page) => page.problem).filter(Boolean),
        "every submitted URL must be the canonical live page",
      ).toEqual([]);

      const untitled = pages.filter((page) => page.title.length === 0).map((page) => page.location);
      expect(untitled, "a page with no title cannot rank for anything").toEqual([]);

      // Drawing one picture per page would take the server many minutes, so each kind of page stands for its own.
      const samples = [...new Map(pages.map((page) => [kindOfPage(page.location), page])).values()];
      const pictures = await mapWithLimit(samples, CONCURRENCY, async ({ location, picture }) => {
        if (!picture) return `${location} links no preview picture`;
        const response = await fetch(new URL(picture, E2E_BASE_URL), {
          redirect: "manual",
          signal: AbortSignal.timeout(60_000),
        });
        await response.arrayBuffer();
        return response.status === 200 ? null : `${location}: its preview picture answered ${response.status}`;
      });
      expect(pictures.filter(Boolean), "a page must get the picture with its own text").toEqual([]);

      const seenTitles = new Map<string, string>();
      const collisions: string[] = [];

      for (const page of pages) {
        const key = `${localeOf(page.location)}\u0000${page.title}`;
        const owner = seenTitles.get(key);
        if (owner) collisions.push(`${page.location} shares its title with ${owner}: ${page.title}`);
        else seenTitles.set(key, page.location);
      }

      expect(collisions, "two URLs in one locale sharing a title compete for the same query").toEqual([]);
    },
    480_000,
  );
});
