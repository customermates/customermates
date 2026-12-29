import type { AnchorHTMLAttributes, ReactNode } from "react";

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { REPO_ROOT } from "./walk";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (html: string, options?: { contentType?: string }) => { window: { document: Document } };
};

vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({
    appearance: _appearance,
    children,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    appearance?: string;
    children?: ReactNode;
  }) => createElement("a", props, children),
}));

const routeFixtures = vi.hoisted(() => {
  const pages = (basePath: string, count: number, data: (slug: string) => Record<string, unknown>) =>
    Array.from({ length: count }, (_, index) => {
      const slug = `page-${String(index + 1).padStart(3, "0")}`;
      return { data: data(slug), url: `${basePath}/${slug}` };
    });

  const article = (slug: string) => ({
    blogPost: { date: "2026-01-01" },
    description: slug,
    hero: { title: slug },
    title: slug,
  });

  return {
    blog: [
      ...pages("/blog", 70, article),
      { data: { ...article("claude-crm"), title: "Claude CRM: What It Does" }, url: "/blog/claude-crm" },
    ],
    compare: pages("/compare", 50, (slug) => ({
      competitorName: slug,
      description: slug,
    })),
    features: pages("/features", 24, (slug) => ({
      description: slug,
      featureName: slug,
    })),
    forPages: pages("/for", 42, (slug) => ({
      description: slug,
      industryName: slug,
    })),
  };
});

vi.mock("@/core/fumadocs/source", () => {
  const collection = (pages: readonly { url: string }[]) => ({
    getPage: ([slug]: string[]) => pages.find((page) => page.url.endsWith(`/${slug}`)),
    getPages: () => pages,
  });
  const hub = (title: string, data: Record<string, unknown> = {}) => ({
    getPage: () => ({
      data: {
        cta: {
          action: "Start now",
          buttonLeftHref: "/auth/signup",
          buttonLeftText: "Start",
          buttonRightHref: "/features",
          buttonRightText: "Explore",
          description: "CTA description",
          hint: "CTA hint",
        },
        hero: { title },
        title,
        ...data,
      },
    }),
  });

  return {
    blogPostsSource: collection(routeFixtures.blog),
    blogSource: hub("Blog", { topics: { groups: { claude: "Claude and MCP" }, title: "All articles by topic" } }),
    comparePagesSource: collection(routeFixtures.compare),
    compareSource: hub("Compare"),
    featurePagesSource: collection(routeFixtures.features),
    featuresAllSource: hub("Features"),
    forPagesSource: collection(routeFixtures.forPages),
    forSource: hub("Industries"),
  };
});

vi.mock("@/core/fumadocs/metadata", () => ({
  generateMetadataFromMeta: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getLocale: async () => "en",
  getTranslations: async () => (key: string, values?: { page?: number; title?: string }) =>
    key.endsWith("pageTitle") ? `${values?.title}, page ${values?.page}` : key,
  setRequestLocale: () => undefined,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("unexpected notFound");
  },
  permanentRedirect: (href: string) => {
    throw new Error(`unexpected permanentRedirect to ${href}`);
  },
  redirect: (href: string) => {
    throw new Error(`unexpected redirect to ${href}`);
  },
}));
vi.mock("@/app/components/footer/footer", () => ({ Footer: () => null }));
vi.mock("@/components/marketing/cta-section", () => ({
  CTASection: () => null,
}));
vi.mock("@/components/marketing/landing-hero", () => ({
  LandingHero: ({ hero }: { hero: { title: string } }) => createElement("h1", null, hero.title),
}));
vi.mock("@/components/marketing/related-section", () => ({
  RelatedSection: ({ hrefs }: { hrefs: readonly string[] }) =>
    hrefs.map((href) => createElement("a", { "data-related": "", href, key: href })),
}));
vi.mock("@/components/seo/json-ld", () => ({ JsonLd: () => null }));
vi.mock("@/app/[locale]/(static)/blog/blog-post-card", async () => {
  const { createElement } = await import("react");
  return {
    BlogPostCard: ({ url }: { url: string }) => createElement("a", { href: url }, url),
  };
});

import { HubPagination } from "@/components/marketing/hub-pagination";
import { FOOTER_RENDERED_COLLECTION_SIZE, selectFooterSlugs } from "@/app/components/footer/footer-selection";
import {
  hubPageCount,
  hubPageHref,
  hubPageRoute,
  hubPageStaticParams,
  hubPagerModel,
  legacyHubPageRedirect,
  paginateHub,
  paginateLocalizedHubPages,
  resolveHubPageSegment,
} from "@/core/seo/hub-pagination";
import { HUB_PAGE_SEGMENT, HUB_PAGE_SIZE } from "@/core/seo/hub-pagination.config";
import { LANDING_HUBS } from "@/core/seo/landing-hubs";
import { isRetiredRoutePath } from "@/core/seo/route-aliases";
import {
  APP_LOCALES,
  CONTENT_LOCALES,
  DEFAULT_LOCALE,
  PARTIAL_MARKETING_LOCALES,
  ROUTING_LOCALES,
  type ContentLocale,
  type RoutingLocale,
  isMarketingLocale,
  isMarketingPathPublished,
} from "@/i18n/locale-registry";
import { buildLocalePath } from "@/i18n/locale-paths";
import { HUB_PAGE_ROUTES, PUBLIC_ROUTES, isNoindexPublicRoute } from "@/i18n/routing";

