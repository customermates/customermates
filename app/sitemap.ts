import type { MetadataRoute } from "next";
import type { LocalizedRoute } from "@/core/seo/sitemap";

import { notFound } from "next/navigation";

import { env } from "@/env";
import { assembleSitemap, latestDate, resolvePageLastModified } from "@/core/seo/sitemap";
import { hubPageCountForSource, hubPageHref } from "@/core/seo/hub-pagination";
import { LANDING_HUBS } from "@/core/seo/landing-hubs";
import { isRetiredRoutePath } from "@/core/seo/route-aliases";
import {
  MARKETING_LOCALES,
  isMarketingPathPublished,
  isPartialMarketingLocale,
  stripLocalePrefix,
} from "@/i18n/locale-registry";
import { SITEMAP_CONTENT_ROUTES, SITEMAP_EXTRA_CONTENT_ROUTES } from "@/i18n/routing";
import { ROUTE_SOURCE_MAP } from "@/core/fumadocs/route-source-map";

export const dynamic = "force-dynamic";

function collectLocalizedRoutes(): LocalizedRoute[] {
  const localizedRoutes: LocalizedRoute[] = [];
  const emitted = new Set<string>();

  const push = (route: LocalizedRoute) => {
    if (isPartialMarketingLocale(route.locale) || !isMarketingPathPublished(route.locale, route.routePath)) return;
    const key = `${route.locale}:${route.routePath}`;
    if (emitted.has(key)) return;
    emitted.add(key);
    localizedRoutes.push(route);
  };

  for (const locale of MARKETING_LOCALES) {
    for (const route of SITEMAP_CONTENT_ROUTES) {
      const routeMapping = ROUTE_SOURCE_MAP[route];

      if (route.includes(":")) {
        for (const page of routeMapping.source.getPages(locale)) {
          if (!page.url) continue;
          const routePath = stripLocalePrefix(page.url);
          if (isRetiredRoutePath(routePath)) continue;
          push({
            locale,
            routePath,
            lastModified: resolvePageLastModified(page.data),
          });
        }
        continue;
      }

      if (isRetiredRoutePath(route)) continue;

      const page = routeMapping.source.getPage(routeMapping.path, locale);
      if (!page) continue;

      const listedPosts = route === "/blog" ? ROUTE_SOURCE_MAP["/blog/:slug"].source.getPages(locale) : [];
      push({
        locale,
        routePath: route,
        lastModified: latestDate([
          resolvePageLastModified(page.data),
          ...listedPosts.map((post) => resolvePageLastModified(post.data)),
        ]),
      });
    }

    for (const route of SITEMAP_EXTRA_CONTENT_ROUTES) {
      const routeMapping = ROUTE_SOURCE_MAP[route];
      const page = routeMapping.source.getPage(routeMapping.path, locale);
      if (!page) continue;

      push({
        locale,
        routePath: route,
        lastModified: resolvePageLastModified(page.data),
      });
    }

    for (const hub of LANDING_HUBS) {
      const source = ROUTE_SOURCE_MAP[hub.detailRoute].source;
      const pageCount = hubPageCountForSource(source);

      for (let page = 2; page <= pageCount; page++) {
        push({
          locale,
          routePath: hubPageHref(hub.hubPath, page),
        });
      }
    }
  }

  return localizedRoutes;
}

export default function sitemap(): MetadataRoute.Sitemap {
  if (env.APP_MODE === "self-hosted") notFound();

  return assembleSitemap(collectLocalizedRoutes(), env.BASE_URL);
}
