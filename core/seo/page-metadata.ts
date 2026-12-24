import type { Metadata } from "next";

import { env } from "@/env";
import { BRAND_NAME } from "@/core/config/brand";
import { brandedTitle } from "@/core/seo/branded-title";
import { NOINDEX_FOLLOW_ROBOTS } from "@/core/seo/noindex-metadata";
import { ogImagePath } from "@/core/seo/og-image-url";
import { buildLocalePath } from "@/i18n/locale-registry";

export type PageMetadataInput = {
  description: string;
  imageText?: { description: string; title: string };
  languages?: Record<string, string>;
  locale: string;
  noindex?: boolean;
  publicPath: string;
  title: string;
  type?: "article" | "website";
};

export function buildPageMetadata({
  description,
  languages,
  locale,
  noindex = false,
  publicPath,
  title,
  type = "website",
  imageText = { description, title },
}: PageMetadataInput): Metadata {
  const canonical = `${env.BASE_URL}${buildLocalePath(locale, publicPath)}`;
  const image = {
    alt: imageText.title,
    height: 630,
    url: ogImagePath(imageText.title, imageText.description),
    width: 1200,
  };

  const metadata: Metadata = {
    alternates: languages && !noindex ? { canonical, languages } : { canonical },
    ...(noindex ? { robots: NOINDEX_FOLLOW_ROBOTS } : {}),
    openGraph: {
      description,
      images: [image],
      siteName: BRAND_NAME,
      title,
      type,
      url: canonical,
    },
    twitter: {
      card: "summary_large_image",
      description,
      images: [image],
      title,
    },
    title: brandedTitle(title),
  };

  if (description) metadata.description = description;

  return metadata;
}
