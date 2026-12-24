import type { TemplatePublicationOptions } from "./template-publication";

import { DEFAULT_LOCALE } from "@/i18n/locale-registry";
import { buildLocalePath } from "@/i18n/locale-paths";

import { getTemplateIndex } from "./template-index";
import { indexedPageSlugs } from "./template-publication";
import { templatePagePath } from "./templates-source";

export function templateLlmsLines(baseUrl: string, options: TemplatePublicationOptions = {}): string[] {
  const index = options.index ?? getTemplateIndex();
  const items = indexedPageSlugs(DEFAULT_LOCALE, { ...options, index }).flatMap((slug) => {
    const entry = index.find((candidate) => candidate.slug === slug);
    const text = entry?.locales[DEFAULT_LOCALE];
    if (!text?.page) return [];
    const url = `${baseUrl}${buildLocalePath(DEFAULT_LOCALE, templatePagePath(slug))}`;
    return [`- [${text.name}](${url}): ${text.page.metaDescription}`];
  });

  return items.length > 0 ? ["## Templates", ...items, ""] : [];
}
