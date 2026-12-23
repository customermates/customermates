import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { BaseFeaturesSection } from "./components/base-features-section";
import { FeaturePagesSection } from "./components/feature-pages-section";
import { WhyFeaturesSection } from "./components/why-features-section";
import { SolutionStageSection } from "../components/solution-stage-section";

import { Footer } from "@/app/components/footer/footer";
import { LandingHero } from "@/components/marketing/landing-hero";
import { ProductFilm } from "@/components/marketing/product-film";
import { CTASection } from "@/components/marketing/cta-section";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { featuresSource } from "@/core/fumadocs/source";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return generateMetadataFromMeta({ locale, route: "/features" });
}

export default async function FeaturesPage({ params }: StaticLocaleProps) {
  const locale = await enableStaticLocale(params);
  const page = featuresSource.getPage(["features"], locale);

  if (!page) notFound();

  const cta = page.data.cta;
  const features = page.data.features;
  const hero = page.data.hero;
  const why = page.data.why;

  return (
    <div className="flex flex-col items-center justify-center">
      <LandingHero hero={hero} />

      <ProductFilm />

      <SolutionStageSection locale={locale} solutionId="smb" />

      {features.map((section, index) => (
        <BaseFeaturesSection key={section.title} index={index} {...section} />
      ))}

      <FeaturePagesSection locale={locale} />

      <WhyFeaturesSection {...why} />

      <CTASection {...cta} />

      <Footer />
    </div>
  );
}
