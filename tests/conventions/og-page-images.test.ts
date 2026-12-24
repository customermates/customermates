import type { Metadata } from "next";

import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: async ({ locale }: { locale: string }) => {
    const { default: messages } = (await import(`@/i18n/locales/${locale}.json`)) as {
      default: Record<string, Record<string, string>>;
    };
    return (key: string) => {
      const [namespace, name] = key.split(".");
      return messages[namespace][name];
    };
  },
}));

// The content files are compiled by the build only, so every collection stands in with pages of its own texts: one for
// each fixed route and two for the routes with a slug.
vi.mock("@/core/fumadocs/source", async () => {
  const { readFileSync } = await import("node:fs");
  const matches = (file: string, pattern: RegExp) =>
    [...readFileSync(file, "utf8").matchAll(pattern)].map(([, match]) => match);
  const names = matches("core/fumadocs/source.ts", /export const (\w+Source) = /gu);
  const slugs = ["first", "second", ...matches("core/fumadocs/route-source-map.ts", /path: \["([^":]+)"\]/gu)];
  const page = (name: string, slug: string, locale: string) => ({
    data: {
      description: `${name} ${slug} in ${locale}`,
      rootMetadata: { defaultDescription: `Home in ${locale}`, defaultTitle: `Homepage ${locale}` },
      title: `  ${name} ${slug} ${locale} ${"long ".repeat(slug === "second" ? 40 : 0)}`,
    },
    slugs: [slug],
  });
  return Object.fromEntries(
    names.map((name) => [
      name,
      {
        getPage: ([slug]: string[], locale: string) => page(name, slug, locale),
        getPages: (locale: string) => slugs.map((slug) => page(name, slug, locale)),
      },
    ]),
  );
});

import { isPageImagePath } from "@/app/og/page-image-paths";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { ROUTE_SOURCE_MAP } from "@/core/fumadocs/route-source-map";
import { homepageSource } from "@/core/fumadocs/source";
import { AD_LANDING_PAGES, type AdLandingSlug } from "@/core/marketing/ad-landing-pages";
import { adLandingMetadata } from "@/core/marketing/ad-landing-metadata";
import { buildHomepageMetadata } from "@/core/seo/homepage-metadata";
import { ogImagePath } from "@/core/seo/og-image-url";
import { articleSchema } from "@/core/seo/schemas";
import { getTemplateIndex } from "@/core/templates/template-index";
import { generateTemplatePageMetadata, generateTemplatesHubMetadata } from "@/core/templates/template-metadata";
import { MARKETING_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

const TEMPLATE_ROUTES = ["/templates", "/templates/:slug"];
const LINKS_A_PICTURE =
  /\b(?:ogImagePath|buildPageMetadata|buildHomepageMetadata|articleSchema|generateTemplatesHubMetadata)\(|\/og\/image\.png/u;

function imagePath(metadata: Metadata): string {
  const [image] = [metadata.openGraph?.images ?? []].flat();
  return typeof image === "string" ? image : String((image as { url: string }).url);
}

function metadataOf(build: () => Metadata): Metadata[] {
  try {
    return [build()];
  } catch (error) {
    if ((error as { digest?: string }).digest === "NEXT_HTTP_ERROR_FALLBACK;404") return [];
    throw error;
  }
}

async function refused(paths: string[]): Promise<string[]> {
  const accepted = await Promise.all(paths.map(isPageImagePath));
  return paths.filter((_, index) => !accepted[index]);
}

describe("preview pictures of our own pages", () => {
  it(
    "draws the picture every content page links",
    async () => {
      const paths = MARKETING_LOCALES.flatMap((locale) =>
        Object.entries(ROUTE_SOURCE_MAP)
          .filter(([route]) => route !== "/" && !TEMPLATE_ROUTES.includes(route))
          .flatMap(([route, { path, source }]) => {
            const parameter = path[0].startsWith(":") ? path[0].slice(1) : null;
            const slugs = parameter ? source.getPages(locale).map((page) => page.slugs.join("/")) : [null];
            return slugs.flatMap((slug) =>
              metadataOf(() =>
                generateMetadataFromMeta({
                  locale,
                  route: route as keyof typeof ROUTE_SOURCE_MAP,
                  ...(parameter && slug ? { params: { [parameter]: slug } } : {}),
                }),
              ).map(imagePath),
            );
          }),
      );

      expect(paths.length).toBeGreaterThan(200);
      expect(await refused(paths)).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("draws the pictures of the homepages, templates, advertising pages and articles", async () => {
    const homepages = MARKETING_LOCALES.flatMap((locale) => {
      const page = homepageSource.getPage(["homepage"], locale);
      if (!page) return [];
      const { rootMetadata } = page.data;
      return [imagePath(buildHomepageMetadata({ locale, rootMetadata, translatedLocales: [locale] }))];
    });
    const templates = MARKETING_LOCALES.flatMap((locale) => {
      const messages = JSON.parse(readFileSync(join(REPO_ROOT, `i18n/locales/${locale}.json`), "utf8")) as {
        TemplatePages: { hubMetaDescription: string; hubMetaTitle: string };
      };
      const { hubMetaDescription: description, hubMetaTitle: title } = messages.TemplatePages;
      return [
        ...metadataOf(() => generateTemplatesHubMetadata(locale, { description, title })),
        ...getTemplateIndex().flatMap(({ slug }) => metadataOf(() => generateTemplatePageMetadata(locale, slug))),
      ].map(imagePath);
    });
    const advertising = (Object.keys(AD_LANDING_PAGES) as AdLandingSlug[]).map((slug) =>
      imagePath(adLandingMetadata(slug)),
    );
    const articles = ROUTE_SOURCE_MAP["/blog/:slug"].source.getPages("en").map(({ data, slugs }) => {
      const { image } = articleSchema({
        datePublished: "2026-01-01",
        description: data.description ?? "",
        headline: data.title ?? "",
        locale: "en",
        slug: slugs[0],
      });
      const url = new URL(image[0]);
      return `${url.pathname}${url.search}`;
    });

    for (const paths of [homepages, templates, advertising, articles]) {
      expect(paths.length).toBeGreaterThan(0);
      expect(await refused(paths)).toEqual([]);
    }
  });

  it("does not draw a text that stands on none of our pages", async () => {
    expect(await isPageImagePath(ogImagePath(""))).toBe(true);
    const [page] = ROUTE_SOURCE_MAP["/pricing"].source.getPages("en");
    const { description, title } = page.data;
    expect(await isPageImagePath(ogImagePath(title ?? "", description))).toBe(true);
    expect(await isPageImagePath(ogImagePath(title ?? "", "Another text"))).toBe(false);
    expect(await isPageImagePath(ogImagePath("Another text", description))).toBe(false);
  });

  it(
    "knows every file that links a picture, so new texts are added to the accepted ones",
    () => {
      const callers = ["app", "components", "core", "ee", "features"]
        .flatMap((directory) =>
          walkFiles(join(REPO_ROOT, directory), (path) => /\.tsx?$/u.test(path) && !path.includes("/__tests__/")),
        )
        .filter((path) => LINKS_A_PICTURE.test(readFileSync(path, "utf8")))
        .map((path) => relative(REPO_ROOT, path))
        .sort();

      expect(
        callers,
        "Add the texts of a new file to collectPageImagePaths in app/og/page-image-paths.ts and a case above, then list it here",
      ).toEqual([
        "app/[locale]/(entry)/auth/signin/page.tsx",
        "app/[locale]/(static)/blog/[slug]/page.tsx",
        "app/[locale]/(static)/page.tsx",
        "app/[locale]/(static)/templates/page.tsx",
        "app/og/[...slug]/route.tsx",
        "app/og/page-image-paths.ts",
        "core/fumadocs/metadata.ts",
        "core/marketing/ad-landing-metadata.ts",
        "core/seo/homepage-metadata.ts",
        "core/seo/og-image-url.ts",
        "core/seo/page-metadata.ts",
        "core/seo/schemas.ts",
        "core/templates/template-metadata.ts",
      ]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
