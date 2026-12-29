import { notFound } from "next/navigation";

import { OperatorUsersPageView } from "../components/users/operator-users-page-view";

import { getGetOperatorUsersInteractor } from "@/core/di";
import { appErrorDetails } from "@/core/errors/app-errors";
import { readSurfaceParams } from "@/core/data-view/next/read-surface-params";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { PageContainer } from "@/components/shared/page-container";
import { pageTitle } from "@/core/navigation/next/page-title";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const generateMetadata = pageTitle("OperatorUsers.navigation");

export default async function OperatorUsersPage({ searchParams }: Props) {
  const userParams = await readSurfaceParams(SURFACE.operatorUsers, searchParams);

  try {
    const users = await unwrapPage(getGetOperatorUsersInteractor().invoke(userParams));

    return (
      <PageContainer padded={false}>
        <OperatorUsersPageView initialUsers={users} />
      </PageContainer>
    );
  } catch (error) {
    if (appErrorDetails(error)) notFound();
    throw error;
  }
}
