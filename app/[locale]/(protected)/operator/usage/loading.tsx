import { getTranslations } from "next-intl/server";

import { PageState } from "@/components/page-state/page-state";
import { PageContainer } from "@/components/shared/page-container";

import { OperatorUsagePageSkeleton } from "../components/usage/operator-usage-page-skeleton";

export default async function Loading() {
  const t = await getTranslations("PageState");

  return (
    <PageContainer>
      <PageState
        background={<OperatorUsagePageSkeleton />}
        className="h-(--app-body-block)"
        label={t("loading")}
        state="loading"
      />
    </PageContainer>
  );
}
