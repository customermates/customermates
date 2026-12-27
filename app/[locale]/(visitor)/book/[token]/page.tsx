import type { Metadata } from "next";

import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { PublicBookingUnavailable, PublicBookingView } from "./public-booking-view";

import { getReadPublicBookingInteractor } from "@/core/di";
import { visitorKey } from "@/core/network/visitor-key";
import { TOKEN_PAGE_METADATA } from "@/core/seo/noindex-metadata";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("PublicBooking.pageTitle"), ...TOKEN_PAGE_METADATA };
}

export default async function PublicBookingPage({ params }: Props) {
  const { token } = await params;
  const result = await getReadPublicBookingInteractor().invoke({ token, visitor: await visitorKey() });

  if (result.status === "available") return <PublicBookingView page={result.page} token={token} />;

  if (result.status === "rateLimited") return <PublicBookingUnavailable rateLimited />;
  notFound();
}
