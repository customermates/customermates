import { WorkspaceGeneratorSection } from "../../components/workspace-generator-section";
import type { Metadata } from "next";
import type { ComponentProps, ReactNode } from "react";

import { notFound } from "next/navigation";
import { Calendar, ChevronLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { articleOfferTopic } from "../article-offer-topic";

import { IntlLink } from "@/i18n/navigation";
import { blogPostsSource, blogSource } from "@/core/fumadocs/source";
import { blogPostsBodySource } from "@/core/fumadocs/body-sources/blog-posts";
import { Footer } from "@/app/components/footer/footer";
import { ArticleOffer } from "@/components/marketing/article-offer";
import { HeadingText } from "@/components/marketing/heading-text";
import { LandingArticle } from "@/components/marketing/landing-article";
import { MarketingContainer } from "@/components/marketing/marketing-container";
import { PageEnding } from "@/components/marketing/page-ending";
import { ProductFilm } from "@/components/marketing/product-film";
import { Icon } from "@/components/shared/icon";
import { Badge } from "@/components/ui/badge";
import { JsonLd } from "@/components/seo/json-ld";
import { markdownBaseComponents } from "@/core/fumadocs/markdown-base-components";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { getMDXComponents } from "@/core/fumadocs/mdx-components";
import { ringOrder, selectRelatedSlugs } from "@/core/seo/related-selection";
import { AppImage } from "@/components/shared/app-image";
import { articleSchema, breadcrumbListSchema } from "@/core/seo/schemas";
import { formattingTagFor } from "@/i18n/locale-registry";
import { enableStaticLocale } from "@/i18n/static-locale";
import { localizedSlugParams } from "@/core/fumadocs/static-params";
import { resolvePageLastModified } from "@/core/seo/sitemap";

const SectionHeading = markdownBaseComponents.h2 as (props: ComponentProps<"h2">) => ReactNode;

export function generateStaticParams({ params }: { params: { locale: string } }) {
  return localizedSlugParams(blogPostsSource, params.locale, "slug");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;

  return generateMetadataFromMeta({
    locale,
    route: "/blog/:slug",
    params: { slug },
    type: "article",
  });
}

export default async function BlogPostPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const locale = await enableStaticLocale(params);

  const [{ slug }, t] = await Promise.all([params, getTranslations()]);
  const page = blogPostsBodySource.getPage([slug], locale);
  const blog = blogSource.getPage(["blog"], locale);

  if (!page || !blog) notFound();

  const MDX = page.data.body;
  const { hero, blogPost } = page.data;
  const { backToBlog, date, by, tags } = blogPost;
  const lastModified = resolvePageLastModified(page.data);
  const updated = lastModified && lastModified.getTime() > new Date(date).getTime() ? lastModified : undefined;
  const dateFormat = {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  } as const;
  const offer = blog.data.offers[articleOfferTopic(slug)];
  const firstSection = page.data.toc.find((item) => item.depth === 2)?.url;
  const components = getMDXComponents({
    h1: ({ children, id }) => (
      <span aria-hidden="true" className="sr-only" id={id}>
        {children}
      </span>
    ),
    h2: (props) => (
      <>
        {firstSection === `#${props.id}` ? (
          <ArticleOffer
            action={offer.action}
            buttonLeftHref={offer.buttonLeftHref}
            buttonLeftText={blog.data.hero.buttonLeftText}
            buttonRightHref={blog.data.hero.buttonRightHref}
            buttonRightText={blog.data.hero.buttonRightText}
            description={offer.description}
            hint={blog.data.hero.hint}
          />
        ) : null}

        <SectionHeading {...props} />
      </>
    ),
  });
  const postEntries = blogPostsSource
    .getPages(locale)
    .map((post) => ({ post, slug: post.url?.split("/").pop() ?? "" }))
    .filter((entry) => entry.slug.length > 0);
  const ringSlugs = ringOrder(
    postEntries,
    (entry) => entry.post.data.blogPost.tags?.[0] ?? "",
    (entry) => entry.slug,
  ).map((entry) => entry.slug);
  const fallbackRelatedHrefs = selectRelatedSlugs(slug, ringSlugs).map((related) => `/blog/${related}`);

  return (
    <div className="relative flex flex-col items-center justify-center">
      <JsonLd
        schema={articleSchema({
          authorName: blogPost.author,
          datePublished: new Date(blogPost.date).toISOString(),
          dateModified: updated ? new Date(updated).toISOString() : undefined,
          description: page.data.description,
          headline: page.data.title,
          locale,
          slug,
        })}
      />

      <JsonLd
        schema={breadcrumbListSchema([
          { name: t("StructuredData.breadcrumb.home"), path: `/${locale}` },
          {
            name: t("StructuredData.breadcrumb.blog"),
            path: `/${locale}/blog`,
          },
          { name: hero.title, path: `/${locale}/blog/${slug}` },
        ])}
      />

      <section className="relative isolate w-full overflow-hidden bg-background">
        <div aria-hidden className="mk-hero-light" data-align="start" />

        <MarketingContainer className="relative z-10">
          <header className="pt-14 pb-6 sm:pt-18 sm:pb-8 lg:grid lg:grid-cols-[minmax(0,96ch)_15rem] lg:justify-center lg:gap-6 lg:pt-24 lg:text-sm">
            <div className="min-w-0">
              <IntlLink className="text-meta inline-flex items-center hover:text-foreground" href="/blog">
                <Icon className="mr-2" icon={ChevronLeft} size="sm" />

                {backToBlog}
              </IntlLink>

              <div className="mt-8 max-w-5xl">
                <div>
                  <h1 className="mk-display m-0 max-w-[48rem]">
                    <HeadingText text={hero.title} />
                  </h1>

                  <p className="mk-lede mt-6">{hero.description}</p>

                  <div className="mt-7 flex flex-col gap-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:gap-4">
                    <time className="flex items-center gap-2 whitespace-nowrap" dateTime={new Date(date).toISOString()}>
                      <Icon icon={Calendar} size="md" />

                      {new Date(date).toLocaleDateString(formattingTagFor(locale), dateFormat)}
                    </time>

                    {updated ? (
                      <>
                        <span aria-hidden className="hidden sm:inline">
                          •
                        </span>

                        <time className="whitespace-nowrap" dateTime={new Date(updated).toISOString()}>
                          {t("Common.updatedOn", {
                            date: new Date(updated).toLocaleDateString(formattingTagFor(locale), dateFormat),
                          })}
                        </time>
                      </>
                    ) : null}

                    <span aria-hidden className="hidden sm:inline">
                      •
                    </span>

                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <AppImage
                        alt={t("ContactPage.form.founderName")}
                        className="size-4.5 min-h-4.5 min-w-4.5 shrink-0 rounded-full"
                        height={800}
                        sizes="18px"
                        src="benjamin-wagner.png"
                        width={800}
                      />

                      {by}
                    </span>
                  </div>

                  {tags.length > 0 ? (
                    <div className="mt-5 flex flex-wrap gap-2">
                      {tags.map((tag: string) => (
                        <Badge key={tag} className="h-[22px] rounded-md px-1.5 py-0.5 text-[11px]" variant="secondary">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </header>
        </MarketingContainer>
      </section>

      <LandingArticle founderContact items={page.data.toc}>
        <MDX components={components} />
      </LandingArticle>

      <WorkspaceGeneratorSection locale={locale} />

      <ProductFilm />

      <PageEnding
        cta={page.data.acquisition?.cta ?? blog.data.cta}
        relatedHrefs={page.data.relatedHrefs ?? page.data.acquisition?.relatedHrefs ?? fallbackRelatedHrefs}
      />

      <Footer />
    </div>
  );
}
