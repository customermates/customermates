import { notFound } from "next/navigation";

import { WorkspaceGeneralView } from "../components/general/workspace-general-view";

import {
  getGetPasskeysInteractor,
  getGetPublicLinkSettingsInteractor,
  getGetRecordConfirmationSettingsInteractor,
  getGetWorkspaceBrandInteractor,
  getGetWorkspaceDeletionInteractor,
  getGetWorkspaceLeaveInteractor,
  getListMyWorkspacesInteractor,
} from "@/core/di";
import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";
import { PageContainer } from "@/components/shared/page-container";
import { SettingsPage } from "@/components/shared/settings-page";
import { unwrapPage } from "@/core/validation/next/unwrap-page";
import { PASSKEYS_BEFORE_A_RULE } from "@/features/record-confirmation/record-confirmation.schema";

export const generateMetadata = pageTitle("SettingsNav.general");

export default async function WorkspaceGeneralPage() {
  await requireAccess();

  const [workspaces, leave, deletion, publicLinks, brand, confirmation, { passkeys }] = await Promise.all([
    unwrapPage(getListMyWorkspacesInteractor().invoke()),
    unwrapPage(getGetWorkspaceLeaveInteractor().invoke()),
    unwrapPage(getGetWorkspaceDeletionInteractor().invoke()),
    unwrapPage(getGetPublicLinkSettingsInteractor().invoke()),
    unwrapPage(getGetWorkspaceBrandInteractor().invoke()),
    unwrapPage(getGetRecordConfirmationSettingsInteractor().invoke()),
    unwrapPage(getGetPasskeysInteractor().invoke()),
  ]);
  const workspace = workspaces.find((candidate) => candidate.isCurrent);
  if (!workspace) notFound();

  return (
    <PageContainer>
      <SettingsPage>
        <WorkspaceGeneralView
          brand={brand}
          confirmation={confirmation}
          deleteRefusal={deletion.refusal}
          leaveRefusal={leave.refusal}
          needsPasskeys={passkeys.length < PASSKEYS_BEFORE_A_RULE}
          publicLinks={publicLinks}
          workspace={workspace}
        />
      </SettingsPage>
    </PageContainer>
  );
}
