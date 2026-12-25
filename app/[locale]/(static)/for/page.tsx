import type { Metadata } from "next";

import { renderForHub } from "./for-hub";

import { generateHubMetadata } from "@/core/seo/hub-metadata";
import { enableMarketingLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: StaticLocaleProps): Promise<Metadata> {
  const { locale } = await params;
  return generateHubMetadata("/for", locale, 1);
}

export default async function ForHubPage({ params }: StaticLocaleProps) {
  const locale = await enableMarketingLocale(params, "/for");
  return renderForHub(locale, 1);
}
