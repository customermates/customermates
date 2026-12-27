import { getGetNotificationsInteractor } from "@/core/di";
import { PageContainer } from "@/components/shared/page-container";
import { unwrapPage } from "@/core/validation/next/unwrap-page";
import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";

import { NOTIFICATIONS_PAGE_SIZE } from "./components/notifications-page-model";
import { NotificationsPageView } from "./components/notifications-page-view";

export const generateMetadata = pageTitle("NavigationBar.notifications");

export default async function NotificationsPage() {
  await requireAccess();

  const inbox = await unwrapPage(
    getGetNotificationsInteractor().invoke({ limit: NOTIFICATIONS_PAGE_SIZE, unreadOnly: false }),
  );

  return (
    <PageContainer className="scroll-pt-9" padded={false}>
      <NotificationsPageView initialInbox={inbox} />
    </PageContainer>
  );
}
