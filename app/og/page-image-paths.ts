import { getTranslations } from "next-intl/server";

import { resolveCommercialTokensDeep } from "@/core/commercial/commercial-tokens";
import { ROUTE_SOURCE_MAP } from "@/core/fumadocs/route-source-map";
import { homepageSource } from "@/core/fumadocs/source";
import { AD_LANDING_LOCALE, AD_LANDING_PAGES } from "@/core/marketing/ad-landing-pages";
import { ogImagePath } from "@/core/seo/og-image-url";
import { getTemplateIndex } from "@/features/templates/template-index";
import { MARKETING_LOCALES } from "@/i18n/locale-registry";

let pageImagePaths: Promise<ReadonlySet<string>> | undefined;

async function collectPageImagePaths(): Promise<ReadonlySet<string>> {
  const sources = new Set(Object.values(ROUTE_SOURCE_MAP).map(({ source }) => source));
  const contentPages = MARKETING_LOCALES.flatMap((locale) =>
    [...sources].flatMap((source) =>
      source.getPages(locale).map(({ data }) => ogImagePath(data.title ?? "", data.description)),
    ),
  );
  const homepages = MARKETING_LOCALES.flatMap((locale) => {
    const page = homepageSource.getPage(["homepage"], locale);
    return page ? [ogImagePath(page.data.rootMetadata.defaultTitle, page.data.rootMetadata.defaultDescription)] : [];
  });
  const templatePages = getTemplateIndex().flatMap(({ locales }) =>
    Object.values(locales).flatMap((text) =>
      text?.page ? [ogImagePath(text.page.metaTitle, text.page.metaDescription)] : [],
    ),
  );
  const templateHubs = await Promise.all(
    MARKETING_LOCALES.map(async (locale) => {
      const t = await getTranslations({ locale });
      return ogImagePath(t("TemplatePages.hubMetaTitle"), t("TemplatePages.hubMetaDescription"));
    }),
  );
  const adPages = Object.values(resolveCommercialTokensDeep(AD_LANDING_PAGES, AD_LANDING_LOCALE)).map((page) =>
    ogImagePath(page.title, page.description),
  );

  return new Set([...contentPages, ...homepages, ...templatePages, ...templateHubs, ...adPages]);
}

export async function isPageImagePath(path: string): Promise<boolean> {
  if (path === ogImagePath("")) return true;
  pageImagePaths ??= collectPageImagePaths().catch((error: unknown) => {
    pageImagePaths = undefined;
    throw error;
  });
  return (await pageImagePaths).has(path);
}
