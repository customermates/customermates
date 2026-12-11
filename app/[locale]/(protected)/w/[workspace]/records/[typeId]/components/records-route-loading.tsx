import { getTranslations } from "next-intl/server";

import { PageContainer } from "@/components/shared/page-container";
import { PageState } from "@/components/page-state/page-state";
import { RecordsPageSkeleton } from "./records-page-skeleton";

export async function RecordsRouteLoading() {
  const t = await getTranslations();
  return (
    <PageContainer padded={false}>
      <PageState background={<RecordsPageSkeleton />} label={t("PageState.loading")} state="loading" />
    </PageContainer>
  );
}
