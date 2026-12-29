import { ProfileSettingsForm } from "../components/profile-settings-form";

import { NotificationNoticeToast } from "../components/notification-notice-toast";
import { NotificationPreferencesCard } from "../components/notification-preferences-card";
import { PasskeysSection } from "../components/passkeys-section";

import {
  getAuthService,
  getGetNotificationPreferencesInteractor,
  getGetPasskeysInteractor,
  getGetUserDetailsInteractor,
} from "@/core/di";
import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";
import { resolveRequestAccountState } from "@/features/auth/next/resolve-account-state";
import { PageContainer } from "@/components/shared/page-container";
import { SettingsPage } from "@/components/shared/settings-page";
import { unwrapPage } from "@/core/validation/next/unwrap-page";
import { env } from "@/env";

export const generateMetadata = pageTitle("SettingsNav.profile");

export default async function ProfileSettingsPage() {
  await requireAccess();

  const [userDetails, account, notificationPreferences, passkeys] = await Promise.all([
    unwrapPage(getGetUserDetailsInteractor().invoke()),
    resolveRequestAccountState(),
    unwrapPage(getGetNotificationPreferencesInteractor().invoke()),
    unwrapPage(getGetPasskeysInteractor().invoke()),
  ]);

  const emailVerified = account.emailVerified ?? false;

  return (
    <PageContainer>
      <SettingsPage>
        <NotificationNoticeToast preferences={notificationPreferences.preferences} />

        <ProfileSettingsForm
          codeInServerLog={getAuthService().writesCodesToTheLog()}
          emailVerified={emailVerified}
          userDetails={userDetails}
        />

        <NotificationPreferencesCard initial={notificationPreferences} />

        {env.APP_MODE === "demo" ? null : <PasskeysSection initial={passkeys} />}
      </SettingsPage>
    </PageContainer>
  );
}
