import "server-only";

import type { Metadata } from "next";

import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";

import { BRAND_NAME, TITLE_SUFFIX } from "@/core/config/brand";

export const APP_TITLE = { template: `%s${TITLE_SUFFIX}`, default: BRAND_NAME } as const;

export function pageTitle(labelKey: string) {
  return async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations();
    return { title: t(labelKey) };
  };
}

export function openedTitle(opened: string, page: string): string {
  return `${opened} · ${page}`;
}

export async function isPrefetch(): Promise<boolean> {
  return (await headers()).has("next-router-prefetch");
}
