"use client";

import type { SyntheticEvent } from "react";
import type { AccountState, MarketingAccountProfile } from "@/features/auth/account-state";
import type { AppMode } from "@/core/config/environment";

import { ChevronDown, Github, Menu, X } from "lucide-react";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { usePathname } from "@/i18n/navigation";
import { AppLink } from "@/components/shared/app-link";
import { ThemedImage } from "@/components/shared/themed-image";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/shared/icon";
import { LocaleMenu } from "@/components/shared/locale-menu";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { cn } from "@/core/utils/cn";
import { HeaderTrialLink } from "./header-trial-link";
import { resolvePublicNavbarActions, resolvePublicNavGroups } from "./public-navbar-model";
import { PublicNavbarAccountMenu } from "./public-navbar-account-menu";
import { PublicNavbarSignOutButton } from "./public-navbar-sign-out-button";
import { isPrimaryPublicNavLink, PublicNavbarMenu } from "./public-navbar-menu";
import { MarketingContainer } from "@/components/marketing/marketing-container";
import { marketingButtonClassName } from "@/components/marketing/marketing-button";
import { GITHUB_REPOSITORY_URL } from "@/components/marketing/github-repository";

type Props = {
  accountState: AccountState;
  appMode: AppMode;
  githubStars?: number | null;
  hasValidSession: boolean;
  onboardingIntent?: string;
  onSignedOut?: () => void;
  profile?: MarketingAccountProfile | null;
  templatesInNav?: boolean;
};

const SIGN_UP_PATHS = new Set(["/auth/signup", "/auth/verify-email"]);

const mobileOverviewRowClassName =
  "flex min-h-14 w-full items-center justify-between gap-4 py-4 text-left text-lg font-medium text-foreground no-underline hover:no-underline";

