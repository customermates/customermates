import type { Metadata } from "next";

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { ApiGroup } from "../components/api-group";
import { DocsPageHeader } from "../components/docs-page-header";
import { ApiOverviewSearch } from "../components/docs-search";
import { getDocMethod, getDocMethodColor, groupDocsByTag } from "../docs.utils";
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
import { DEFAULT_LOCALE, formattingTagFor } from "@/i18n/locale-registry";
import { stripLocalePrefix } from "@/i18n/locale-paths";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return generateMetadataFromMeta({ locale, route: "/docs/openapi" });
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
  const collator = new Intl.Collator(formattingTagFor(DEFAULT_LOCALE));
  const groups = groupDocsByTag(apiDocsSource.getPages(locale), (a, b) => collator.compare(a, b));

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

        <ApiOverviewSearch>
          <div className="flex flex-col gap-3" lang={DEFAULT_LOCALE}>
            {groups.map((group) => (
              <ApiGroup key={group.id} count={group.docs.length} id={group.id} title={group.title}>
                <div
                  className="grid gap-4 px-4 pb-4"
                  style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 400px), 1fr))" }}
                >
                  {group.docs.map((doc) => {
                    const method = getDocMethod(doc);

                    return (
                      <AppLink
                        key={doc.url}
                        className="interactive-surface block min-w-0 size-full scroll-mt-4 rounded-xl text-foreground hover:bg-hover"
                        href={stripLocalePrefix(doc.url)}
                        id={doc.slugs.join("/")}
                      >
                        <AppCard className="size-full min-w-0">
                          <AppCardBody>
                            <div className="flex items-center justify-between gap-2 min-w-0 max-md:items-start">
                              <h3 className="text-x-md text-left grow min-w-0 md:truncate">{doc.data.title}</h3>

                              {method && (
                                <AppChip
                                  className="uppercase shrink-0 max-md:mt-px"
                                  variant={getDocMethodColor(method)}
                                >
                                  {method}
                                </AppChip>
                              )}
                            </div>

                            <p className="text-x-sm text-subdued my-auto wrap-break-word">
                              {renderInlineCode(doc.data.description)}
                            </p>
                          </AppCardBody>
                        </AppCard>
                      </AppLink>
                    );
                  })}
                </div>
              </ApiGroup>
            ))}
          </div>
        </ApiOverviewSearch>

        <Footer className="-mx-4 -mb-4 w-auto md:-mx-6 md:-mb-6" />
      </PageContainer>
    </>
  );
}