const NOT_FOUND_DOCUMENT_TITLES = Object.fromEntries(
  ROUTING_LOCALES.map((locale) => [
    locale,
    (
      JSON.parse(readFileSync(join(REPO_ROOT, "i18n/locales", `${locale}.json`), "utf8")) as {
        NotFoundPage: { documentTitle: string };
      }
    ).NotFoundPage.documentTitle,
  ]),
) as Record<RoutingLocale, string>;

const CLICK_BOUND = 4;
const HUB_CARD_LINKS = "[data-hub-group] a[href], [data-hub-results] a[href]";
const E2E_BASE_URL = process.env.HUB_E2E_BASE_URL?.replace(/\/+$/u, "");
const PRIORITY_NAV_PATHS = [
  "/features/self-hosted",
  "/features/unified-inbox",
  "/for/professional-services",
  "/for/agencies",
  "/blog/agentic-crm",
  "/features/claude-crm",
] as const;
const FOOTER_UTILITY_DETAIL_PATHS = [
  "/features/integrations",
  "/features/linkedin-integration",
  "/blog/outlook-crm-integration",
  "/blog/gmail-crm-integration",
] as const;

function collectionSlugs(collection: string, locale: string): string[] {
  const directory = join(REPO_ROOT, "content", collection, locale);
  if (!existsSync(directory)) return [];

  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && extname(entry.name) === ".mdx")
    .map((entry) => entry.name.slice(0, -".mdx".length))
    .sort();
}

function publishedHubPageCount(collection: string): number {
  return hubPageCount(collectionSlugs(collection, DEFAULT_LOCALE).length);
}

function renderedPagerHrefs(basePath: string, page: number, pageCount: number): string[] {
  const html = renderToStaticMarkup(
    createElement(HubPagination, {
      basePath,
      label: `${basePath} pagination`,
      nextLabel: "Next",
      page,
      pageCount,
      previousLabel: "Previous",
    }),
  );

  return [...html.matchAll(/\shref="([^"]+)"/gu)].map((match) => match[1].replaceAll("&amp;", "&"));
}

type HubPageComponent = (props: { params: Promise<{ locale: string }> }) => Promise<ReactNode>;
type PaginatedHubPageComponent = (props: { params: Promise<{ locale: string; page: string }> }) => Promise<ReactNode>;

type LandingHubPath = (typeof LANDING_HUBS)[number]["hubPath"];
type HubPageModule = { default: HubPageComponent };
type PaginatedHubPageModule = {
  default: PaginatedHubPageComponent;
  generateStaticParams: (props: { params: { locale: string } }) => { page: string }[];
};

const HUB_PAGE_LOADERS = {
  "/blog": () => import("@/app/[locale]/(static)/blog/page"),
  "/compare": () => import("@/app/[locale]/(static)/compare/page"),
  "/features/all": () => import("@/app/[locale]/(static)/features/all/page"),
  "/for": () => import("@/app/[locale]/(static)/for/page"),
} satisfies Record<LandingHubPath, () => Promise<HubPageModule>>;

const PAGINATED_HUB_PAGE_LOADERS = {
  "/blog": () => import("@/app/[locale]/(static)/blog/page/[page]/page"),
  "/compare": () => import("@/app/[locale]/(static)/compare/page/[page]/page"),
  "/features/all": () => import("@/app/[locale]/(static)/features/all/page/[page]/page"),
  "/for": () => import("@/app/[locale]/(static)/for/page/[page]/page"),
} satisfies Record<LandingHubPath, () => Promise<PaginatedHubPageModule>>;

async function renderProductionHub(hubPath: LandingHubPath, page: number): Promise<string> {
  const node =
    page === 1
      ? await (await HUB_PAGE_LOADERS[hubPath]()).default({ params: Promise.resolve({ locale: "en" }) })
      : await (
          await PAGINATED_HUB_PAGE_LOADERS[hubPath]()
        ).default({
          params: Promise.resolve({ locale: "en", page: String(page) }),
        });
  return renderToStaticMarkup(node);
}

function isPagerHref(href: string, hubPath: string): boolean {
  return href === hubPath || href.startsWith(`${hubPath}/${HUB_PAGE_SEGMENT}/`);
}

function hrefsIn(document: Document, selector: string): string[] {
  return [...document.querySelectorAll<HTMLAnchorElement>(selector)].map((anchor) => anchor.getAttribute("href") ?? "");
}

function buildPagerGraph(basePath: string, pageCount: number): Map<string, string[]> {
  const graph = new Map<string, string[]>();

  for (let page = 1; page <= pageCount; page++) {
    graph.set(hubPageHref(basePath, page), renderedPagerHrefs(basePath, page, pageCount));
  }
  return graph;
}

function landingRouteCollisions(slugsByHub: ReadonlyMap<string, readonly string[]>): string[] {
  const reservedRoutes = new Set<string>(PUBLIC_ROUTES.filter((route) => !route.includes(":")));

  return LANDING_HUBS.flatMap(({ detailPath, hubPath }) =>
    (slugsByHub.get(hubPath) ?? [])
      .map((slug) => `${detailPath}/${slug}`)
      .filter((detailRoute) => reservedRoutes.has(detailRoute))
      .map((detailRoute) => `${detailRoute} collides with a static public route`),
  );
}

function clickDepths(graph: ReadonlyMap<string, readonly string[]>, start: string = "/"): Map<string, number> {
  const depths = new Map<string, number>([[start, 0]]);
  let frontier = [start];

  while (frontier.length > 0) {
    const next: string[] = [];

    for (const node of frontier) {
      for (const edge of graph.get(node) ?? []) {
        if (depths.has(edge)) continue;
        depths.set(edge, (depths.get(node) ?? 0) + 1);
        next.push(edge);
      }
    }

    frontier = next;
  }

  return depths;
}

