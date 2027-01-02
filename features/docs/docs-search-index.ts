import type { ContentLocale } from "@/i18n/locale-registry";

import type { DocsSearchEntry, DocsSearchHeading } from "./docs-search";

import { getTableOfContents } from "fumadocs-core/content/toc";

import { apiDocsSource } from "@/core/fumadocs/source";
import { rawDocsManifest, withoutFrontmatter } from "@/features/mcp-tools/raw-docs-manifest";

import { apiGroupTitle, apiReferenceField } from "./api-reference";
import { DOC_NAV_GROUPS } from "./docs-nav";

function headingsOf(content: string): DocsSearchHeading[] {
  return getTableOfContents(withoutFrontmatter(content)).map(({ title, url }) => ({
    anchor: url.slice(1),
    title: String(title),
  }));
}

export function docsSearchIndex(locale: ContentLocale, label: (key: string) => string): DocsSearchEntry[] {
  const { docs } = rawDocsManifest();

  const guides = DOC_NAV_GROUPS.flatMap(({ items }) => items).map(({ i18nKey, slug }): DocsSearchEntry => {
    const page = docs[locale][slug || "intro-page"];
    return {
      headings: page && headingsOf(page.content),
      kind: "guide",
      name: label(i18nKey),
      path: slug ? `/docs/${slug}` : "/docs",
      title: page?.title,
    };
  });

  const endpoints = apiDocsSource.getPages(locale).map((page): DocsSearchEntry => {
    const operation = page.slugs.join("/");
    return {
      group: apiGroupTitle(apiReferenceField(page, "tag")),
      kind: "endpoint",
      name: page.data.title,
      path: `/docs/openapi/${operation}`,
      terms: `${operation} ${apiReferenceField(page, "route")}`,
    };
  });

  return [...guides, ...endpoints];
}
