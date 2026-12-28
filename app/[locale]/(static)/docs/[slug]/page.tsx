import type { Metadata } from "next";

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { DocsPageActions } from "../components/docs-page-actions";
import { DocsPageHeader } from "../components/docs-page-header";

import { env } from "@/env";
import { LiveDemo } from "@/components/marketing/product-demo";
import { docsSource } from "@/core/fumadocs/source";
import { docsBodySource } from "@/core/fumadocs/body-sources/docs";
import { getDocsMDXComponents } from "@/core/fumadocs/mdx-components";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { docNavI18nKey } from "@/features/docs/docs-nav";
import { PageContainer } from "@/components/shared/page-container";
import { Toc } from "@/components/shared/toc";
import { TocDisclosure } from "@/components/shared/toc-disclosure";
import { Footer } from "@/app/components/footer/footer";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbListSchema } from "@/core/seo/schemas";
import { enableStaticLocale } from "@/i18n/static-locale";
import { localizedSlugParams } from "@/core/fumadocs/static-params";

export function generateStaticParams({ params }: { params: { locale: string } }) {
  return localizedSlugParams(docsSource, params.locale, "slug");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  return generateMetadataFromMeta({ locale, route: "/docs/:slug", params: { slug } });
}

export default async function DocPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const locale = await enableStaticLocale(params);

  const { slug } = await params;
  const page = docsBodySource.getPage([slug], locale);

  if (!page) notFound();

  const t = await getTranslations();
  const navKey = docNavI18nKey(slug);
  const headline = page.data.heading ?? (navKey ? t(navKey) : page.data.title);

  const MDX = page.data.body;
  const components = getDocsMDXComponents();
  const markdownUrl = `/${locale}/raw/docs/${slug}.md`;
  const mcpUrl = `${env.BASE_URL}/api/v1/mcp`;

  return (
    <>
      <JsonLd
        schema={breadcrumbListSchema([
          { name: t("StructuredData.breadcrumb.home"), path: `/${locale}` },
          { name: t("DocsSidebar.introduction"), path: `/${locale}/docs` },
          { name: headline, path: `/${locale}/docs/${slug}` },
        ])}
      />

      <PageContainer className="relative [--toc-anchor-offset:1rem] [--toc-viewport-offset:8.125rem]">
        <DocsPageHeader
          description={page.data.description}
          markdownUrl={markdownUrl}
          mcpUrl={mcpUrl}
          title={headline}
        />

        <TocDisclosure items={page.data.toc} />

        {page.data.demo && <LiveDemo {...page.data.demo} />}

        <Toc actions={<DocsPageActions markdownUrl={markdownUrl} mcpUrl={mcpUrl} />} items={page.data.toc}>
          <div className="-mx-1 min-w-0 overflow-x-clip px-1 print:overflow-visible [--table-sticky-top:-1rem] md:[--table-sticky-top:-1.5rem] prose prose-sm prose-neutral dark:prose-invert max-w-none [&_.fd-codeblock]:mx-0 [&_.fd-codeblock]:w-full [&_pre]:mx-0 [&_pre]:w-full">
            <MDX components={components} />
          </div>
        </Toc>

        <Footer className="-mx-4 -mb-4 w-auto md:-mx-6 md:-mb-6" />
      </PageContainer>
    </>
  );
}
