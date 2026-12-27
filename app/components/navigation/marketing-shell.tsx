"use client";

import type { MarketingAccount } from "@/features/auth/account-state";
import type { AppMode } from "@/core/config/environment";

import dynamic from "next/dynamic";

import { accountStateForPath } from "./account-state-for-path";
import { PublicScrollport } from "./public-scrollport";
import { useMarketingAccountState } from "./use-marketing-account-state";
import { useOnboardingIntentFromLocation } from "./use-onboarding-intent-from-location";
import { useSectionLinkHistory } from "./use-section-link-history";

import { usePathname } from "@/i18n/navigation";

const DocsShell = dynamic(() => import("./docs-shell").then((mod) => ({ default: mod.DocsShell })));

type Props = {
  account?: MarketingAccount;
  appMode: AppMode;
  children: React.ReactNode;
  githubStars?: number | null;
  templatesInNav?: boolean;
};

export function MarketingShell({ account: knownAccount, appMode, children, githubStars, templatesInNav }: Props) {
  const pathname = usePathname();
  const isDocs = pathname === "/docs" || pathname.startsWith("/docs/");
  const { accountState, markSignedOut, profile } = useMarketingAccountState(knownAccount, !isDocs, pathname);
  const onboardingIntent = useOnboardingIntentFromLocation(pathname);
  const headerAccountState =
    pathname === "/auth/verify-email"
      ? accountStateForPath({ accountState, pathname, isRegistered: false, isInactiveError: false })
      : accountState;
  useSectionLinkHistory(pathname);

  if (isDocs) return <DocsShell appMode={appMode}>{children}</DocsShell>;

  return (
    <PublicScrollport
      accountState={headerAccountState}
      appMode={appMode}
      githubStars={githubStars}
      hasValidSession={accountState !== "unauthenticated"}
      onboardingIntent={onboardingIntent}
      profile={profile}
      templatesInNav={templatesInNav}
      onSignedOut={markSignedOut}
    >
      {children}
    </PublicScrollport>
  );
}
