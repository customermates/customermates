import type { Metadata } from "next";

import { renderFeaturesAllHub } from "./features-all-hub";

import { generateHubMetadata } from "@/core/seo/hub-metadata";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: StaticLocaleProps): Promise<Metadata> {
  const { locale } = await params;
  return generateHubMetadata("/features/all", locale, 1);
}

export default async function FeaturesAllHubPage({ params }: StaticLocaleProps) {
  const locale = await enableStaticLocale(params);
  return renderFeaturesAllHub(locale, 1);
}
