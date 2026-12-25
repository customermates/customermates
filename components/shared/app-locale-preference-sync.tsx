"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";

import { leavePage } from "@/core/browser/leaving-page";
import { appLocaleCookieUpdate, appLocaleReconciliationTarget, browserAppLocale } from "@/i18n/locale-preference";
import { usePathname, useWorkspaceSlug } from "@/i18n/navigation";
import { withWorkspaceHref } from "@/core/navigation/workspace-paths";
import { isContentPathname, isPublicTokenPathname } from "@/i18n/routing";

type Props = {
  displayLanguage: unknown;
};

export function AppLocalePreferenceSync({ displayLanguage }: Props) {
  const currentLocale = useLocale();
  const pathname = withWorkspaceHref(usePathname(), useWorkspaceSlug());

  useEffect(() => {
    if (isContentPathname(pathname) || isPublicTokenPathname(pathname)) return;

    const update = appLocaleCookieUpdate(displayLanguage, document.cookie);
    if (update) document.cookie = update;

    const target = appLocaleReconciliationTarget(
      displayLanguage,
      currentLocale,
      pathname,
      browserAppLocale(navigator.languages),
    );
    if (target) {
      const targetUrl = new URL(window.location.href);
      targetUrl.pathname = target;
      leavePage(targetUrl, { replace: true });
    }
  }, [currentLocale, displayLanguage, pathname]);

  return null;
}
