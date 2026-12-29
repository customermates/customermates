import { redirect } from "next/navigation";

import { CenteredCardPage } from "@/components/shared/centered-card-page";
import { pageTitle } from "@/core/navigation/next/page-title";
import { WORKSPACE_LANDING_PATH } from "@/core/navigation/workspace-paths";
import { appRedirectHref } from "@/features/auth/next/app-redirect";
import { requireAccountState } from "@/features/auth/next/require";

import { LegalUpdateView } from "./components/legal-update-view";

export const generateMetadata = pageTitle("LegalUpdateView.title");

export default async function LegalUpdatePage() {
  const resolution = await requireAccountState(["allowed", "legal"]);
  const status = resolution.legalStatus;

  if (!status) redirect(await appRedirectHref(WORKSPACE_LANDING_PATH));

  const contractDue = status.contractNoticeSent && !status.contractAccepted && status.effectiveAt;
  if (!contractDue && !status.subscriptionMove) redirect(await appRedirectHref(WORKSPACE_LANDING_PATH));

  return (
    <CenteredCardPage className="animate-page-result-in motion-reduce:animate-none">
      <LegalUpdateView status={status} />
    </CenteredCardPage>
  );
}
