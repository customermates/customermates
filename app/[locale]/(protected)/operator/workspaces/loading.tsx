import { getTranslations } from "next-intl/server";

import { PageState } from "@/components/page-state/page-state";
import { PageContainer } from "@/components/shared/page-container";
import { DATA_VIEW_PAGE_HEIGHT_CLASS_NAME } from "@/components/data-view/data-view-geometry";

import { OperatorWorkspacesPageSkeleton } from "../components/workspaces/operator-workspaces-page-skeleton";

export default async function Loading() {
  const t = await getTranslations("PageState");

  return (
    <PageContainer padded={false}>
      <PageState
        background={<OperatorWorkspacesPageSkeleton />}
        className={DATA_VIEW_PAGE_HEIGHT_CLASS_NAME}
        label={t("loading")}
        state="loading"
      />
    </PageContainer>
  );
}