function pathWithQuery(href: string, baseUrl: string): string {
  const url = new URL(href, baseUrl);
  return `${url.pathname}${url.search}`;
}

function sameOriginPath(href: string, baseUrl: string): string | null {
  const url = new URL(href, baseUrl);
  const base = new URL(baseUrl);
  return url.origin === base.origin ? pathWithQuery(url.href, baseUrl) : null;
}

async function e2eResponse(path: string, init: RequestInit = {}): Promise<Response> {
  if (!E2E_BASE_URL) throw new Error("HUB_E2E_BASE_URL is required");
  return fetch(new URL(path, E2E_BASE_URL), {
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
    ...init,
  });
}

async function semanticRedirectPath(response: Response, label: string): Promise<string> {
  // permanentRedirect() must reach the client as a 308 with a Location header. The former
  // [200, 308] tolerance accepted a 200 carrying <meta http-equiv="refresh">, which is what a
  // Suspense boundary above the locale segment produced once the status had already been
  // committed. A meta refresh does not consolidate ranking signals the way a 308 does.
  expect(response.status, `${label} redirect transport`).toBe(308);
  const location = response.headers.get("location");
  expect(location, `${label} location`).not.toBeNull();
  if (!location) throw new Error(`${label} did not include a location`);
  const path = sameOriginPath(location, E2E_BASE_URL as string);
  expect(path, `${label} same-origin location`).not.toBeNull();
  if (!path) throw new Error(`${label} redirected outside the application`);
  return path;
}

async function expectSemanticNotFound(response: Response, label: string, _locale: ContentLocale): Promise<void> {
  // A missing page must answer 404, not a 200 carrying a not-found card. The previous [200, 404]
  // tolerance described a defect rather than a contract: a loading boundary above the locale
  // segment committed the status before the body could throw, so every mistyped URL under
  // /blog, /compare, /for, /features and /docs answered 200 and read to a crawler as a live page.
  expect(response.status, `${label} status`).toBe(404);
  expect(response.headers.get("content-type"), `${label} content type`).toContain("text/html");

  // A genuine 404 renders Next's not-found shell rather than the locale layout, so the document
  // element carries no lang attribute. The localized copy is still served in the body; what a
  // crawler acts on is the status, the noindex directive and the absent canonical, all asserted
  // here. Restoring the locale shell on a 404 is tracked separately.
  const document = new JSDOM(await response.text()).window.document;
  expect(document.querySelector('meta[name="robots"]')?.getAttribute("content"), `${label} robots metadata`).toContain(
    "noindex",
  );
  expect(document.querySelector('link[rel="canonical"]'), `${label} canonical`).toBeNull();
}

// Hub list pages after the first, and the list-only hub /features/all, are `noindex, follow` without hreflang
// alternates and stay out of the sitemap; every other hub page is indexable.
function hubPageIsNoindex(hubPath: string, page: number): boolean {
  return isNoindexPublicRoute(hubPath) || page > 1;
}

function expectHubRobots(document: Document, noindex: boolean, label: string): void {
  const robots = document.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "";
  if (noindex) {
    expect(robots, `${label} robots metadata`).toContain("noindex");
    expect(robots, `${label} robots metadata`).not.toContain("nofollow");
  } else expect(robots, `${label} robots metadata`).not.toContain("noindex");
}

async function expectCanonicalResponse(
  response: Response,
  expectedPath: string,
  label: string,
  { noindex = false }: { noindex?: boolean } = {},
): Promise<void> {
  expect(response.status, `${label} final status`).toBe(200);
  expect(response.headers.get("content-type"), `${label} content type`).toContain("text/html");

  const document = new JSDOM(await response.text()).window.document;
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  expect(canonical, `${label} canonical`).toBeDefined();
  const canonicalUrl = new URL(canonical as string, E2E_BASE_URL as string);
  expect(canonicalUrl.origin, `${label} canonical origin`).toBe(new URL(E2E_BASE_URL as string).origin);
  expect(pathWithQuery(canonicalUrl.href, E2E_BASE_URL as string), `${label} canonical`).toBe(expectedPath);
  expectHubRobots(document, noindex, label);
}

