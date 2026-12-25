import { Resource } from "@/generated/prisma";

import { ActivityPageView } from "../components/activity/activity-page-view";

import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";
import { PageContainer } from "@/components/shared/page-container";

export const generateMetadata = pageTitle("SettingsNav.activity");

export default async function CompanyActivityPage() {
  await requireAccess({ resource: Resource.activityLog });

  return (
    <PageContainer padded={false}>
      <ActivityPageView />
    </PageContainer>
  );
}
