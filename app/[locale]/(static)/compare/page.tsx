import type { Metadata } from "next";

import { renderCompareHub } from "./compare-hub";

import { generateHubMetadata } from "@/core/seo/hub-metadata";
import { enableStaticLocale, type StaticLocaleProps } from "@/i18n/static-locale";

export async function generateMetadata({ params }: StaticLocaleProps): Promise<Metadata> {
  const { locale } = await params;
  return generateHubMetadata("/compare", locale, 1);
}

export default async function CompareHubPage({ params }: StaticLocaleProps) {
  const locale = await enableStaticLocale(params);
  return renderCompareHub(locale, 1);
}
