"use client";

import type { AccountState, MarketingAccountProfile } from "@/features/auth/account-state";
import type { AppMode } from "@/core/config/environment";

import { useLayoutEffect, useRef } from "react";

import { PublicNavbar } from "../public-navigation/public-navbar";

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

function linkedSection(): HTMLElement | null {
  const id = window.location.hash.slice(1);

  try {
    return document.getElementById(decodeURIComponent(id));
  } catch {
    return document.getElementById(id);
  }
}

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
  const shownPathname = useRef<string | null>(null);

  useLayoutEffect(() => {
    const scrollport = scrollportRef.current;
    if (!scrollport || shownPathname.current === pathname) return;

    if (shownPathname.current !== null) scrollport.scrollTo({ behavior: "instant", top: 0 });
    shownPathname.current = pathname;
    if (scrollport.scrollTop === 0) linkedSection()?.scrollIntoView({ behavior: "instant" });
  }, [pathname]);

  return (
    <div
      ref={scrollportRef}
      data-public-scrollport
      className="relative flex h-svh flex-col overflow-y-auto bg-background [--table-sticky-top:4rem] [--toc-sticky-top:4rem] [--toc-anchor-offset:5rem] xl:[--table-sticky-top:3.5rem] xl:[--toc-sticky-top:3.5rem] xl:[--toc-anchor-offset:4.5rem]"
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

      <main className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex flex-col flex-1 overflow-x-clip">{children}</div>
      </main>
    </div>
  );
}
