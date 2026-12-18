import type { Metadata } from "next";

import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { submitPublicFormAction } from "./actions";
import { PublicFormUnavailable } from "./public-form-unavailable";

import { PublicFormView } from "@/components/public-form/public-form-view";
import { getReadPublicFormInteractor } from "@/core/di";
import { visitorKey } from "@/core/network/visitor-key";
import { TOKEN_PAGE_METADATA } from "@/core/seo/noindex-metadata";
import { env } from "@/env";
import { buildLocalePath } from "@/i18n/locale-registry";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ token: string; locale: string }>;
  searchParams: Promise<{ embed?: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("PublicForm.pageTitle"), ...TOKEN_PAGE_METADATA };
}

export default async function PublicFormPage({ params, searchParams }: Props) {
  const [{ token, locale }, { embed }] = await Promise.all([params, searchParams]);
  const result = await getReadPublicFormInteractor().invoke({ token, visitor: await visitorKey() });
  if (result.status === "rateLimited") return <PublicFormUnavailable rateLimited />;
  if (result.status !== "available") notFound();

  const { form } = result;
  if (form.locale && form.locale !== locale)
    redirect(`${buildLocalePath(form.locale, `/f/${token}`)}${embed === "1" ? "?embed=1" : ""}`);

  const demo = env.APP_MODE === "demo";

  return (
    <PublicFormView
      demo={demo}
      embedded={embed === "1"}
      form={form}
      locale={locale}
      token={token}
      onSubmit={demo ? undefined : submitPublicFormAction}
    />
  );
}
