"use client";

import type { AccountState, MarketingAccountProfile } from "@/features/auth/account-state";
import type { AppMode } from "@/core/config/environment";

import { useRef } from "react";

import { PublicNavbar } from "../public-navigation/public-navbar";

import { useReadingPosition } from "./use-reading-position";

import { usePathname } from "@/i18n/navigation";

type Props = {
  accountState: AccountState;
  appMode: AppMode;
  children: React.ReactNode;
  githubStars?: number | null;
  hasValidSession: boolean;
  onboardingIntent?: string;
  onSignedOut?: () => void;
  profile?: MarketingAccountProfile | null;
  templatesInNav?: boolean;
};

export function PublicScrollport({
  accountState,
  appMode,
  children,
  githubStars,
  hasValidSession,
  onboardingIntent,
  onSignedOut,
  profile,
  templatesInNav,
}: Props) {
  const pathname = usePathname();
  const scrollportRef = useRef<HTMLDivElement>(null);
  const rememberPosition = useReadingPosition(pathname, () => scrollportRef.current);

  return (
    <div
      ref={scrollportRef}
      data-public-scrollport
      className="relative flex h-svh flex-col overflow-y-auto bg-background [--table-sticky-top:4rem] [--toc-sticky-top:4rem] [--toc-anchor-offset:5rem] xl:[--table-sticky-top:3.5rem] xl:[--toc-sticky-top:3.5rem] xl:[--toc-anchor-offset:4.5rem] print:block print:h-auto print:overflow-visible"
      onScroll={rememberPosition}
    >
      <header className="sticky top-0 z-50 flex shrink-0 flex-col bg-background">
        <PublicNavbar
          accountState={accountState}
          appMode={appMode}
          githubStars={githubStars}
          hasValidSession={hasValidSession}
          onboardingIntent={onboardingIntent}
          profile={profile}
          templatesInNav={templatesInNav}
          onSignedOut={onSignedOut}
        />
      </header>

      <main className="relative flex min-w-0 flex-1 flex-col [&_:focus-visible]:scroll-mt-19 xl:[&_:focus-visible]:scroll-mt-17">
        <div className="flex flex-col flex-1 overflow-x-clip print:overflow-visible">{children}</div>
      </main>
    </div>
  );
}
