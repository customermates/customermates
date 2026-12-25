import type { PUBLIC_ROUTES_SEO } from "@/i18n/routing";

import { ROUTE_SOURCE_MAP } from "@/core/fumadocs/route-source-map";
import { templatePagesSource, templatesHubSource } from "@/features/templates/templates-source";

export const PUBLIC_ROUTE_SOURCES = {
  ...ROUTE_SOURCE_MAP,
  "/templates": {
    source: templatesHubSource,
    path: ["templates"],
  },
  "/templates/:slug": {
    source: templatePagesSource,
    path: [":slug"],
  },
} satisfies Record<
  keyof typeof ROUTE_SOURCE_MAP | (typeof PUBLIC_ROUTES_SEO)[number],
  { source: unknown; path: string[] }
>;
