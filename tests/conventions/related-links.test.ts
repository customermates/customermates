import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import {
  RELATED_ROUTE_SEGMENTS,
  type RelatedRouteSegment,
  type RelatedTargetResolver,
  resolveRelatedTarget,
} from "@/components/marketing/related-target";
import { relatedHrefsSchema } from "@/core/fumadocs/schemas/common";
import { RELATED_LINK_COUNT } from "@/core/seo/related-selection";
import { indexedPageSlugs } from "@/features/templates/template-publication";
import { CONTENT_LOCALES, isMarketingPathPublished } from "@/i18n/locale-registry";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

const OUTBOUND_PER_PAGE = [4, 6, 8];
const EXPLICIT_BLOG_CLUSTERS = [
  "agentic-crm",
  "ai-in-sales",
  "ai-sales-agent",
  "crm-erp-integration",
  "free-crm",
] as const;

const COLLECTIONS = {
  "compare-pages": "/compare",
  "feature-pages": "/features",
  "for-pages": "/for",
} as const;

const TARGET_COLLECTIONS = {
  ...COLLECTIONS,
  "blog-posts": "/blog",
  docs: "/docs",
} as const;

type Entry = {
  hrefs: string[];
  isAuthored: boolean;
  slug: string;
  source: string;
};

function entries(collection: string, locale: string): Entry[] {
  return walkFiles(join(REPO_ROOT, "content", collection, locale), (path) =>
    path.endsWith(".mdx"),
  ).map((path) => {
    const source = readFileSync(path, "utf8");
    const block = /<RelatedPages>([\s\S]*?)<\/RelatedPages>/u.exec(source);
    const frontmatter = /^---\n(.*?)\n---\n?/su.exec(source);
    const data = frontmatter
      ? (parse(frontmatter[1]) as {
          acquisition?: { relatedHrefs?: string[] };
          relatedHrefs?: string[];
        })
      : undefined;
    const acquisitionHrefs = data?.acquisition?.relatedHrefs;
    const authoredHrefs = data?.relatedHrefs ?? acquisitionHrefs;

    return {
      hrefs:
        authoredHrefs ??
        (block
          ? [...block[1].matchAll(/<RelatedPage\s+href="([^"]+)"\s*\/>/gu)].map(
              (match) => match[1],
            )
          : []),
      isAuthored: Boolean(authoredHrefs),
      slug: basename(path, ".mdx"),
      source,
    };
  });
}

function publishedRoutes(locale: string) {
  return new Set([
    ...Object.entries(TARGET_COLLECTIONS).flatMap(([collection, base]) =>
      entries(collection, locale).map(({ slug }) => `${base}/${slug}`),
    ),
    ...indexedPageSlugs(locale).map((slug) => `/templates/${slug}`),
  ]);
}

