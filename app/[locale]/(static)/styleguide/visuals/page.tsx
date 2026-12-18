import type { Metadata } from "next";

import { StyleguideChapter } from "../components/styleguide-chapter";
import { VisualsChapter } from "../components/visuals-chapter";

import { assetLocaleFor } from "@/i18n/locale-registry";
import { enableStaticLocale } from "@/i18n/static-locale";

export const metadata: Metadata = {
  title: "Marketing visuals",
};

type Props = {
  params: Promise<{ locale: string }>;
};

export default async function VisualsPage({ params }: Props) {
  const locale = await enableStaticLocale(params);

  return (
    <StyleguideChapter chapter="visuals">
      <VisualsChapter locale={assetLocaleFor(locale)} />
    </StyleguideChapter>
  );
}
