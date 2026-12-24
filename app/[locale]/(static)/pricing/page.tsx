import type { Metadata } from "next";

import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";

import { PricingSection } from "./components/pricing-section";
import { PricingComparisonTable } from "./components/pricing-comparison-table";

import { Footer } from "@/app/components/footer/footer";
import { CTASection } from "@/components/marketing/cta-section";
import { FAQSection } from "@/components/marketing/faq-section";
import { LandingHero } from "@/components/marketing/landing-hero";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { pricingSource } from "@/core/fumadocs/source";
import { JsonLd } from "@/components/seo/json-ld";
import { softwareApplicationSchema } from "@/core/seo/schemas";
import { enableMarketingLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return generateMetadataFromMeta({ locale, route: "/pricing" });
}

export default async function PricingPage({ params }: StaticLocaleProps) {
  await enableMarketingLocale(params, "/pricing");

  const locale = await getLocale();
  const page = pricingSource.getPage(["pricing"], locale);

  if (!page) notFound();

  return (
    <div className="flex flex-col items-center justify-center">
      <JsonLd
        schema={softwareApplicationSchema({
          description: page.data.description,
          locale,
        })}
      />

      <LandingHero
        hero={{
          ...page.data.cta,
          description: page.data.description,
          title: page.data.heading ?? page.data.title,
          titleAccent: page.data.titleAccent,
        }}
      />

      <MarketingSection spaceTop="small">
        <PricingSection {...page.data.pricing} />
      </MarketingSection>

      <PricingComparisonTable {...page.data.comparison} locale={locale} />

      <FAQSection faqs={page.data.faq.faqs} title={page.data.faq.title} />

      <CTASection {...page.data.cta} />

      <Footer />
    </div>
  );
}
