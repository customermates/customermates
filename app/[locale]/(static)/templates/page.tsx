import type { Metadata } from "next";

import { getTranslations, setRequestLocale } from "next-intl/server";

import { TemplateHub } from "@/components/marketing/templates/template-hub";
import { generateTemplatesHubMetadata } from "@/features/templates/template-metadata";
import { enableMarketingLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: StaticLocaleProps): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("TemplatePages");

  return generateTemplatesHubMetadata(locale, {
    description: t("hubMetaDescription"),
    title: t("hubMetaTitle"),
  });
}

export default async function TemplatesHubPage({ params }: StaticLocaleProps) {
  const locale = await enableMarketingLocale(params, "/templates");

  return <TemplateHub locale={locale} />;
}
