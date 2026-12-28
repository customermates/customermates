import type { Metadata } from "next";

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { cn } from "@/core/utils/cn";

import { getDocMethod, getDocMethodColor } from "../../docs.utils";
import { apiDocsSource } from "@/core/fumadocs/source";
import { apiDocsBodySource } from "@/core/fumadocs/body-sources/api-docs";
import { getApiMDXComponents } from "@/core/fumadocs/api-mdx-components";
import { PageContainer } from "@/components/shared/page-container";
import { AppLink } from "@/components/shared/app-link";
import { AppChip } from "@/components/chip/app-chip";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { FOCUS_PARTS_CLASS } from "@/components/ui/focus-parts";
import { Footer } from "@/app/components/footer/footer";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { formattingTagFor } from "@/i18n/locale-registry";
import { stripLocalePrefix } from "@/i18n/locale-paths";
import { enableStaticLocale } from "@/i18n/static-locale";
import { localizedSlugParams } from "@/core/fumadocs/static-params";

const REFERENCE_CLASS = cn(
  "[&_code]:before:content-none [&_code]:after:content-none [&_:is(h2,h3,h4)_a]:no-underline [--color-red-400:var(--destructive)]",
  "[&_[role=tablist]]:flex-wrap [&_.overflow-auto.text-nowrap]:flex-wrap [&_.overflow-auto.text-nowrap]:text-wrap [&_.overflow-auto.text-nowrap]:wrap-anywhere",
  "[&_.fd-scroll-container:not(:focus-visible)]:max-md:mask-r-from-[calc(100%-var(--padding-right))]",
);

export function generateStaticParams({ params }: { params: { locale: string } }) {
  return localizedSlugParams(apiDocsSource, params.locale, "slug");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  return generateMetadataFromMeta({ locale, route: "/docs/openapi/:slug", params: { slug } });
}

export default async function OpenApiDocPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const locale = await enableStaticLocale(params);

  const { slug } = await params;
  const t = await getTranslations();
  const page = apiDocsBodySource.getPage([slug], locale);
  const collator = new Intl.Collator(formattingTagFor(locale));
  const apiDocs = [...apiDocsSource.getPages(locale)].sort((a, b) =>
    collator.compare(a.data.title ?? "", b.data.title ?? ""),
  );

  if (!page) notFound();

  const MDX = page.data.body;
  const components = getApiMDXComponents();

  return (
    <>
      <PageContainer className="relative">
        <div className="flex flex-row items-start">
          <aside className="hidden lg:flex w-72 shrink-0 self-start sticky top-0 h-full md:h-[calc(100dvh-8.125rem)] flex-col mr-6 print:hidden">
            <nav className="space-y-2 min-h-0 overflow-y-auto">
              <AppLink
                className={cn(
                  "block rounded-md px-2 py-1.5 transition-colors text-subdued hover:text-foreground hover:bg-accent no-underline",
                  FOCUS_EDGE_CLASS,
                )}
                href="/docs/openapi"
              >
                <span className="truncate text-sm">{t("NavigationBar.overview")}</span>
              </AppLink>

              {apiDocs.map((doc) => {
                const isSelected = doc.url === page.url;
                const method = getDocMethod(doc);

                return (
                  <AppLink
                    key={doc.url}
                    className={cn(
                      "block rounded-md px-2 py-1.5 transition-colors no-underline",
                      isSelected
                        ? "bg-primary/10 text-primary font-medium"
                        : "text-subdued hover:text-foreground hover:bg-accent",
                      FOCUS_EDGE_CLASS,
                    )}
                    href={stripLocalePrefix(doc.url)}
                  >
                    <span className="flex items-center justify-between gap-2 min-w-0">
                      <span className="truncate text-sm">{doc.data.title}</span>

                      {method && (
                        <AppChip className="uppercase shrink-0" size="sm" variant={getDocMethodColor(method)}>
                          {method}
                        </AppChip>
                      )}
                    </span>
                  </AppLink>
                );
              })}
            </nav>
          </aside>

          <div className="-mx-1 min-w-0 flex-1 flex flex-col overflow-x-hidden px-1 print:overflow-visible print:[&_.fd-scroll-container]:max-h-none">
            <header>
              <h1 className="text-x-3xl mb-4">{page.data.title}</h1>
            </header>

            <div
              className={cn(
                "prose prose-sm prose-neutral dark:prose-invert max-w-none [&_.fd-codeblock]:mx-0 [&_.fd-codeblock]:w-full [&_pre]:mx-0 [&_pre]:w-full print:[&_pre]:w-auto print:[&_pre]:whitespace-pre-wrap print:[&_pre]:wrap-anywhere",
                REFERENCE_CLASS,
                FOCUS_PARTS_CLASS,
              )}
            >
              <MDX components={components} />
            </div>
          </div>
        </div>

        <Footer className="-mx-4 -mb-4 w-auto md:-mx-6 md:-mb-6" />
      </PageContainer>
    </>
  );
}