describe("hub pagination and rendered reachability", () => {
  it.each([
    ["/blog", "Blog", "blog, page 2"],
    ["/compare", "Compare", "NavigationBar.public.compare, page 2"],
    ["/for", "Industries", "StructuredData.breadcrumb.industries, page 2"],
  ] as const)("opens %s with its hero and page 2 with a short title in its place", async (hubPath, first, second) => {
    const titles = async (page: number) =>
      [...new JSDOM(await renderProductionHub(hubPath, page)).window.document.querySelectorAll("h1")].map(
        (heading) => heading.textContent,
      );

    expect(await titles(1)).toEqual([first]);
    expect(await titles(2)).toEqual([second]);
  });

  it("strictly resolves the page path segment", () => {
    expect(resolveHubPageSegment("2", 3)).toEqual({ kind: "page", page: 2 });
    expect(resolveHubPageSegment("3", 3)).toEqual({ kind: "page", page: 3 });

    for (const invalid of ["1", "", "0", "01", "+2", "2.0", "2junk", "4", "9007199254740992"]) {
      expect(resolveHubPageSegment(invalid, 3), invalid).toEqual({
        kind: "not-found",
      });
    }
  });

  it("declares exactly the paginated pages after the first, and answers any other page segment with a 404", async () => {
    expect(hubPageStaticParams(1)).toEqual([]);
    expect(hubPageStaticParams(3)).toEqual([{ page: "2" }, { page: "3" }]);
    expect(HUB_PAGE_ROUTES).toEqual(LANDING_HUBS.map(({ hubPath }) => hubPageRoute(hubPath)));

    const fixtureCounts = new Map<string, number>([
      ["/blog", routeFixtures.blog.length],
      ["/compare", routeFixtures.compare.length],
      ["/features/all", routeFixtures.features.length],
      ["/for", routeFixtures.forPages.length],
    ]);

    for (const { hubPath } of LANDING_HUBS) {
      const pageCount = hubPageCount(fixtureCounts.get(hubPath) ?? 0);
      const hubModule = await PAGINATED_HUB_PAGE_LOADERS[hubPath]();
      const props = (page: string) => ({
        params: Promise.resolve({ locale: "en", page }),
      });

      expect(hubModule.generateStaticParams({ params: { locale: "en" } }), `${hubPath} static params`).toEqual(
        hubPageStaticParams(pageCount),
      );
      for (const locale of CONTENT_LOCALES) {
        expect(hubModule.generateStaticParams({ params: { locale } }), `${hubPath} ${locale} content locale`).toEqual(
          hubPageStaticParams(pageCount),
        );
      }
      expect(hubModule.generateStaticParams({ params: { locale: "ja" } }), `${hubPath} app-only locale`).toEqual([]);
      await expect(hubModule.default(props(String(pageCount + 1))), `${hubPath} invalid page`).rejects.toThrow(
        "unexpected notFound",
      );
      await expect(hubModule.default(props("1")), `${hubPath} page one`).rejects.toThrow("unexpected notFound");
      await expect(hubModule.default(props("2junk")), `${hubPath} malformed page`).rejects.toThrow(
        "unexpected notFound",
      );
    }
  });

  it("redirects a legacy page query to its path, preserving unrelated and repeated query values", () => {
    const legacy = (query: string) => legacyHubPageRedirect("/blog", new URLSearchParams(query));

    expect(legacy("tag=sales")).toBeNull();
    expect(legacy("page=1&tag=sales&tag=crm&utm_source=proof")).toEqual({
      kind: "redirect",
      href: "/blog?tag=sales&tag=crm&utm_source=proof",
    });
    expect(legacy("page=3&utm_source=proof")).toEqual({
      kind: "redirect",
      href: "/blog/page/3?utm_source=proof",
    });
    expect(legacy("page=2")).toEqual({
      kind: "redirect",
      href: "/blog/page/2",
    });

    for (const invalid of ["page=2&page=3", "page=", "page=0", "page=01", "page=2junk", "page=9007199254740992"]) {
      expect(legacy(invalid), invalid).toEqual({ kind: "not-found" });
    }
  });

  it("renders crawlable previous, next, bucket, and current-page semantics", () => {
    const html = renderToStaticMarkup(
      createElement(HubPagination, {
        basePath: "/blog",
        label: "Blog",
        nextLabel: "Next page",
        page: 37,
        pageCount: 94,
        previousLabel: "Previous page",
      }),
    );
    const hrefs = renderedPagerHrefs("/blog", 37, 94);

    expect(html).toContain('<nav aria-label="Blog" class="w-full">');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('rel="prev"');
    expect(html).toContain('rel="next"');
    expect(hrefs).toContain("/blog/page/36");
    expect(hrefs).toContain("/blog/page/38");
    expect(hrefs).toContain("/blog/page/31");
    expect(hrefs).not.toContain("/blog/page/37");
  });

  it("keeps the square-root pager link budget sublinear at backlog scale", () => {
    const pageCount = hubPageCount(2_256);
    const maximumLinks = Math.max(
      ...Array.from({ length: pageCount }, (_, index) => renderedPagerHrefs("/blog", index + 1, pageCount).length),
    );

    expect(pageCount).toBe(63);
    expect(maximumLinks).toBeLessThanOrEqual(2 * Math.ceil(Math.sqrt(pageCount)) + 2);
    expect(hubPagerModel(1, pageCount).pageNumbers).toContain(57);
  });

  it("uses the default sequence to keep localized page membership aligned", () => {
    const reference = ["c", "a", "d", "b"].map((slug) => ({
      label: slug,
      url: `/items/${slug}`,
    }));
    const localized = ["b", "d", "a", "c"].map((slug) => ({
      label: `localized-${slug}`,
      url: `/items/${slug}`,
    }));
    const compare = (a: { slug: string }, b: { slug: string }) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

    expect(paginateLocalizedHubPages(reference, reference, 1, compare).items.map(({ slug }) => slug)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(paginateLocalizedHubPages(reference, localized, 1, compare).items.map(({ slug }) => slug)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("leaves out a page that is not published in a language and still reports a forgotten translation", () => {
    const pagesOf = (...slugs: string[]) => slugs.map((slug) => ({ url: `/items/${slug}` }));
    const compare = (a: { slug: string }, b: { slug: string }) => (a.slug < b.slug ? -1 : 1);
    const paginate = (localized: { url: string }[]) =>
      paginateLocalizedHubPages(pagesOf("a", "b", "c"), localized, 1, compare, (url) => url !== "/items/b");

    expect(paginate(pagesOf("c", "a")).items.map(({ slug }) => slug)).toEqual(["a", "c"]);
    expect(() => paginate(pagesOf("a"))).toThrow("Localized hub content is missing slug c");
  });

  it("partitions collections into complete, non-overlapping pages", () => {
    const slugs = Array.from({ length: 2 * HUB_PAGE_SIZE + 2 }, (_, index) => `slug-${index}`);
    const pages = Array.from({ length: hubPageCount(slugs.length) }, (_, index) => paginateHub(slugs, index + 1));

    expect(pages.flatMap(({ items }) => items)).toEqual(slugs);
    expect(pages.map(({ items }) => items.length)).toEqual([HUB_PAGE_SIZE, HUB_PAGE_SIZE, 2]);
    expect(() => paginateHub(slugs, 4)).toThrow(RangeError);
  });

  it("renders the real four hub page modules into complete slices and pager edges", async () => {
    const fixturePages = new Map<string, readonly { url: string }[]>([
      ["/blog", routeFixtures.blog],
      ["/compare", routeFixtures.compare],
      ["/features/all", routeFixtures.features],
      ["/for", routeFixtures.forPages],
    ]);

    for (const { detailPath, hubPath } of LANDING_HUBS) {
      const pageCount = hubPageCount((fixturePages.get(hubPath) ?? []).length);
      const expected = new Set((fixturePages.get(hubPath) ?? []).map(({ url }) => url));
      const renderedCards = new Set<string>();
      const graph = new Map<string, string[]>();

      for (let page = 1; page <= pageCount; page++) {
        const html = await renderProductionHub(hubPath, page);
        const document = new JSDOM(html).window.document;
        const cards = hrefsIn(document, HUB_CARD_LINKS).filter((href) => href.startsWith(`${detailPath}/`));
        const pager = hrefsIn(document, "nav a[href]").filter((href) => isPagerHref(href, hubPath));

        expect(cards.length, `${hubPath} page ${page} card count`).toBeLessThanOrEqual(HUB_PAGE_SIZE);
        expect(new Set(cards).size, `${hubPath} page ${page} repeats a card`).toBe(cards.length);
        for (const href of cards) {
          expect(renderedCards.has(href), `${hubPath} repeats ${href} across pages`).toBe(false);
          renderedCards.add(href);
        }
        graph.set(hubPageHref(hubPath, page), [...cards, ...pager]);
      }

      expect(renderedCards, `${hubPath} did not render its complete collection`).toEqual(expected);
      const depths = clickDepths(graph, hubPath);
      for (const href of expected) {
        expect(depths.get(href), `${href} is not reachable through the production pager`).toBeLessThanOrEqual(3);
      }
    }
  });

  it("lists on the first page of the blog every published article under its topic, and no other", async () => {
    const { document } = new JSDOM(await renderProductionHub("/blog", 1)).window;
    const topicLinks = (page: Document) =>
      [...page.querySelectorAll('section[aria-labelledby^="topic-"] a')].map((link) => [
        link.getAttribute("href"),
        link.textContent,
      ]);

    expect(document.getElementById("topic-claude")?.textContent).toBe("Claude and MCP");
    expect(topicLinks(document)).toEqual([["/blog/claude-crm", "Claude CRM"]]);
    expect(topicLinks(new JSDOM(await renderProductionHub("/blog", 2)).window.document)).toEqual([]);
  });

  it.each([
    ["/compare", ["/blog/crm-comparison", "/blog/crm-cost"]],
    ["/for", ["/blog/crm-for-small-business", "/blog/best-crm-startups"]],
  ] as const)(
    "shows the related pages of %s on its first page only, each in every language",
    async (hubPath, hrefs) => {
      const related = async (page: number) =>
        hrefsIn(new JSDOM(await renderProductionHub(hubPath, page)).window.document, "[data-related]");

      expect(await related(1)).toEqual(hrefs);
      expect(await related(2)).toEqual([]);
      for (const locale of CONTENT_LOCALES)
        expect(
          hrefs.filter((href) => !isMarketingPathPublished(locale, href)),
          locale,
        ).toEqual([]);
    },
  );

  it("reserves every static public route from landing-page slug collisions", () => {
    const problems: string[] = [];

    for (const locale of CONTENT_LOCALES) {
      const slugsByHub = new Map(
        LANDING_HUBS.map(({ collection, hubPath }) => [hubPath, collectionSlugs(collection, locale)] as const),
      );
      problems.push(...landingRouteCollisions(slugsByHub).map((problem) => `${locale} ${problem}`));
    }

    expect(problems, `landing pages hidden behind static routes:\n${problems.join("\n")}`).toEqual([]);
    expect(landingRouteCollisions(new Map([["/features/all", ["all"]]]))).toEqual([
      "/features/all collides with a static public route",
    ]);
  });

  it(`models the pager topology needed for a ${CLICK_BOUND}-click bound at 2,256 items`, () => {
    const pageCount = hubPageCount(2_256);
    const graph = buildPagerGraph("/blog", pageCount);
    const depths = clickDepths(graph, "/blog");
    const worstListPage = Math.max(
      ...Array.from({ length: pageCount }, (_, index) => depths.get(hubPageHref("/blog", index + 1)) ?? Infinity),
    );

    expect(pageCount).toBe(63);
    expect(worstListPage).toBe(2);
    // Home -> hub (1), at most two actual pager hops, then detail card (1).
    expect(1 + worstListPage + 1).toBe(CLICK_BOUND);
  });

  it.skipIf(!E2E_BASE_URL)(
    "answers a signed-out request for a path no route serves with a 404, and keeps protected and unslugged app routes behind sign-in",
    async () => {
      for (const path of ["/en/this-page-does-not-exist", "/de/profile/nope", "/zz/nothing-here"]) {
        const response = await e2eResponse(path);
        expect(response.status, path).toBe(404);
        expect(response.headers.get("location"), path).toBeNull();
      }

      for (const path of [
        "/en/dashboard",
        "/en/records/30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001?tab=notes",
        "/en/settings/profile",
        "/en/w/small-business/records/30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001?tab=notes",
      ]) {
        const response = await e2eResponse(path);
        expect(response.status, path).toBe(307);
        const location = response.headers.get("location") ?? "";
        expect(location, path).toContain("/en/auth/signin?callbackURL=");
        expect(decodeURIComponent(location), path).toContain(path);
      }
    },
    60_000,
  );

  it.skipIf(!E2E_BASE_URL)(
    "answers every proxy-detected missing page with a server-rendered 404, not a soft 404",
    async () => {
      // Production served these with status 200 while `next start` answered 404: the proxy rewrote
      // them to Next's internal /_not-found route, which Vercel served as an ordinary page. Point
      // HUB_E2E_BASE_URL at a deployment to check the host rather than the local server.
      const expectations: [path: string, locale: RoutingLocale][] = [
        ["/xx", "en"],
        ["/zz/x", "en"],
        ["/en/blog/does-not-exist", "en"],
        ["/de/blog/does-not-exist", "de"],
        ["/en/compare/does-not-exist", "en"],
        ["/en/docs/openapi/does-not-exist", "en"],
        ["/en/blog/page/999", "en"],
        ["/de/features/all/page/999", "de"],
        ["/en/this-does-not-exist", "en"],
        ["/fr/x", "fr"],
      ];

      for (const [path, locale] of expectations) {
        const response = await e2eResponse(path);
        expect(response.status, path).toBe(404);
        expect(response.headers.get("location"), path).toBeNull();
        expect(response.headers.get("content-type"), path).toContain("text/html");

        const document = new JSDOM(await response.text()).window.document;
        expect(document.title, `${path} title`).toBe(NOT_FOUND_DOCUMENT_TITLES[locale]);
        expect(document.querySelector("h1"), `${path} heading`).not.toBeNull();
        expect(
          document.querySelector('meta[name="robots"]')?.getAttribute("content"),
          `${path} robots metadata`,
        ).toContain("noindex");
        expect(document.querySelector('link[rel="canonical"]'), `${path} canonical`).toBeNull();
      }
    },
    60_000,
  );

  it.skipIf(!E2E_BASE_URL)(
    "negotiates unprefixed content paths like the root, by the reader's language",
    async () => {
      for (const path of ["/docs", "/docs/self-hosting", "/blog?page=2", "/pricing"]) {
        for (const [acceptLanguage, locale] of [
          ["de-DE,de;q=0.9", "de"],
          [undefined, DEFAULT_LOCALE],
        ] as const) {
          const response = await e2eResponse(path, {
            headers: acceptLanguage ? { "accept-language": acceptLanguage } : {},
          });
          expect(response.status, `${path} ${acceptLanguage ?? ""} transport`).toBe(307);
          expect(response.headers.get("vary"), `${path} vary`).toBe("accept-language, cookie");
          expect(
            sameOriginPath(response.headers.get("location") ?? "", E2E_BASE_URL as string),
            `${path} ${acceptLanguage ?? ""}`,
          ).toBe(buildLocalePath(locale, path));
        }
      }

      const root = await e2eResponse("/", {
        headers: { "accept-language": "de-DE,de;q=0.9" },
      });
      expect(root.status, "the x-default root negotiates").toBe(307);
      expect(sameOriginPath(root.headers.get("location") ?? "", E2E_BASE_URL as string)).toBe("/de");
    },
    60_000,
  );

  it.skipIf(!E2E_BASE_URL)(
    "crawls the production server output, metadata, semantic pagination outcomes, sitemap, and every localized detail route",
    async () => {
      const graph = new Map<string, string[]>();
      const details: string[] = [];
      const memberships = new Map<string, string[]>();
      let maxCards = 0;
      let maxHtmlBytes = 0;

      for (const locale of CONTENT_LOCALES) {
        const homePath = buildLocalePath(locale, "/");
        const home = await e2eResponse(homePath);
        expect(home.status, homePath).toBe(200);
        const homeHtml = await home.text();
        maxHtmlBytes = Math.max(maxHtmlBytes, Buffer.byteLength(homeHtml));
        const homeDocument = new JSDOM(homeHtml).window.document;
        const renderedHeaderLinks = new Set(
          hrefsIn(homeDocument, "header a[href]")
            .map((href) => sameOriginPath(href, E2E_BASE_URL as string))
            .filter((href): href is string => Boolean(href)),
        );
        for (const path of PRIORITY_NAV_PATHS) {
          expect(renderedHeaderLinks, `${locale} header is missing ${path} in server HTML`).toContain(
            buildLocalePath(locale, path),
          );
        }
        // The menu and the footer lead to the feature pages through the list on /features, not through a hub.
        const featuresPath = buildLocalePath(locale, "/features");
        const listPaths = new Set([
          featuresPath,
          ...LANDING_HUBS.map(({ hubPath }) => buildLocalePath(locale, hubPath)),
        ]);
        graph.set(
          homePath,
          hrefsIn(homeDocument, "a[href]")
            .map((href) => sameOriginPath(href, E2E_BASE_URL as string))
            .filter((href): href is string => Boolean(href && listPaths.has(href))),
        );
        const features = await e2eResponse(featuresPath);
        expect(features.status, featuresPath).toBe(200);
        graph.set(
          featuresPath,
          hrefsIn(new JSDOM(await features.text()).window.document, "#all-features a[href]")
            .map((href) => sameOriginPath(href, E2E_BASE_URL as string))
            .filter((href): href is string => Boolean(href)),
        );

        const publishedFooterDetails = new Set<string>();
        const expectedFooterDetails = new Set<string>(
          FOOTER_UTILITY_DETAIL_PATHS.map((path) => buildLocalePath(locale, path)),
        );
        for (const { collection, detailPath } of LANDING_HUBS) {
          const slugs = collectionSlugs(collection, locale);
          for (const slug of slugs) {
            publishedFooterDetails.add(buildLocalePath(locale, `${detailPath}/${slug}`));
          }
          if (!(collection in FOOTER_RENDERED_COLLECTION_SIZE)) continue;

          const footerCollection = collection as keyof typeof FOOTER_RENDERED_COLLECTION_SIZE;
          for (const slug of selectFooterSlugs(
            footerCollection,
            slugs,
            FOOTER_RENDERED_COLLECTION_SIZE[footerCollection],
          )) {
            expectedFooterDetails.add(buildLocalePath(locale, `${detailPath}/${slug}`));
          }
        }
        const renderedFooterDetails = hrefsIn(homeDocument, "footer a[href]")
          .map((href) => sameOriginPath(href, E2E_BASE_URL as string))
          .filter((href): href is string => Boolean(href && publishedFooterDetails.has(href)))
          .sort();
        expect(renderedFooterDetails, `${locale} rendered footer landing links`).toEqual(
          [...expectedFooterDetails].sort(),
        );
        expect(new Set(renderedFooterDetails).size, `${locale} duplicate footer landing links`).toBe(
          renderedFooterDetails.length,
        );

        for (const { collection, detailPath, hubPath } of LANDING_HUBS) {
          const pageCount = publishedHubPageCount(collection);
          const expected = new Set(
            collectionSlugs(collection, locale).map((slug) => buildLocalePath(locale, `${detailPath}/${slug}`)),
          );
          const rendered = new Set<string>();

          for (let page = 1; page <= pageCount; page++) {
            const route = buildLocalePath(locale, hubPageHref(hubPath, page));
            const response = await e2eResponse(route);
            expect(response.status, route).toBe(200);
            const html = await response.text();
            maxHtmlBytes = Math.max(maxHtmlBytes, Buffer.byteLength(html));
            const document = new JSDOM(html).window.document;
            const detailPrefix = buildLocalePath(locale, `${detailPath}/`);
            const cards = hrefsIn(document, HUB_CARD_LINKS)
              .map((href) => sameOriginPath(href, E2E_BASE_URL as string))
              .filter((href): href is string => Boolean(href?.startsWith(detailPrefix)));
            const pager = hrefsIn(document, "nav a[href]")
              .map((href) => sameOriginPath(href, E2E_BASE_URL as string))
              .filter((href): href is string => Boolean(href && isPagerHref(href, buildLocalePath(locale, hubPath))));

            expect(cards.length, `${route} card count`).toBeGreaterThan(0);
            expect(cards.length, `${route} card count`).toBeLessThanOrEqual(HUB_PAGE_SIZE);
            expect(new Set(cards).size, `${route} duplicate cards`).toBe(cards.length);
            maxCards = Math.max(maxCards, cards.length);
            for (const card of cards) {
              expect(rendered.has(card), `${card} appears on multiple ${hubPath} pages`).toBe(false);
              rendered.add(card);
              details.push(card);
            }
            graph.set(route, [...cards, ...pager]);

            const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
            expect(canonical, `${route} canonical`).toBeDefined();
            const canonicalUrl = new URL(canonical as string, E2E_BASE_URL as string);
            expect(canonicalUrl.origin, `${route} canonical origin`).toBe(new URL(E2E_BASE_URL as string).origin);
            expect(pathWithQuery(canonicalUrl.href, E2E_BASE_URL as string), `${route} canonical`).toBe(route);
            expectHubRobots(document, hubPageIsNoindex(hubPath, page), route);

            const alternateLinks = [...document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')];
            const alternates = new Map(
              alternateLinks.map((link) => [
                link.getAttribute("hreflang"),
                pathWithQuery(link.href, E2E_BASE_URL as string),
              ]),
            );
            for (const link of alternateLinks) {
              expect(new URL(link.href, E2E_BASE_URL as string).origin, `${route} alternate canonical origin`).toBe(
                canonicalUrl.origin,
              );
            }
            if (hubPageIsNoindex(hubPath, page)) {
              expect(alternateLinks, `${route} noindex page alternates`).toEqual([]);
            } else {
              for (const alternateLocale of CONTENT_LOCALES) {
                expect(alternates.get(alternateLocale), `${route} ${alternateLocale} alternate`).toBe(
                  buildLocalePath(alternateLocale, hubPageHref(hubPath, page)),
                );
              }
              expect(alternates.get("x-default"), `${route} x-default alternate`).toBe(
                buildLocalePath("en", hubPageHref(hubPath, page)),
              );
            }

            memberships.set(
              `${locale}:${hubPath}:${page}`,
              cards.map((href) => href.split("/").at(-1) as string).sort(),
            );
          }

          expect(rendered, `${locale} ${hubPath} rendered membership`).toEqual(expected);

          const pageOne = await e2eResponse(`${buildLocalePath(locale, hubPath)}?page=1&utm_source=e2e&tag=a&tag=b`);
          expect(pageOne.status, `${locale} ${hubPath} page-one transport`).toBe(308);
          const pageOneLocation = await semanticRedirectPath(pageOne, `${locale} ${hubPath} page one`);
          expect(pageOneLocation).toBe(`${buildLocalePath(locale, hubPath)}?utm_source=e2e&tag=a&tag=b`);
          await expectCanonicalResponse(
            await e2eResponse(pageOneLocation),
            buildLocalePath(locale, hubPath),
            `${locale} ${hubPath} page one destination`,
            { noindex: hubPageIsNoindex(hubPath, 1) },
          );

          const legacyPage = await e2eResponse(`${buildLocalePath(locale, hubPath)}?page=2&utm_source=e2e`);
          expect(await semanticRedirectPath(legacyPage, `${locale} ${hubPath} legacy page query`)).toBe(
            `${buildLocalePath(locale, hubPageHref(hubPath, 2))}?utm_source=e2e`,
          );

          let invalidPageNumber = pageCount + 1;
          while (isRetiredRoutePath(`${hubPath}/page/${invalidPageNumber}`)) invalidPageNumber++;
          const invalidPage = await e2eResponse(buildLocalePath(locale, `${hubPath}/page/${invalidPageNumber}`));
          await expectSemanticNotFound(invalidPage, `${locale} ${hubPath} invalid page`, locale);
          const pageOnePath = await e2eResponse(buildLocalePath(locale, `${hubPath}/page/1`));
          await expectSemanticNotFound(pageOnePath, `${locale} ${hubPath} page one path`, locale);
        }

        const depths = clickDepths(graph, homePath);
        for (const detail of details.filter((path) => path.startsWith(`/${locale}/`))) {
          expect(depths.get(detail), `${detail} rendered click depth`).toBeLessThanOrEqual(CLICK_BOUND);
        }
      }

      for (const { collection, detailPath, hubPath } of LANDING_HUBS) {
        const pageCount = publishedHubPageCount(collection);
        for (let page = 1; page <= pageCount; page++) {
          const reference = memberships.get(`en:${hubPath}:${page}`);
          for (const locale of CONTENT_LOCALES) {
            expect(memberships.get(`${locale}:${hubPath}:${page}`), `${locale} ${hubPath} page ${page}`).toEqual(
              reference?.filter((slug) => isMarketingPathPublished(locale, `${detailPath}/${slug}`)),
            );
          }
        }
      }

      const malformed = await e2eResponse("/en/blog?page=2junk");
      await expectSemanticNotFound(malformed, "malformed page query", "en");
      const repeated = await e2eResponse("/en/blog?page=2&page=3");
      await expectSemanticNotFound(repeated, "repeated page query", "en");

      for (const partialLocale of PARTIAL_MARKETING_LOCALES) {
        const outOfScope = await e2eResponse(`/${partialLocale}/blog?page=1&utm_source=e2e`);
        await expectSemanticNotFound(outOfScope, `${partialLocale} hub outside its scope`, DEFAULT_LOCALE);
      }

      // Every application locale may publish marketing content; the fallback applies only while one does not.
      const appOnlyLocale = APP_LOCALES.find((locale) => !isMarketingLocale(locale));
      if (appOnlyLocale) {
        const appOnly = await e2eResponse(`/${appOnlyLocale}/blog?page=1&utm_source=e2e`);
        expect(appOnly.status).toBe(307);
        expect(sameOriginPath(appOnly.headers.get("location") ?? "", E2E_BASE_URL as string)).toBe(
          "/en/blog?page=1&utm_source=e2e",
        );
      }
      const contentLocalePageOne = await e2eResponse("/en/blog?page=1&utm_source=e2e");
      expect(contentLocalePageOne.status, "content-locale page-one transport").toBe(308);
      const finalLocation = await semanticRedirectPath(contentLocalePageOne, "content-locale page one");
      expect(finalLocation).toBe("/en/blog?utm_source=e2e");
      await expectCanonicalResponse(await e2eResponse(finalLocation), "/en/blog", "app-only locale destination");

      for (let offset = 0; offset < details.length; offset += 16) {
        await Promise.all(
          details.slice(offset, offset + 16).map(async (detail) => {
            const response = await e2eResponse(detail);
            expect(response.status, detail).toBe(200);
          }),
        );
      }

      const sitemapResponse = await e2eResponse("/sitemap.xml");
      expect(sitemapResponse.status).toBe(200);
      const sitemap = await sitemapResponse.text();
      const sitemapDocument = new JSDOM(sitemap, {
        contentType: "application/xml",
      }).window.document;
      const sitemapPaths = [...sitemapDocument.querySelectorAll("loc")].map((loc) => {
        const url = new URL(loc.textContent ?? "");
        return `${url.pathname}${url.search}`;
      });
      // Paginated hub pages and the list-only /features/all are noindex, so the sitemap lists none of them.
      expect(sitemapPaths.filter((path) => path.includes(`/${HUB_PAGE_SEGMENT}/`))).toEqual([]);
      expect(sitemapPaths.filter((path) => path.endsWith("/features/all"))).toEqual([]);

      const robotsResponse = await e2eResponse("/robots.txt");
      expect(robotsResponse.status).toBe(200);
      const robots = await robotsResponse.text();
      expect(robots).not.toContain("Crawl-delay");
      const hostname = new URL(E2E_BASE_URL as string).hostname;
      if (hostname === "localhost" || /^127(?:\.\d{1,3}){3}$/u.test(hostname)) expect(robots).toContain("Allow: /");
      else expect(robots).toContain("Disallow: /");
      expect(maxCards).toBe(HUB_PAGE_SIZE);
      expect(maxHtmlBytes).toBeGreaterThan(0);
    },
    480_000,
  );
});
