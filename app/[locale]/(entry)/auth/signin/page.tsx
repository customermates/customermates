import type { Metadata } from "next";

import { getTranslations, setRequestLocale } from "next-intl/server";

import { SignInEntryForm } from "./sign-in-entry-form";

import { env } from "@/env";
import { BRAND_NAME } from "@/core/config/brand";
import { generateMetadataFromMeta } from "@/core/fumadocs/metadata";
import { buildPageMetadata } from "@/core/seo/page-metadata";
import { enabledSocialProviders } from "@/features/auth/better-auth";
import { CenteredCardPage } from "@/components/shared/centered-card-page";

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (env.APP_MODE === "demo") {
    const t = await getTranslations({ locale });
    return buildPageMetadata({
      title: t("DemoSignup.metaTitle"),
      description: t("DemoSignup.note"),
      imageText: { title: BRAND_NAME, description: "" },
      locale,
      noindex: true,
      publicPath: "/auth/signin",
    });
  }

  return generateMetadataFromMeta({ locale, route: "/auth/signin" });
}

export default async function SignInPage({ params }: Props) {
  setRequestLocale((await params).locale);

  return (
    <CenteredCardPage>
      <SignInEntryForm socialProviders={enabledSocialProviders} />
    </CenteredCardPage>
  );
}
