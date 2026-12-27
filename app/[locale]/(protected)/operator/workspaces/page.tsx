import { notFound } from "next/navigation";

import { OperatorWorkspacesPageView } from "../components/workspaces/operator-workspaces-page-view";

import { getGetOperatorWorkspacesInteractor } from "@/core/di";
import { appErrorDetails } from "@/core/errors/app-errors";
import { readSurfaceParams } from "@/core/data-view/next/read-surface-params";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { PageContainer } from "@/components/shared/page-container";
import { pageTitle } from "@/core/navigation/next/page-title";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const generateMetadata = pageTitle("OperatorWorkspaces.navigation");

export default async function OperatorWorkspacesPage({ searchParams }: Props) {
  const workspaceParams = await readSurfaceParams(SURFACE.operatorWorkspaces, searchParams);

  try {
    const workspaces = await unwrapPage(getGetOperatorWorkspacesInteractor().invoke(workspaceParams));

    return (
      <PageContainer padded={false}>
        <OperatorWorkspacesPageView initialWorkspaces={workspaces} />
      </PageContainer>
    );
  } catch (error) {
    if (appErrorDetails(error)) notFound();
    throw error;
  }
}
