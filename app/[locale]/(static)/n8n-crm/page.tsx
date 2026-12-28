import type { Metadata } from "next";

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { AutomationHero } from "./components/automation-hero";
import { AutomationDemo } from "./components/automation-demo";
import { AutomationBenefits } from "./components/automation-benefits";

import { CTASection } from "@/components/marketing/cta-section";
import { FAQSection } from "@/components/marketing/faq-section";
import { FeatureSection } from "@/components/marketing/feature-section";
import { Footer } from "@/app/components/footer/footer";
import { JsonLd } from "@/components/seo/json-ld";
import { OverviewLinks } from "@/components/marketing/overview-links";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { automationSource } from "@/core/fumadocs/source";
import { breadcrumbListSchema } from "@/core/seo/schemas";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return generateMetadataFromMeta({ locale, route: "/n8n-crm" });
}

export default async function AutomationPage({ params }: StaticLocaleProps) {
  const locale = await enableStaticLocale(params);

  const t = await getTranslations("StructuredData.breadcrumb");
  const automationPage = automationSource.getPage(["automation"], locale);

  if (!automationPage) notFound();

  const { architecture, hero, benefits, features, faq, cta } = automationPage.data;

  return (
    <div className="flex flex-col items-center justify-center">
      <JsonLd
        schema={breadcrumbListSchema([
          { name: t("home"), path: `/${locale}` },
          { name: "n8n CRM", path: `/${locale}/n8n-crm` },
        ])}
      />

      <AutomationHero {...hero} />

      <AutomationDemo architecture={architecture} />

      <AutomationBenefits benefitsSection={benefits} />

      <FeatureSection {...features} />

      <FAQSection {...faq} />

      <div className="px-5">
        <OverviewLinks path="/n8n-crm" />
      </div>

      <CTASection {...cta} />

      <Footer />
    </div>
  );
}
