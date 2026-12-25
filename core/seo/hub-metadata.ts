import type { Metadata } from "next";
import type { LANDING_HUBS } from "./landing-hubs";

import { getTranslations } from "next-intl/server";

import { hubPageHref } from "./hub-pagination";

import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";

type HubPath = (typeof LANDING_HUBS)[number]["hubPath"];

export async function generateHubMetadata(path: HubPath, locale: string, page: number): Promise<Metadata> {
  const t = await getTranslations({ locale });
  const suffix = page > 1 ? t("Common.pageNumber", { page }) : undefined;

  return generateMetadataFromMeta({
    canonicalPath: hubPageHref(path, page),
    descriptionSuffix: suffix,
    locale,
    noindex: page > 1,
    route: path,
    titleSuffix: suffix,
  });
}
