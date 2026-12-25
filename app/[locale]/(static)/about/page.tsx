import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { Footer } from "@/app/components/footer/footer";
import { LandingArticle } from "@/components/marketing/landing-article";
import { MarketingHero } from "@/components/marketing/marketing-hero";
import { JsonLd } from "@/components/seo/json-ld";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { getMDXComponents } from "@/core/fumadocs/mdx-components";
import { aboutBodySource } from "@/core/fumadocs/body-sources/about";
import { founderProfileSchema } from "@/core/seo/schemas";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return generateMetadataFromMeta({ locale, route: "/about" });
}

export default async function AboutPage({ params }: StaticLocaleProps) {
  const locale = await enableStaticLocale(params);
  const page = aboutBodySource.getPage(["about"], locale);

  if (!page) notFound();

  const MDX = page.data.body;

  return (
    <div className="flex flex-col items-center justify-center">
      <JsonLd schema={founderProfileSchema(locale)} />

      <MarketingHero
        description={page.data.description}
        showOpenSourceBadge={false}
        title={page.data.heading ?? page.data.title}
      />

      <LandingArticle founderContact items={page.data.toc}>
        <MDX components={getMDXComponents()} />
      </LandingArticle>

      <Footer />
    </div>
  );
}
