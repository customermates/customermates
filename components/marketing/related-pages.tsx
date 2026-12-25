import type { ReactNode } from "react";

import { getLocale, getTranslations } from "next-intl/server";

import { LinkCard } from "@/components/marketing/link-card";
import {
  blogPostsSource,
  comparePagesSource,
  docsSource,
  featurePagesSource,
  forPagesSource,
} from "@/core/fumadocs/source";
import { compareDisplayTitle } from "@/core/seo/compare-title";
import { pagePublicationOptions } from "@/features/templates/template-deployment";
import { templateVisibilityBySlug } from "@/features/templates/template-publication";
import { DEFAULT_LOCALE, isMarketingPathPublished } from "@/i18n/locale-registry";
import { type RelatedRouteSegment, type RelatedTargetResolver, resolveRelatedTarget } from "./related-target";

const RELATED_SEGMENTS: Record<RelatedRouteSegment, RelatedTargetResolver> = {
  blog: (slug, locale) => {
    const page = blogPostsSource.getPage([slug], locale);
    if (!page) return null;

    return {
      description: page.data.description,
      title: page.data.title,
    };
  },
  compare: (slug, locale, alternativeTitle) => {
    const page = comparePagesSource.getPage([slug], locale);
    if (!page) return null;

    return {
      description: page.data.description,
      title: compareDisplayTitle(
        slug,
        page.data.competitorName,
        page.data.comparison?.competitor2Name,
        alternativeTitle,
      ),
    };
  },
  docs: (slug, locale) => {
    const page = docsSource.getPage([slug], locale);
    if (!page) return null;

    return {
      description: page.data.description,
      title: page.data.title,
    };
  },
  features: (slug, locale) => {
    const page = featurePagesSource.getPage([slug], locale);
    if (!page) return null;

    return {
      description: page.data.description,
      title: page.data.featureName,
    };
  },
  for: (slug, locale) => {
    const page = forPagesSource.getPage([slug], locale);
    if (!page) return null;

    return {
      description: page.data.description,
      title: page.data.industryName,
    };
  },
  templates: (slug, locale) => {
    const found = templateVisibilityBySlug(slug, locale, pagePublicationOptions());
    if (found?.visibility !== "indexed") return null;

    return {
      description: found.locale.page?.metaDescription ?? found.locale.summary,
      title: found.locale.name,
    };
  },
};

export async function RelatedPages({ children }: { children: ReactNode }) {
  const t = await getTranslations();

  return (
    <section>
      <h2 className="mk-heading">{t("Common.relatedPages")}</h2>

      <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</ul>
    </section>
  );
}

export async function RelatedPage({ href }: { href: string }) {
  const [pageLocale, t] = await Promise.all([getLocale(), getTranslations()]);
  const locale = isMarketingPathPublished(pageLocale, href) ? pageLocale : DEFAULT_LOCALE;
  const target = resolveRelatedTarget(
    href,
    locale,
    (competitor) => t("ComparePage.alternativeTitle", { competitor }),
    RELATED_SEGMENTS,
  );

  const segment = href.slice(1).split("/", 1)[0] as RelatedRouteSegment;
  const category = {
    blog: t("StructuredData.breadcrumb.blog"),
    compare: t("StructuredData.breadcrumb.compare"),
    docs: t("NavigationBar.docs"),
    features: t("StructuredData.breadcrumb.features"),
    for: t("StructuredData.breadcrumb.industries"),
    templates: t("TemplatePages.breadcrumbTemplates"),
  }[segment];

  return (
    <li>
      <LinkCard heading="h3" href={href} meta={category} text={target.description} title={target.title} />
    </li>
  );
}
