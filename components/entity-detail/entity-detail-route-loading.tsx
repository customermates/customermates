import { getTranslations } from "next-intl/server";

import { PageState } from "@/components/page-state/page-state";

import { EntityDetailPageSkeleton } from "./entity-detail-page-skeleton";

export async function EntityDetailRouteLoading() {
  const t = await getTranslations("PageState");
  return (
    <PageState
      background={<EntityDetailPageSkeleton showActivityPanel />}
      className="h-(--app-body-block)"
      label={t("loading")}
      state="loading"
    />
  );
}
