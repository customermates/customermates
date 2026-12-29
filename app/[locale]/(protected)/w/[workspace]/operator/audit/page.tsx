import { notFound } from "next/navigation";

import { OperatorAuditPageView } from "../components/audit/operator-audit-page-view";

import { getGetOperatorAuditLogsInteractor } from "@/core/di";
import { appErrorDetails } from "@/core/errors/app-errors";
import { readSurfaceParams } from "@/core/data-view/next/read-surface-params";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { PageContainer } from "@/components/shared/page-container";
import { pageTitle } from "@/core/navigation/next/page-title";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const generateMetadata = pageTitle("OperatorAudit.navigation");

export default async function OperatorAuditPage({ searchParams }: Props) {
  const auditParams = await readSurfaceParams(SURFACE.operatorAudit, searchParams);

  try {
    const audit = await unwrapPage(getGetOperatorAuditLogsInteractor().invoke(auditParams));

    return (
      <PageContainer padded={false}>
        <OperatorAuditPageView initialAudit={audit} />
      </PageContainer>
    );
  } catch (error) {
    if (appErrorDetails(error)) notFound();
    throw error;
  }
}
