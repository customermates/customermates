import { DashboardPageView } from "./components/dashboard-page-view";

import { PageContainer } from "@/components/shared/page-container";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { readSurfaceParams } from "@/core/data-view/next/read-surface-params";
import {
  getDiscoverRecordTypesInteractor,
  getGetExampleRecordsNoticeInteractor,
  getGetUnfinishedSetupInteractor,
  getGetWidgetsInteractor,
} from "@/core/di";
import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const generateMetadata = pageTitle("NavigationBar.dashboard");

export default async function DashboardPage({ searchParams }: Props) {
  await requireAccess();

  const params = await readSurfaceParams(SURFACE.dashboard, searchParams);
  const [dashboard, recordTypes, unfinishedSetup, examples] = await Promise.all([
    unwrapPage(getGetWidgetsInteractor().invoke({ viewId: params.viewId })),
    unwrapPage(getDiscoverRecordTypesInteractor().invoke({ includeEmbedded: true, page: 1, pageSize: 25 })),
    unwrapPage(getGetUnfinishedSetupInteractor().invoke()),
    unwrapPage(getGetExampleRecordsNoticeInteractor().invoke()),
  ]);

  return (
    <PageContainer padded={false}>
      <DashboardPageView
        dashboard={dashboard}
        examples={examples}
        recordTypes={recordTypes}
        unfinishedSetup={unfinishedSetup}
      />
    </PageContainer>
  );
}