describe("related links", () => {
  it("resolves every supported route family and rejects malformed or missing targets", () => {
    const alternativeTitle = (competitor: string) =>
      `Customermates alternative to ${competitor}`;
    const calls: string[] = [];
    const resolver =
      (segment: string): RelatedTargetResolver =>
      (slug, locale) => {
        calls.push(`${segment}:${slug}:${locale}`);
        return slug === "missing"
          ? null
          : {
              description: `${segment} description`,
              title: `${segment}:${slug}`,
            };
      };
    const resolvers = Object.fromEntries(
      RELATED_ROUTE_SEGMENTS.map((segment) => [segment, resolver(segment)]),
    ) as Record<RelatedRouteSegment, RelatedTargetResolver>;

    for (const segment of RELATED_ROUTE_SEGMENTS) {
      const target = resolveRelatedTarget(
        `/${segment}/example`,
        "en",
        alternativeTitle,
        resolvers,
      );
      expect(target.title).toBe(`${segment}:example`);
      expect(target.description.length).toBeGreaterThan(0);
    }
    expect(calls).toEqual(
      RELATED_ROUTE_SEGMENTS.map((segment) => `${segment}:example:en`),
    );

    for (const href of [
      "/docs/mcp/anything",
      "/docs",
      "/unknown/mcp",
      "docs/mcp",
    ])
      expect(() =>
        resolveRelatedTarget(href, "en", alternativeTitle, resolvers),
      ).toThrow("is not a related-page route");

    expect(() =>
      resolveRelatedTarget("/docs/missing", "en", alternativeTitle, resolvers),
    ).toThrow("resolves to no published page");
  });

  it("keeps every route family wired to its published content source", () => {
    const component = readFileSync(
      join(REPO_ROOT, "components/marketing/related-pages.tsx"),
      "utf8",
    );
    for (const segment of RELATED_ROUTE_SEGMENTS)
      expect(component, `${segment} resolver is missing`).toMatch(
        new RegExp(`^  ${segment}:`, "mu"),
      );
  });

  it("registers every related-link tag that MDX actually uses, and nothing it does not", () => {
    // An unregistered MDX component renders as an unknown tag rather than failing, so the block
    // would silently vanish from every page. The inverse is just as costly and less visible: a
    // registered component nobody writes still ships to every marketing page's client bundle.
    // Anchored to the returned map, not the file: the import line alone contains both names.
    const registry = readFileSync(
      join(REPO_ROOT, "core/fumadocs/mdx-components.tsx"),
      "utf8",
    );

    for (const tag of ["RelatedPage", "RelatedPages"]) {
      const usedInContent = walkFiles(join(REPO_ROOT, "content"), (path) => path.endsWith(".mdx")).some((path) =>
        new RegExp(`<${tag}(?=[\\s/>])`, "u").test(readFileSync(path, "utf8")),
      );
      const registered = new RegExp(`^\\s+${tag},$`, "mu").test(registry);

      expect(
        registered,
        usedInContent
          ? `${tag} is written in MDX but missing from the returned component map`
          : `${tag} is in the MDX component map but no MDX file uses it; page-ending.tsx imports it directly`,
      ).toBe(usedInContent);
    }
  });

  it("gives every detail page four, six or eight distinct, non-self links to published content", () => {
    for (const [collection, base] of Object.entries(COLLECTIONS)) {
      for (const locale of CONTENT_LOCALES) {
        const all = entries(collection, locale);
        const published = publishedRoutes(locale);
        const problems: string[] = [];

        for (const entry of all) {
          const where = `${collection}/${locale}/${entry.slug}`;
          if (!OUTBOUND_PER_PAGE.includes(entry.hrefs.length))
            problems.push(
              `${where}: ${entry.hrefs.length} links, expected ${OUTBOUND_PER_PAGE.join(" or ")}`,
            );
          if (new Set(entry.hrefs).size !== entry.hrefs.length)
            problems.push(`${where}: repeats a link`);

          for (const href of entry.hrefs) {
            if (!published.has(href))
              problems.push(`${where}: ${href} names no published page`);
            else if (href === `${base}/${entry.slug}`)
              problems.push(`${where}: links to itself`);
          }
        }

        expect(problems, problems.join("\n")).toEqual([]);
      }
    }
  }, REPO_SCAN_TIMEOUT_MS);

  it("validates explicitly authored blog links against published non-self targets", () => {
    for (const locale of CONTENT_LOCALES) {
      const published = publishedRoutes(locale);
      const problems: string[] = [];
      const blogEntries = entries("blog-posts", locale);

      for (const slug of EXPLICIT_BLOG_CLUSTERS) {
        if (
          !blogEntries.some((entry) => entry.slug === slug && entry.isAuthored)
        )
          problems.push(
            `blog-posts/${locale}/${slug}: has no explicit related-link cluster`,
          );
      }

      for (const entry of blogEntries.filter(({ isAuthored }) => isAuthored)) {
        const where = `blog-posts/${locale}/${entry.slug}`;
        if (!OUTBOUND_PER_PAGE.includes(entry.hrefs.length))
          problems.push(
            `${where}: ${entry.hrefs.length} links, expected ${OUTBOUND_PER_PAGE.join(" or ")}`,
          );
        if (new Set(entry.hrefs).size !== entry.hrefs.length)
          problems.push(`${where}: repeats a link`);

        for (const href of entry.hrefs) {
          if (!published.has(href))
            problems.push(`${where}: ${href} names no published page`);
          else if (href === `/blog/${entry.slug}`)
            problems.push(`${where}: links to itself`);
        }
      }

      expect(problems, problems.join("\n")).toEqual([]);
    }
  });

  it("keeps explicit blog link clusters aligned across locales", () => {
    const [reference, ...others] = CONTENT_LOCALES.map((locale) => ({
      graph: Object.fromEntries(
        entries("blog-posts", locale)
          .filter(({ isAuthored }) => isAuthored)
          .map(({ hrefs, slug }) => [slug, hrefs]),
      ),
      locale,
    }));

    for (const other of others) {
      const published = Object.entries(reference.graph).filter(([slug]) =>
        isMarketingPathPublished(other.locale, `/blog/${slug}`),
      );
      expect(
        other.graph,
        `blog-posts differs between ${reference.locale} and ${other.locale}`,
      ).toEqual(Object.fromEntries(published));
    }
  });

  it("rejects malformed, locale-prefixed, duplicate, and incomplete authored link lists", () => {
    const valid = [
      "/blog/agentic-crm",
      "/features/unified-inbox",
      "/docs/mcp",
      "/for/agencies",
    ];
    const six = [...valid, "/compare/folk", "/blog/ai-crm"];
    expect(relatedHrefsSchema.safeParse(valid).success).toBe(true);
    expect(relatedHrefsSchema.safeParse(six).success).toBe(true);

    for (const invalid of [
      valid.slice(0, 3),
      six.slice(0, 5),
      [...six, "/blog/free-crm", "/blog/crm-cost", "/blog/crm-roi", "/blog/crm-types"],
      [...valid.slice(0, 3), valid[0]],
      ["/de/blog/agentic-crm", ...valid.slice(1)],
      ["https://customermates.com/en/blog/agentic-crm", ...valid.slice(1)],
    ]) {
      expect(relatedHrefsSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("accepts a template page in an authored link list and rejects a template path with a sub-route", () => {
    const valid = ["/templates/client-tracker", "/features/unified-inbox", "/docs/mcp", "/for/agencies"];

    expect(relatedHrefsSchema.safeParse(valid).success).toBe(true);
    expect(relatedHrefsSchema.safeParse([...valid.slice(0, 3), "/templates/client-tracker/extra"]).success).toBe(false);
    expect(relatedHrefsSchema.safeParse([...valid.slice(0, 3), "/templates"]).success).toBe(false);
  });

  it("gives every blog article a related block and the same localized CTA shell", () => {
    expect(OUTBOUND_PER_PAGE).toContain(RELATED_LINK_COUNT);

    const route = readFileSync(
      join(REPO_ROOT, "app/[locale]/(static)/blog/[slug]/page.tsx"),
      "utf8",
    );
    expect(route).toContain("selectRelatedSlugs(slug, ringSlugs)");
    expect(route).toMatch(
      /page\.data\.relatedHrefs\s*\?\?\s*page\.data\.acquisition\?\.relatedHrefs\s*\?\?\s*fallbackRelatedHrefs/u,
    );
    expect(route).toContain("page.data.acquisition?.cta ?? blog.data.cta");
    expect(route.indexOf("<PageEnding")).toBeLessThan(route.indexOf("<Footer"));

    for (const locale of CONTENT_LOCALES) {
      const input = readFileSync(
        join(REPO_ROOT, "content", "blog", locale, "blog.mdx"),
        "utf8",
      );
      const frontmatter = /^---\n(.*?)\n---\n?/su.exec(input);
      const cta = frontmatter
        ? (parse(frontmatter[1]) as { cta?: Record<string, string> }).cta
        : undefined;

      expect(Object.keys(cta ?? {}).sort(), locale).toEqual(
        [
          "action",
          "buttonLeftHref",
          "buttonLeftText",
          "buttonRightHref",
          "buttonRightText",
          "description",
          "hint",
        ].sort(),
      );
    }
  });

  it("leaves no page without inbound links", () => {
    // 37 pages per locale received nothing before these blocks existed, which is the no_inlinks
    // finding. Adding a page without linking it from anywhere silently recreates that.
    for (const locale of CONTENT_LOCALES) {
      const inbound = new Map<string, number>(
        Object.entries(COLLECTIONS).flatMap(([collection, base]) =>
          entries(collection, locale).map(
            ({ slug }) => [`${base}/${slug}`, 0] as const,
          ),
        ),
      );

      for (const collection of Object.keys(COLLECTIONS))
        for (const entry of entries(collection, locale))
          for (const href of entry.hrefs)
            if (inbound.has(href))
              inbound.set(href, (inbound.get(href) ?? 0) + 1);

      const orphans = [...inbound]
        .filter(([, count]) => count === 0)
        .map(([href]) => `${locale}${href} is linked from nowhere`);

      expect(orphans, orphans.join("\n")).toEqual([]);
    }
  }, REPO_SCAN_TIMEOUT_MS);

  it("keeps the link graph identical across locales", () => {
    for (const collection of Object.keys(COLLECTIONS)) {
      const [reference, ...others] = CONTENT_LOCALES.map((locale) => ({
        graph: Object.fromEntries(
          entries(collection, locale).map((entry) => [entry.slug, entry.hrefs]),
        ),
        locale,
      }));

      for (const other of others)
        expect(
          other.graph,
          `${collection} differs between ${reference.locale} and ${other.locale}`,
        ).toEqual(reference.graph);
    }
  }, REPO_SCAN_TIMEOUT_MS);
});
