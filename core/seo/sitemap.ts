import type { MetadataRoute } from "next";
import type { MarketingLocale } from "@/i18n/locale-registry";

import { buildLocalePath } from "@/i18n/locale-paths";

import { buildAlternateLanguages } from "./alternates";

export type LocalizedRoute = {
  locale: MarketingLocale;
  routePath: string;
  lastModified?: Date;
};

type SitemapPageData = { blogPost?: { date?: Date | string; updated?: Date | string }; lastModified?: Date };

function parsedDate(value: Date | string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);

  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function resolvePageLastModified(data: object): Date | undefined {
  const { blogPost, lastModified } = data as SitemapPageData;

  if (!blogPost) return parsedDate(lastModified);

  const published = parsedDate(blogPost.date);
  if (!published) return undefined;

  return latestDate([published, parsedDate(blogPost.updated), parsedDate(lastModified)]);
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function resolvePostUpdate(data: object): Date | undefined {
  const published = parsedDate((data as SitemapPageData).blogPost?.date);
  const lastModified = resolvePageLastModified(data);

  return published && lastModified && utcDay(lastModified) > utcDay(published) ? lastModified : undefined;
}

export function latestDate(dates: readonly (Date | undefined)[]): Date | undefined {
  return dates.reduce<Date | undefined>(
    (latest, date) => (date && (!latest || date > latest) ? date : latest),
    undefined,
  );
}

export function assembleSitemap(localizedRoutes: readonly LocalizedRoute[], baseUrl: string): MetadataRoute.Sitemap {
  const localesByRoutePath = new Map<string, MarketingLocale[]>();

  for (const { routePath, locale } of localizedRoutes) {
    const known = localesByRoutePath.get(routePath);
    if (known) {
      if (!known.includes(locale)) known.push(locale);
      continue;
    }
    localesByRoutePath.set(routePath, [locale]);
  }

  return localizedRoutes.map(({ locale, routePath, lastModified }) => {
    const languages = buildAlternateLanguages(routePath, localesByRoutePath.get(routePath) ?? [], baseUrl);

    return {
      url: `${baseUrl}${buildLocalePath(locale, routePath)}`,
      ...(lastModified ? { lastModified } : {}),
      ...(languages ? { alternates: { languages } } : {}),
    };
  });
}
