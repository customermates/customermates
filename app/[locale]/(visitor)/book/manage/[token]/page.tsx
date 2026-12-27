import type { Metadata } from "next";

import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { PublicBookingUnavailable } from "../../[token]/public-booking-view";

import { PublicBookingManageView } from "./public-booking-manage-view";

import { getReadPublicBookingManageInteractor } from "@/core/di";
import { visitorKey } from "@/core/network/visitor-key";
import { TOKEN_PAGE_METADATA } from "@/core/seo/noindex-metadata";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("PublicBooking.manageTitle"), ...TOKEN_PAGE_METADATA };
}

export default async function PublicBookingManagePage({ params }: Props) {
  const { token } = await params;
  const result = await getReadPublicBookingManageInteractor().invoke({
    manageToken: token,
    visitor: await visitorKey(),
  });

  if (result.status === "found") return <PublicBookingManageView booking={result.booking} manageToken={token} />;

  if (result.status === "rateLimited") return <PublicBookingUnavailable rateLimited />;
  notFound();
}