export function PublicNavbar({
  accountState,
  appMode,
  githubStars = null,
  hasValidSession,
  onboardingIntent,
  onSignedOut,
  profile,
  templatesInNav = false,
}: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const [menuOpenedAt, setMenuOpenedAt] = useState<string | null>(null);
  const isMenuOpen = menuOpenedAt === pathname;

  function setIsMenuOpen(open: boolean) {
    setMenuOpenedAt(open ? pathname : null);
  }

  function closeMenu() {
    setIsMenuOpen(false);
  }

  function isNavItemActive(href: string) {
    return pathname === href;
  }

  function keepOpenedTitleInView({ currentTarget: group }: SyntheticEvent<HTMLDetailsElement>) {
    if (group.open) group.querySelector("summary")?.scrollIntoView({ block: "nearest" });
  }

  const publicNavGroups = resolvePublicNavGroups(t, locale);
  const templatesLabel = templatesInNav ? t("NavigationBar.public.templates") : undefined;

  const logoAlt = t("Common.imageAlt.logo");
  const homeLabel = t("UserAvatar.home");
  function renderHomeButton() {
    return (
      <AppLink aria-label={`${logoAlt} ${homeLabel}`} href="/" onNavigate={closeMenu}>
        <ThemedImage
          alt=""
          className="h-4.5 w-auto object-contain select-none"
          height={23}
          loading="eager"
          src="customermates.svg"
          width={229}
        />
      </AppLink>
    );
  }

  const actions = resolvePublicNavbarActions({
    accountState,
    hasValidSession,
    onboardingIntent,
    pathname,
  });
  const { cta } = actions;
  const ctaLabel =
    cta?.label === "signIn"
      ? t("Common.actions.signIn")
      : cta?.label === "openApp"
        ? t("Common.actions.openApp")
        : cta?.label === "continueSetup"
          ? t("Common.actions.continueSetup")
          : null;
  function renderCtaButton(className?: string, prominent = false) {
    if (!cta || !ctaLabel || pathname === cta.href) return null;

    return (
      <Button
        asChild
        className={className}
        size="sm"
        variant={cta.label === "signIn" ? "ghost" : prominent ? "default" : "softPrimary"}
      >
        <AppLink appearance="unstyled" href={cta.href} onNavigate={closeMenu}>
          {ctaLabel}
        </AppLink>
      </Button>
    );
  }

  const offersTrial = cta?.label === "signIn" && !SIGN_UP_PATHS.has(pathname);

  function renderTrialButton(className?: string) {
    if (!offersTrial) return null;

    return (
      <AppLink
        prefetchOnIntent
        appearance="unstyled"
        className={marketingButtonClassName({ className, size: "sm" })}
        data-public-nav-trial=""
        href="/auth/signup"
        onNavigate={closeMenu}
      >
        {t("Common.actions.startTrial")}
      </AppLink>
    );
  }

  function renderSignOutButton(className?: string) {
    if (actions.signOut === "hidden") return null;

    return (
      <PublicNavbarSignOutButton
        className={className}
        onboardingIntent={onboardingIntent}
        variant="destructiveOutline"
        onSignedOut={onSignedOut}
      />
    );
  }

  function renderContactButton(className?: string) {
    if (!actions.showContact) return null;

    return (
      <Button
        asChild
        className={cn("border border-border text-subdued hover:text-foreground", className)}
        size="sm"
        variant="ghost"
      >
        <AppLink appearance="unstyled" href="/contact" prefetch={false} onNavigate={closeMenu}>
          {t("Common.actions.contact")}
        </AppLink>
      </Button>
    );
  }

  function renderAccountMenu() {
    if (!hasValidSession || !profile) return null;

    return (
      <PublicNavbarAccountMenu
        cta={cta && ctaLabel && pathname !== cta.href ? { href: cta.href, label: ctaLabel } : null}
        onboardingIntent={onboardingIntent}
        profile={profile}
        showContact={actions.showContact}
        onSignedOut={onSignedOut}
      />
    );
  }

  function renderMobileProfile() {
    if (!hasValidSession || !profile) return null;

    return (
      <div className="flex items-center gap-2.5">
        <Avatar className="rounded-lg" name={profile.name || profile.email} size="lg" src={profile.avatarUrl} />

        <span className="grid min-w-0 text-sm leading-tight">
          {profile.name ? <span className="truncate font-medium">{profile.name}</span> : null}

          <span className="truncate text-xs text-muted-foreground">{profile.email}</span>
        </span>
      </div>
    );
  }

  const showAccountMenu = hasValidSession && Boolean(profile);
  const desktopCta = renderCtaButton(undefined, true);
  const desktopTrial = renderTrialButton();
  const desktopSignOut = renderSignOutButton();
  const hasDesktopActions = Boolean(desktopCta || desktopTrial || desktopSignOut);

  function renderGithubButton() {
    const label =
      githubStars === null
        ? t("NavigationBar.public.github")
        : t("NavigationBar.public.githubStars", { count: githubStars });

    return (
      <Button
        asChild
        className="size-8 rounded-md p-0 text-subdued hover:text-foreground"
        size="icon-sm"
        variant="ghost"
      >
        <AppLink
          external
          appearance="unstyled"
          aria-label={label}
          data-public-nav-github=""
          href={GITHUB_REPOSITORY_URL}
          rel="noopener noreferrer"
          target="_blank"
          title={label}
        >
          <Github aria-hidden className="size-4" />
        </AppLink>
      </Button>
    );
  }

  function renderPreferenceButtons() {
    return (
      <div className="flex items-center gap-1">
        <LocaleMenu appMode={appMode} className="[&_summary]:size-8" />

        <ThemeSwitcher />

        {renderGithubButton()}
      </div>
    );
  }

  return (
    <div className="border-b border-border">
      <MarketingContainer className="grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-6 xl:h-14 xl:grid-cols-[auto_minmax(0,1fr)_auto] xl:gap-6">
        <div className="hidden justify-self-start xl:flex">{renderHomeButton()}</div>

        <PublicNavbarMenu
          ariaLabel={t("NavigationBar.public.primaryNavigation")}
          groups={publicNavGroups}
          pathname={pathname}
          pricingLabel={t("NavigationBar.pricing")}
          templatesLabel={templatesLabel}
          onNavigate={closeMenu}
        />

        <div className="hidden items-center gap-1 justify-self-end xl:flex">
          {renderPreferenceButtons()}

          {showAccountMenu ? (
            renderAccountMenu()
          ) : (
            <>
              <Skeleton aria-hidden className="hidden size-8 rounded-lg [[data-session-hint]_&]:block" />

              {hasDesktopActions ? (
                <div className="flex items-center gap-1 [[data-session-hint]_&]:hidden" data-public-nav-actions="">
                  {desktopCta}

                  {desktopTrial}

                  {desktopSignOut}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="col-span-3 flex w-full items-center justify-between gap-3 xl:hidden">
          {renderHomeButton()}

          <Sheet open={isMenuOpen} onOpenChange={setIsMenuOpen}>
            <div className="flex items-center gap-2">
              {offersTrial ? <HeaderTrialLink onNavigate={closeMenu} /> : null}

              <SheetTrigger asChild>
                <Button aria-label={t("NavigationBar.public.menu")} size="icon" variant="ghost">
                  <Icon aria-hidden icon={isMenuOpen ? X : Menu} />
                </Button>
              </SheetTrigger>
            </div>

            <SheetContent
              className="inset-0 h-dvh max-h-none gap-0 border-0 bg-background text-foreground shadow-none data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
              showCloseButton={false}
              side="top"
            >
              <SheetHeader className="sr-only">
                <SheetTitle>{logoAlt}</SheetTitle>

                <SheetDescription>{t("Common.sidebar.description")}</SheetDescription>
              </SheetHeader>

              <div className="shrink-0 border-b border-border pt-(--safe-top)">
                <MarketingContainer className="flex h-16 items-center justify-between">
                  {renderHomeButton()}

                  <SheetClose asChild>
                    <Button aria-label={t("Common.actions.close")} size="icon" variant="ghost">
                      <Icon aria-hidden icon={X} />
                    </Button>
                  </SheetClose>
                </MarketingContainer>
              </div>

              <nav
                data-public-nav-mobile
                aria-label={t("NavigationBar.public.primaryNavigation")}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1"
              >
                <MarketingContainer className="divide-y divide-border">
                  {publicNavGroups.map((group) => (
                    <details key={group.id} className="group" name="public-nav-mobile" onToggle={keepOpenedTitleInView}>
                      <summary
                        className={cn(
                          mobileOverviewRowClassName,
                          "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
                        )}
                      >
                        {group.title}

                        <ChevronDown
                          aria-hidden
                          className="pointer-events-none size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                        />
                      </summary>

                      <ul className="flex flex-col pb-4">
                        {group.links.map((link) => {
                          const linkActive =
                            isNavItemActive(link.href) && isPrimaryPublicNavLink(publicNavGroups, link);

                          return (
                            <li key={`${link.href}-${link.title}`}>
                              <AppLink
                                appearance="unstyled"
                                aria-current={linkActive ? "page" : undefined}
                                className={cn(
                                  "flex min-h-11 items-center text-base transition-colors duration-200 hover:text-foreground motion-reduce:transition-none",
                                  linkActive ? "font-semibold text-foreground" : "text-subdued",
                                )}
                                href={link.href}
                                onNavigate={closeMenu}
                              >
                                {link.title}
                              </AppLink>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  ))}

                  {templatesLabel ? (
                    <AppLink
                      appearance="unstyled"
                      aria-current={isNavItemActive("/templates") ? "page" : undefined}
                      className={cn(mobileOverviewRowClassName, isNavItemActive("/templates") && "font-semibold")}
                      href="/templates"
                      onNavigate={closeMenu}
                    >
                      {templatesLabel}
                    </AppLink>
                  ) : null}

                  <AppLink
                    appearance="unstyled"
                    aria-current={isNavItemActive("/pricing") ? "page" : undefined}
                    className={cn(mobileOverviewRowClassName, isNavItemActive("/pricing") && "font-semibold")}
                    href="/pricing"
                    onNavigate={closeMenu}
                  >
                    {t("NavigationBar.pricing")}
                  </AppLink>
                </MarketingContainer>
              </nav>

              <div className="shrink-0 border-t border-border pb-(--safe-bottom)">
                <MarketingContainer className="flex flex-col gap-3 py-4">
                  {renderPreferenceButtons()}

                  {renderMobileProfile()}

                  <div className="flex gap-2 empty:hidden">
                    {renderContactButton("flex-1")}

                    {renderCtaButton("flex-1", true)}
                  </div>

                  {renderTrialButton("w-full")}

                  {renderSignOutButton("w-full")}
                </MarketingContainer>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </MarketingContainer>
    </div>
  );
}
