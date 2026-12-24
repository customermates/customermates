"use client";

import type { TenantUser } from "@/features/user/user.schema";
import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";
import type { LegalUpdateStatus } from "@/features/legal/get-legal-status.interactor";
import type { AccountState } from "@/features/auth/account-state";
import type { SetupProgress } from "./navigation-data";
import type { SidebarUser } from "./sidebar-user";
import type { RecordNavigation } from "@/features/records/record-navigation.schema";
import type { SidebarLayout } from "@/features/p13n/sidebar-layout.schema";
import type { KeyboardPreferences } from "@/features/p13n/keyboard-preferences.schema";
import type { WorkspaceSummary } from "@/features/workspace/workspace.schema";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useTransition } from "react";

import { TopBarActionsProvider } from "../topbar-actions-context";

import { isCanonicalInactiveErrorType } from "@/features/auth/account-state";
import { clearSessionHintDocumentAttribute } from "@/features/auth/session-hint";
import { ONBOARDING_INTENT_QUERY_PARAM } from "@/features/company/onboarding-intent-url";
import { FallbackWorkspaceSlugProvider, usePathname, useRouter } from "@/i18n/navigation";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useRootStore } from "@/core/stores/root-store.provider";
import { AppLocalePreferenceSync } from "@/components/shared/app-locale-preference-sync";

import { ProtectedEnhancementsProvider } from "./protected-enhancements-context";
import { accountStateForPath } from "./account-state-for-path";
import { resolveNavigationShell } from "./navigation-shell";
import { PublicScrollport } from "./public-scrollport";
import { ControlFocus } from "@/components/focus/control-focus";
import { PlanPausedBanner } from "@/app/components/upsell/plan-paused-banner";
import { PaymentFailedBanner } from "@/app/components/upsell/payment-failed-banner";
import { Resource } from "@/generated/prisma";
import { sidebarUserCanAccess } from "./sidebar-user";
import { WorkspaceUnavailableDialog } from "@/app/components/workspaces/workspace-unavailable-dialog";

const AppSidebar = dynamic(() => import("../app-sidebar").then((mod) => ({ default: mod.AppSidebar })));
const AppTopBar = dynamic(() => import("../app-topbar").then((mod) => ({ default: mod.AppTopBar })));
const ShellHeader = dynamic(() => import("../shell-header").then((mod) => ({ default: mod.ShellHeader })));

const NO_WORKSPACES: WorkspaceSummary[] = [];

type NavigationSwitchProps = {
  recordNavigation?: RecordNavigation | null;
  sidebarLayout?: SidebarLayout | null;
  keyboardPreferences?: KeyboardPreferences | null;
  setupProgress?: SetupProgress | null;
  accountState: AccountState;
  sidebarUser: SidebarUser | null;
  appUser: TenantUser | null;
  userDisplayLanguage: unknown;
  subscription: SubscriptionDto | null;
  trialDaysLeft: number | null;
  pendingMemberCount: number;
  unreadThreadCount: number;
  channelsNeedingActionCount: number;
  emailVerified: boolean | null;
  defaultSidebarOpen?: boolean;
  defaultSidebarWidth?: number;
  legalStatus: LegalUpdateStatus | null;
  operatorConsoleVisible: boolean;
  workspaces?: WorkspaceSummary[];
  children: React.ReactNode;
};

