"use client";

import type { AppMode } from "@/core/config/environment";

import { useLayoutEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { IntlLink } from "@/i18n/navigation";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

import { HeaderTrialLink } from "@/app/components/public-navigation/header-trial-link";
import { ShellHeader } from "@/app/components/shell-header";
import { LocaleMenu } from "@/components/shared/locale-menu";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { cn } from "@/core/utils/cn";
import { hasSessionHint } from "@/features/auth/session-hint";

import { isDocItemActive, normalizeDocsPath, useDocGroups } from "./docs-sidebar";

export function DocsTopBar({ appMode }: { appMode: AppMode }) {
  const t = useTranslations();
  const pathname = usePathname();
  const groups = useDocGroups();
  const [signedIn, setSignedIn] = useState(false);

  useLayoutEffect(() => setSignedIn(hasSessionHint(document.cookie)), []);

  const activeTitle = useMemo(() => {
    const normalized = normalizeDocsPath(pathname);
    for (const group of groups)
      for (const item of group.items) if (isDocItemActive(item, normalized)) return item.title;

    return null;
  }, [pathname, groups]);

  const rootLabel = t("DocsSidebar.introduction");
  const hasPageTitle = activeTitle !== null && activeTitle !== rootLabel;
  const offersTrial = appMode === "cloud" && !signedIn;

  return (
    <ShellHeader
      actions={
        <div className="flex items-center gap-1">
          <LocaleMenu align="end" appMode={appMode} />

          <ThemeSwitcher />

          {offersTrial ? <HeaderTrialLink shortLabelBelow="lg" /> : null}
        </div>
      }
    >
      <Breadcrumb
        aria-label={t("Common.ariaLabels.breadcrumb")}
        className={cn("min-w-0", hasPageTitle && "max-[22.5rem]:hidden")}
        data-narrow-hidden={hasPageTitle ? "" : undefined}
      >
        <BreadcrumbList className="flex-nowrap">
          <BreadcrumbItem className={cn("shrink-0", hasPageTitle && "max-lg:hidden")}>
            {activeTitle ? (
              <BreadcrumbLink asChild>
                <IntlLink href="/docs">{rootLabel}</IntlLink>
              </BreadcrumbLink>
            ) : (
              <BreadcrumbPage>{rootLabel}</BreadcrumbPage>
            )}
          </BreadcrumbItem>

          {hasPageTitle && (
            <>
              <BreadcrumbSeparator className="shrink-0 max-lg:hidden" />

              <BreadcrumbItem className="min-w-0">
                <BreadcrumbPage className="truncate">{activeTitle}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>
    </ShellHeader>
  );
}
