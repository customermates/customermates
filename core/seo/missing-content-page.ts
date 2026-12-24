import { hubPageCount, resolveHubPageSegment } from "./hub-pagination";
import { HUB_PAGE_SEGMENT } from "./hub-pagination.config";
import { LANDING_HUBS } from "./landing-hubs";

import { DEFAULT_LOCALE } from "@/i18n/locale-registry";

export const NOT_FOUND_PAGE_PATH = "/_missing-page";

type ContentSlugCollection = "api" | "blog-posts" | "compare-pages" | "docs" | "feature-pages" | "for-pages";

export type ContentSlugManifest = Record<ContentSlugCollection, Record<string, readonly string[]>>;

function hubSegmentUnder(detailPath: string, hubPath: string): readonly string[] {
  return hubPath.startsWith(`${detailPath}/`) ? [hubPath.slice(detailPath.length + 1)] : [];
}

const DETAIL_ROUTES: readonly { base: string; collection: ContentSlugCollection; reserved: readonly string[] }[] = [
  ...LANDING_HUBS.map((hub) => ({
    base: hub.detailPath,
    collection: hub.collection,
    reserved: hubSegmentUnder(hub.detailPath, hub.hubPath),
  })),
  { base: "/docs", collection: "docs", reserved: ["openapi"] },
  { base: "/docs/openapi", collection: "api", reserved: [] },
];

const HUB_ROUTES: readonly { base: string; collection: ContentSlugCollection }[] = LANDING_HUBS.map((hub) => ({
  base: hub.hubPath,
  collection: hub.collection,
}));

function childSegment(path: string, base: string): string | null {
  if (!path.startsWith(`${base}/`)) return null;
  const rest = path.slice(base.length + 1);
  return rest && !rest.includes("/") ? rest : null;
}

export function isMissingContentPage(unprefixedPath: string, locale: string, manifest: ContentSlugManifest): boolean {
  const path = unprefixedPath.replace(/\/$/u, "");

  for (const { base, collection } of HUB_ROUTES) {
    const page = childSegment(path, `${base}/${HUB_PAGE_SEGMENT}`);
    if (page === null) continue;

    const pageCount = hubPageCount(manifest[collection][DEFAULT_LOCALE]?.length ?? 0);
    return resolveHubPageSegment(page, pageCount).kind === "not-found";
  }

  for (const { base, collection, reserved } of DETAIL_ROUTES) {
    const slug = childSegment(path, base);
    if (slug === null || reserved.includes(slug)) continue;

    return !(manifest[collection][locale] ?? []).includes(slug);
  }

  return false;
}
