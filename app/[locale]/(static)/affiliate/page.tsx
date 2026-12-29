import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { Footer } from "@/app/components/footer/footer";
import { ComparisonTable } from "@/components/marketing/comparison-table";
import { FAQSection } from "@/components/marketing/faq-section";
import { CTASection } from "@/components/marketing/cta-section";
import { LandingHero } from "@/components/marketing/landing-hero";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { affiliateSource } from "@/core/fumadocs/source";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return generateMetadataFromMeta({ locale, route: "/affiliate" });
}

export default async function AffiliatePage({ params }: StaticLocaleProps) {
  const locale = await enableStaticLocale(params);
  const page = affiliateSource.getPage(["affiliate"], locale);

  if (!page) notFound();

  return (
    <div className="flex flex-col items-center justify-center">
      <LandingHero hero={{ ...page.data.hero, showOpenSourceBadge: false }} />

      <ComparisonTable sections={page.data.comparison.sections} title={page.data.comparison.title} />

      <FAQSection {...page.data.faq} />

      <CTASection {...page.data.cta} />

      <Footer />
    </div>
  );
}
