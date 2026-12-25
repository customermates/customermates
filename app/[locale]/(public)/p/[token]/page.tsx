import type { Metadata } from "next";

import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { PublicDashboardView } from "./public-dashboard-view";
import { PublicListView } from "./public-list-view";

import { UnavailableCard } from "@/components/shared/unavailable-card";
import { getReadPublicLinkInteractor } from "@/core/di";
import { visitorKey } from "@/core/network/visitor-key";
import { TOKEN_PAGE_METADATA } from "@/core/seo/noindex-metadata";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

async function read(token: string) {
  return getReadPublicLinkInteractor().invoke({ token, visitor: await visitorKey() });
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("PublicLink.pageTitle"), ...TOKEN_PAGE_METADATA };
}

export default async function PublicLinkPage({ params }: Props) {
  const { token } = await params;
  const result = await read(token);
  if (result.status === "available") {
    return "list" in result ? (
      <PublicListView list={result.list} token={token} />
    ) : (
      <PublicDashboardView dashboard={result.dashboard} token={token} />
    );
  }
  if (result.status !== "rateLimited") notFound();

  const t = await getTranslations();
  return (
    <UnavailableCard
      body={t("PublicLink.rateLimitedBody")}
      homeLabel={t("PublicLink.toHome")}
      subtitle={t("PublicLink.rateLimitedSubtitle")}
      title={t("PublicLink.rateLimitedTitle")}
    />
  );
}
