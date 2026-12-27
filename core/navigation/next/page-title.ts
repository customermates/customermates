import "server-only";

import type { Metadata } from "next";

import { getTranslations } from "next-intl/server";

import { BRAND_NAME, TITLE_SUFFIX } from "@/core/config/brand";

export const APP_TITLE = { template: `%s${TITLE_SUFFIX}`, default: BRAND_NAME } as const;

export function pageTitle(labelKey: string) {
  return async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations();
    return { title: t(labelKey) };
  };
}
