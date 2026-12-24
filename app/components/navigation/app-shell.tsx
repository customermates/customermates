import "@/styles/application.css";

import { cookies } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { Action, Resource } from "@/generated/prisma";

import { getStartedDismissedCookieName } from "./get-started-dismissal";
import { NavigationSwitch } from "./navigation-switch";
import { loadNavigationData, type SetupProgress } from "./navigation-data";
import { toSidebarUser } from "./sidebar-user";

import * as ErrorReporter from "@/core/observability/server";
import {
  getGetConnectedAppsInteractor,
  getGetContactsStepInteractor,
  getGetMyConnectedAccountsInteractor,
  getGetRecordNavigationInteractor,
  getGetP13nInteractor,
  getCountPendingMembersInteractor,
  getGetSubscriptionInteractor,
  getGetUnreadThreadCountInteractor,
  getCountChannelsNeedingActionInteractor,
  getGetOperatorConsoleVisibilityInteractor,
  getAddressLookupService,
  getListMyWorkspacesInteractor,
} from "@/core/di";
import { env } from "@/env";
import { demoWorkspacesForUiLocale } from "@/core/solutions/demo-workspace-filter";
import { resolveRequestAccountState } from "@/features/auth/next/resolve-account-state";
import { isAgentChatAvailable } from "@/ee/agent-chat/agent-availability";
import { RootStoreProvider } from "@/app/stores/root-store.provider";
import { DEFAULT_LOCALE, isRoutingLocale } from "@/i18n/locale-registry";
import { TIME_ZONE } from "@/i18n/time-zone";
import { unwrapValidated } from "@/core/validation/validation.utils";
import { ForbiddenError } from "@/core/errors/app-errors";
import { type PermissionRole, rolePermits } from "@/core/base/permission.service";
import { SIDEBAR_P13N_ID } from "@/features/p13n/sidebar-layout.schema";
import { KEYBOARD_P13N_ID } from "@/features/p13n/keyboard-preferences.schema";
import { readP13nSettings } from "@/features/p13n/p13n-settings.schema";
import {
  SIDEBAR_OPEN_COOKIE_NAME,
  SIDEBAR_WIDTH_COOKIE_NAME,
  parseSidebarOpen,
  parseSidebarWidth,
} from "@/components/layout/sidebar-width";

type Props = {
  children: React.ReactNode;
  displayLanguage: string;
};

async function unlessForbidden<T>(load: () => Promise<T>, otherwise: T): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ForbiddenError) return otherwise;
    throw error;
  }
}

function reportSetupProgress(error: unknown): null {
  ErrorReporter.captureException(error, { tags: { kind: "setup-progress" } });
  return null;
}

async function loadSetupProgress(role: PermissionRole | null): Promise<SetupProgress | null> {
  const isConnected = (resource: Resource, load: () => Promise<unknown[]>) =>
    rolePermits(role, resource, Action.create)
      ? unlessForbidden(async () => (await load()).length > 0, null)
      : Promise.resolve(null);

  try {
    const [contacts, agentConnected, inboxConnected] = await Promise.all([
      unwrapValidated(getGetContactsStepInteractor().invoke()).catch(reportSetupProgress),
      isConnected(Resource.api, async () => (await getGetConnectedAppsInteractor().invoke()).data),
      isConnected(Resource.inboxMessages, () => unwrapValidated(getGetMyConnectedAccountsInteractor().invoke())),
    ]);
    return { contacts, agentConnected, inboxConnected };
  } catch (error) {
    return reportSetupProgress(error);
  }
}

export async function AppShell({ children, displayLanguage }: Props) {
  const [account, cookiesStore, operatorConsoleVisible, messages] = await Promise.all([
    resolveRequestAccountState(),
    cookies(),
    getGetOperatorConsoleVisibilityInteractor().invoke(),
    getMessages(),
  ]);
  const navigation = await loadNavigationData(account.state, {
    records: () => unwrapValidated(getGetRecordNavigationInteractor().invoke()),
    sidebarLayout: async () =>
      readP13nSettings(
        SIDEBAR_P13N_ID,
        (await getGetP13nInteractor().invoke({ p13nId: SIDEBAR_P13N_ID })).data?.settings,
      ),
    keyboardPreferences: async () =>
      readP13nSettings(
        KEYBOARD_P13N_ID,
        (await getGetP13nInteractor().invoke({ p13nId: KEYBOARD_P13N_ID })).data?.settings,
      ),
    subscription: async () => (await getGetSubscriptionInteractor().invoke()).data,
    setupProgress: async () => {
      const { user } = account;
      if (env.APP_MODE === "demo" || !user) return null;
      return cookiesStore.has(getStartedDismissedCookieName(user.companyId)) ? null : loadSetupProgress(user.role);
    },
    pendingMemberCount: () => unlessForbidden(async () => (await getCountPendingMembersInteractor().invoke()).data, 0),
    unreadThreadCount: () =>
      unlessForbidden(async () => {
        const result = await getGetUnreadThreadCountInteractor().invoke();
        return result.ok ? result.data : 0;
      }, 0),
    channelsNeedingActionCount: async () => (await getCountChannelsNeedingActionInteractor().invoke()).data,
    workspaces: async () => {
      const workspaces = (await getListMyWorkspacesInteractor().invoke()).data;
      return env.APP_MODE === "demo" ? demoWorkspacesForUiLocale(workspaces, displayLanguage) : workspaces;
    },
  });

  const initialSidebarOpen = parseSidebarOpen(cookiesStore.get(SIDEBAR_OPEN_COOKIE_NAME)?.value);
  const initialSidebarWidth = parseSidebarWidth(cookiesStore.get(SIDEBAR_WIDTH_COOKIE_NAME)?.value);
  const accountAllowed = account.state === "allowed";
  const appUser = accountAllowed ? account.user : null;

  return (
    <NextIntlClientProvider locale={displayLanguage} messages={messages} timeZone={TIME_ZONE}>
      <RootStoreProvider
        agentChatEnabled={isAgentChatAvailable()}
        appMode={env.APP_MODE}
        initialState={{
          locale: isRoutingLocale(displayLanguage) ? displayLanguage : DEFAULT_LOCALE,
          user: appUser,
          subscription: accountAllowed ? navigation.subscription : null,
          recordNavigation: accountAllowed ? navigation.records : null,
          sidebarLayout: accountAllowed ? navigation.sidebarLayout : null,
          addressLookupAvailable: getAddressLookupService().enabled,
          workspaces: navigation.workspaces,
        }}
      >
        <NavigationSwitch
          accountState={account.state}
          appUser={appUser}
          channelsNeedingActionCount={navigation.channelsNeedingActionCount}
          defaultSidebarOpen={initialSidebarOpen}
          defaultSidebarWidth={initialSidebarWidth}
          emailVerified={accountAllowed ? account.emailVerified : null}
          keyboardPreferences={navigation.keyboardPreferences}
          legalStatus={accountAllowed ? account.legalStatus : null}
          operatorConsoleVisible={operatorConsoleVisible}
          pendingMemberCount={navigation.pendingMemberCount}
          recordNavigation={navigation.records}
          setupProgress={navigation.setupProgress}
          sidebarLayout={navigation.sidebarLayout}
          sidebarUser={toSidebarUser(account.user)}
          subscription={navigation.subscription}
          trialDaysLeft={navigation.trialDaysLeft}
          unreadThreadCount={navigation.unreadThreadCount}
          userDisplayLanguage={account.user?.displayLanguage}
          workspaces={navigation.workspaces}
        >
          {children}
        </NavigationSwitch>
      </RootStoreProvider>
    </NextIntlClientProvider>
  );
}
