import type { Metadata } from "next";

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { DocsPageHeader } from "../components/docs-page-header";
import { getDocMethod, getDocMethodColor } from "../docs.utils";
import { env } from "@/env";
import { apiDocsSource, apiOverviewSource } from "@/core/fumadocs/source";
import { docNavI18nKey } from "@/features/docs/docs-nav";
import { PageContainer } from "@/components/shared/page-container";
import { Alert } from "@/components/shared/alert";
import { AppLink } from "@/components/shared/app-link";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppChip } from "@/components/chip/app-chip";
import { Footer } from "@/app/components/footer/footer";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";
import { stripLocalePrefix } from "@/i18n/locale-paths";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return generateMetadataFromMeta({ locale, route: "/docs/openapi" });
}

const GROUPS_ORDER = ["contact", "organization", "deal", "service", "task", "user"] as const;

function getDocsGroupKey(title: string | undefined): string {
  const titleLower = title?.toLowerCase();
  if (!titleLower) return "Other";
  for (const group of GROUPS_ORDER) if (titleLower.includes(group)) return group;
  return "Other";
}

function sortDocGroupEntries<T>(entries: [string, T][]): [string, T][] {
  return [...entries].sort(([groupA], [groupB]) => {
    const indexA = GROUPS_ORDER.indexOf(groupA as (typeof GROUPS_ORDER)[number]);
    const indexB = GROUPS_ORDER.indexOf(groupB as (typeof GROUPS_ORDER)[number]);

    if (indexA === -1 && indexB === -1) return groupA < groupB ? -1 : groupA > groupB ? 1 : 0;
    if (indexA === -1) return 1;
    if (indexB === -1) return -1;
    return indexA - indexB;
  });
}

function renderInlineCode(text: string) {
  return text.split("`").map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className="markdown-code">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

export default async function OpenApiOverviewPage({ params }: StaticLocaleProps) {
  const locale = await enableStaticLocale(params);
  const t = await getTranslations();
  const page = apiOverviewSource.getPage(["openapi"], locale);

  if (!page) notFound();

  const navKey = docNavI18nKey("openapi");
  const headline = page.data.heading ?? (navKey ? t(navKey) : page.data.title);

  const docs = apiDocsSource.getPages(locale);
  const groupedDocs = docs.reduce<
    Record<string, Array<{ description: string; method?: string; title: string; url: string }>>
  >((acc, doc) => {
    const groupKey = getDocsGroupKey(doc.data.title);
    const method = getDocMethod(doc);

    if (!acc[groupKey]) acc[groupKey] = [];
    acc[groupKey].push({
      description: doc.data.description ?? "",
      method,
      title: doc.data.title ?? "",
      url: stripLocalePrefix(doc.url),
    });
    return acc;
  }, {});

  const docsOverviewItems = sortDocGroupEntries(Object.entries(groupedDocs)).flatMap(([, items]) => items);

  return (
    <>
      <PageContainer className="relative">
        <DocsPageHeader description={page.data.description} mcpUrl={`${env.BASE_URL}/api/v1/mcp`} title={headline} />

        <Alert variant="warning">
          <p className="text-x-sm">{t("DocsPage.liveDataAlert")}</p>
        </Alert>

        {locale !== DEFAULT_LOCALE && (
          <Alert variant="info">
            <p className="text-x-sm">{t("DocsPage.englishOnlyAlert")}</p>
          </Alert>
        )}

        <div
          className="grid gap-5"
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
          }}
        >
          {docsOverviewItems.map((doc) => (
            <AppLink
              key={doc.url}
              className="interactive-surface block min-w-0 size-full rounded-xl text-foreground hover:bg-hover"
              href={doc.url}
            >
              <AppCard className="size-full min-w-0">
                <AppCardBody>
                  <div className="flex items-center justify-between gap-2 min-w-0 max-md:items-start">
                    <h2 className="text-x-md text-left grow min-w-0 md:truncate">{doc.title}</h2>

                    {doc.method && (
                      <AppChip className="uppercase shrink-0 max-md:mt-px" variant={getDocMethodColor(doc.method)}>
                        {doc.method}
                      </AppChip>
                    )}
                  </div>

                  <p className="text-x-sm text-subdued my-auto wrap-break-word">{renderInlineCode(doc.description)}</p>
                </AppCardBody>
              </AppCard>
            </AppLink>
          ))}
        </div>

        <Footer className="-mx-4 -mb-4 w-auto md:-mx-6 md:-mb-6" />
      </PageContainer>
    </>
  );
}
