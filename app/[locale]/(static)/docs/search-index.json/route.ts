import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { docsSearchIndex } from "@/features/docs/docs-search-index";
import { CONTENT_LOCALES, isContentLocale } from "@/i18n/locale-registry";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return CONTENT_LOCALES.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isContentLocale(locale)) notFound();

  const t = await getTranslations({ locale });

  return Response.json(docsSearchIndex(locale, t), { headers: { "X-Robots-Tag": "noindex" } });
}
