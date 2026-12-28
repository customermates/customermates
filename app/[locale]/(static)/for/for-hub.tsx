import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Footer } from "@/app/components/footer/footer";
import { HubPagination } from "@/components/marketing/hub-pagination";
import { RelatedSection } from "@/components/marketing/related-section";
import { HubGrid, type HubGridGroup, type HubGridItem } from "@/components/marketing/hub-grid";
import { CTASection } from "@/components/marketing/cta-section";
import { JsonLd } from "@/components/seo/json-ld";
import { featurePagesSource, forPagesSource, forSource } from "@/core/fumadocs/source";
import { hubPageCountForSource, paginateLocalizedHubPages, resolveHubPageSegment } from "@/core/seo/hub-pagination";
import { breadcrumbListSchema } from "@/core/seo/schemas";
import { SOLUTION_CATALOG, type SolutionGroup, type SolutionId } from "@/core/solutions/solution-catalog";
import {
  DEFAULT_LOCALE,
  type MarketingLocale,
  formattingTagFor,
  isContentLocale,
  isMarketingPathPublished,
  marketingLocaleOrDefault,
} from "@/i18n/locale-registry";

const AUDIENCE_ARTICLES = [
  "/blog/crm-for-independent-consultants",
  "/blog/crm-for-small-business",
  "/blog/best-crm-startups",
] as const;

const INDUSTRY_SOLUTIONS: ReadonlySet<SolutionId> = new Set(["agencies", "consultants"]);

function landingItem(landingPath: string, locale: MarketingLocale): HubGridItem | null {
  const [, base, slug] = landingPath.split("/");
  if (!slug) return null;

  if (base === "for") {
    const page = forPagesSource.getPage([slug], locale);
    return page ? { description: page.data.description, href: landingPath, name: page.data.industryName } : null;
  }

  if (base === "features") {
    const page = featurePagesSource.getPage([slug], locale);
    return page ? { description: page.data.description, href: landingPath, name: page.data.featureName } : null;
  }

  return null;
}

function solutionItems(group: SolutionGroup, locale: MarketingLocale): HubGridItem[] {
  return SOLUTION_CATALOG.filter(
    (entry) => entry.group === group && !INDUSTRY_SOLUTIONS.has(entry.id) && entry.publicLocales.includes(locale),
  ).flatMap((entry) => landingItem(entry.landingPath, locale) ?? []);
}

export function forHubSolutionGroups(locale: MarketingLocale, titles: Record<SolutionGroup, string>): HubGridGroup[] {
  return [
    { id: "team", items: solutionItems("team", locale), title: titles.team },
    { id: "workflow", items: solutionItems("workflow", locale), title: titles.workflow },
  ];
}

export function forHubPageCount(): number {
  return hubPageCountForSource(forPagesSource);
}

export function forHubPageFromSegment(raw: string): number {
  const resolution = resolveHubPageSegment(raw, forHubPageCount());

  if (resolution.kind === "not-found") notFound();

  return resolution.page;
}

export async function renderForHub(rawLocale: string, pageNumber: number) {
  const locale = marketingLocaleOrDefault(rawLocale);
  const page = forSource.getPage(["for"], locale);

  if (!page) notFound();

  const t = await getTranslations();
  const collator = new Intl.Collator(formattingTagFor(locale));
  const referenceCollator = new Intl.Collator(formattingTagFor(DEFAULT_LOCALE));

  const localizedPages = forPagesSource.getPages(locale);
  const referencePages = isContentLocale(locale) ? forPagesSource.getPages(DEFAULT_LOCALE) : localizedPages;
  const referenceOrder = isContentLocale(locale) ? referenceCollator : collator;
  const paginated = paginateLocalizedHubPages(referencePages, localizedPages, pageNumber, (a, b) =>
    referenceOrder.compare(a.page.data.industryName, b.page.data.industryName),
  );
  const groups = forHubSolutionGroups(locale, { team: t("ForHub.byTeam"), workflow: t("ForHub.byWorkflow") });
  const groupedHrefs = new Set(groups.flatMap((group) => group.items.map((item) => item.href)));
  const items: HubGridItem[] = paginated.items
    .map(({ page: p, slug }): HubGridItem => {
      return {
        description: p.data.description,
        href: `/for/${slug}`,
        name: p.data.industryName,
      };
    })
    .filter((item) => !groupedHrefs.has(item.href))
    .sort((a, b) => collator.compare(a.name, b.name));

  return (
    <div className="flex flex-col items-center justify-center">
      <JsonLd
        schema={breadcrumbListSchema([
          { name: t("StructuredData.breadcrumb.home"), path: `/${locale}` },
          {
            name: t("StructuredData.breadcrumb.industries"),
            path: `/${locale}/for`,
          },
        ])}
      />

      <HubGrid
        groups={paginated.page === 1 ? groups : []}
        hero={page.data.hero}
        items={items}
        resultsTitle={paginated.page === 1 ? t("ForHub.allGuides") : undefined}
        shortTitle={
          pageNumber > 1
            ? t("Common.pageTitle", { page: pageNumber, title: t("StructuredData.breadcrumb.industries") })
            : undefined
        }
      />

      <HubPagination
        basePath="/for"
        label={page.data.title}
        nextLabel={t("Common.table.nextPage")}
        page={paginated.page}
        pageCount={paginated.pageCount}
        previousLabel={t("Common.table.previousPage")}
      />

      {paginated.page === 1 ? (
        <RelatedSection hrefs={AUDIENCE_ARTICLES.filter((href) => isMarketingPathPublished(locale, href))} />
      ) : null}

      <CTASection {...page.data.cta} />

      <Footer />
    </div>
  );
}
