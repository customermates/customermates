import { getTranslations } from "next-intl/server";

import { PageState } from "@/components/page-state/page-state";
import { PageContainer } from "@/components/shared/page-container";

import { OperatorAuditPageSkeleton } from "../components/audit/operator-audit-page-skeleton";

export default async function Loading() {
  const t = await getTranslations("PageState");

  return (
    <PageContainer padded={false}>
      <PageState
        background={<OperatorAuditPageSkeleton />}
        className="h-(--app-body-block)"
        label={t("loading")}
        state="loading"
      />
    </PageContainer>
  );
}
