import { Resource } from "@/generated/prisma";

import { RolesPageView } from "../components/role/roles-page-view";

import { getGetRolesInteractor } from "@/core/di";
import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";
import { readSurfaceParams } from "@/core/data-view/next/read-surface-params";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { PageContainer } from "@/components/shared/page-container";
import { unwrapPage } from "@/core/validation/next/unwrap-page";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const generateMetadata = pageTitle("SettingsNav.roles");

export default async function CompanyRolesPage({ searchParams }: Props) {
  await requireAccess({ resource: Resource.users });

  const roleParams = await readSurfaceParams(SURFACE.roles, searchParams);
  const roles = await unwrapPage(getGetRolesInteractor().invoke(roleParams));

  return (
    <PageContainer padded={false}>
      <RolesPageView initialRoles={roles} />
    </PageContainer>
  );
}