export function NavigationSwitch({
  recordNavigation = null,
  sidebarLayout = null,
  keyboardPreferences = null,
  setupProgress = null,
  accountState,
  sidebarUser,
  appUser,
  userDisplayLanguage,
  subscription,
  trialDaysLeft,
  pendingMemberCount,
  unreadThreadCount,
  channelsNeedingActionCount,
  emailVerified,
  defaultSidebarOpen = true,
  defaultSidebarWidth,
  legalStatus,
  operatorConsoleVisible,
  workspaces = NO_WORKSPACES,
  children,
}: NavigationSwitchProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const errorTypes = searchParams.getAll("type");
  const onboardingIntents = searchParams.getAll(ONBOARDING_INTENT_QUERY_PARAM);
  const onboardingIntent = onboardingIntents.length === 1 && onboardingIntents[0] ? onboardingIntents[0] : undefined;
  const hasValidSession = accountState !== "unauthenticated";
  const isRegistered = sidebarUser !== null;
  const currentAccountState = accountStateForPath({
    accountState,
    pathname,
    isRegistered,
    isInactiveError: isCanonicalInactiveErrorType(errorTypes),
  });
  const shellMode = resolveNavigationShell({
    accountState: currentAccountState,
    pathname,
    isRegistered,
  });
  const rootStore = useRootStore();
  const { userStore, subscriptionStore, navigationGuard, workspacesStore } = rootStore;
  const accountAllowed = currentAccountState === "allowed";
  const protectedEnhancementsAllowed = accountAllowed && shellMode === "app";
  const identifiedUser = accountAllowed ? appUser : null;
  const [refreshPending, startRefresh] = useTransition();
  const refreshInFlight = useRef(false);
  const serverRenderedPathname = useRef<string | null>(pathname);

  useEffect(() => {
    refreshInFlight.current = refreshPending;
  }, [refreshPending]);

  useEffect(() => {
    if (serverRenderedPathname.current !== pathname) serverRenderedPathname.current = null;
    if (serverRenderedPathname.current === null && currentAccountState !== accountState) router.refresh();
  }, [accountState, currentAccountState, pathname, router]);

  useLayoutEffect(() => {
    clearSessionHintDocumentAttribute();
  }, []);

  useEffect(() => {
    let active = true;
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      navigationGuard.requestRouteRefreshWhenSafe(() => {
        if (!active || document.visibilityState !== "visible" || refreshInFlight.current) return;
        refreshInFlight.current = true;
        startRefresh(() => router.refresh());
      });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [navigationGuard, router, startRefresh]);

  useLayoutEffect(() => {
    userStore.setUser(identifiedUser);
    rootStore.recordWorkspaceStore.setNavigation(accountAllowed ? recordNavigation : null);
    rootStore.sidebarLayoutStore.setLayout(accountAllowed ? sidebarLayout : null);
    rootStore.keyboardShortcutsStore.setPreferences(accountAllowed ? keyboardPreferences : null);
    subscriptionStore.setSubscription(accountAllowed ? subscription : null);
    workspacesStore.setWorkspaces(workspaces);

    if (!protectedEnhancementsAllowed) rootStore.closeAllModals();
  }, [
    accountAllowed,
    identifiedUser,
    protectedEnhancementsAllowed,
    rootStore,
    subscription,
    recordNavigation,
    sidebarLayout,
    keyboardPreferences,
    workspaces,
    workspacesStore,
  ]);

  let shell: React.ReactNode;
  if (shellMode === "bare") shell = <div className="flex h-dvh min-h-0 flex-col overflow-y-auto">{children}</div>;
  else if (shellMode === "public") {
    shell = (
      <PublicScrollport
        accountState={currentAccountState}
        appMode={rootStore.appMode}
        hasValidSession={hasValidSession}
        onboardingIntent={onboardingIntent}
      >
        {children}
      </PublicScrollport>
    );
  } else if (shellMode === "restricted") {
    shell = (
      <SidebarProvider
        defaultOpen={currentAccountState === "onboarding" ? false : defaultSidebarOpen}
        defaultWidth={defaultSidebarWidth}
      >
        {sidebarUser ? (
          <FallbackWorkspaceSlugProvider slug={workspaces.find((workspace) => workspace.isCurrent)?.slug ?? null}>
            <AppSidebar mode="restricted" user={sidebarUser} />
          </FallbackWorkspaceSlugProvider>
        ) : null}

        <SidebarInset className="min-w-0 overflow-x-clip">
          <ShellHeader />

          <div className="flex flex-1 flex-col min-w-0 overflow-y-auto overflow-x-clip [--table-sticky-top:0px]">
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
    );
  } else {
    shell = (
      <SidebarProvider defaultOpen={defaultSidebarOpen} defaultWidth={defaultSidebarWidth}>
        <AppSidebar
          channelsNeedingActionCount={channelsNeedingActionCount}
          emailVerified={emailVerified}
          legalStatus={legalStatus}
          mode="full"
          operatorConsoleVisible={operatorConsoleVisible}
          pendingMemberCount={pendingMemberCount}
          setupProgress={setupProgress}
          subscription={subscription}
          trialDaysLeft={trialDaysLeft}
          unreadThreadCount={unreadThreadCount}
          user={sidebarUser}
        />

        <SidebarInset className="min-w-0 overflow-x-clip">
          <TopBarActionsProvider>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-clip overflow-y-auto [--table-sticky-top:4rem] [&:has([data-joins-top-bar])>header]:border-b-0">
              <AppTopBar operatorConsoleVisible={operatorConsoleVisible} />

              <PlanPausedBanner subscription={subscription} />

              <PaymentFailedBanner
                canOpenBilling={sidebarUserCanAccess(sidebarUser, Resource.company)}
                subscription={subscription}
              />

              <ControlFocus />

              <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
            </div>
          </TopBarActionsProvider>
        </SidebarInset>
      </SidebarProvider>
    );
  }

  return (
    <ProtectedEnhancementsProvider allowed={protectedEnhancementsAllowed}>
      {rootStore.appMode === "demo" ? null : <AppLocalePreferenceSync displayLanguage={userDisplayLanguage} />}

      {shell}

      <WorkspaceUnavailableDialog />
    </ProtectedEnhancementsProvider>
  );
}
