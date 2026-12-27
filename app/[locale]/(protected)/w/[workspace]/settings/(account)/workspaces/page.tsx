import { WorkspacesPageView } from "../components/workspaces-page-view";

import { getListMyWorkspacesInteractor, getListWorkspaceLeavesInteractor } from "@/core/di";
import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";
import { PageContainer } from "@/components/shared/page-container";
import { SettingsPage } from "@/components/shared/settings-page";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

export const generateMetadata = pageTitle("SettingsNav.workspaces");

export default async function WorkspacesSettingsPage() {
  await requireAccess();

  const [workspaces, leaves] = await Promise.all([
    unwrapPage(getListMyWorkspacesInteractor().invoke()),
    unwrapPage(getListWorkspaceLeavesInteractor().invoke()),
  ]);

  return (
    <PageContainer>
      <SettingsPage>
        <WorkspacesPageView leaves={leaves} workspaces={workspaces} />
      </SettingsPage>
    </PageContainer>
  );
}
