"use client";

import type { MouseEvent as ReactMouseEvent } from "react";
import type { AppMode } from "@/core/config/environment";
import type { MarketingLocale } from "@/i18n/locale-registry";

import { Globe } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { rememberVisitCampaign } from "@/components/acquisition/visit-campaign";
import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { useNavigationGuard } from "@/core/stores/navigation-guard.context";
import { cn } from "@/core/utils/cn";
import { emojiFlag } from "@/core/utils/emoji-flag";
import { flagImageSrc } from "@/core/utils/flag-image";
import {
  flagCodeFor,
  isContentLocale,
  marketingLocaleOrDefault,
  marketingLocalesForPath,
} from "@/i18n/locale-registry";
import { buildLocalePath } from "@/i18n/locale-paths";
import { contentLocaleCookie } from "@/i18n/locale-preference";
import { usePathname } from "@/i18n/navigation";
import { preserveAdClickInHref } from "@/features/acquisition/ad-click-url";
import { pathWithCampaign } from "@/features/acquisition/campaign-link";

const LIST_MAX_HEIGHT = 288;
const LIST_MIN_HEIGHT = 120;

type Props = {
  align?: "start" | "end";
  appMode: AppMode;
  className?: string;
  side?: "top" | "bottom";
};

export function LocaleMenu({ align = "start", appMode, className, side = "bottom" }: Props) {
  const t = useTranslations();
  const pathname = usePathname();
  const currentLocale = marketingLocaleOrDefault(useLocale());
  const offeredLocales = marketingLocalesForPath(pathname);
  const currentLocaleLabel = t(`Common.locales.${currentLocale}`);
  const navigationGuard = useNavigationGuard();
  const menuRef = useRef<HTMLDetailsElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const [placement, setPlacement] = useState<{ maxHeight?: number; side: "top" | "bottom" }>({ side });

  useEffect(() => {
    function close() {
      if (menuRef.current) menuRef.current.open = false;
    }

    function closeOnOutsidePointer(event: PointerEvent) {
      const menu = menuRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) close();
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !menuRef.current?.open) return;

      close();
      menuRef.current.querySelector("summary")?.focus();
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  function visitHref(locale: MarketingLocale): string {
    const href = preserveAdClickInHref(buildLocalePath(locale, pathname), { search: window.location.search });
    return pathWithCampaign(href, rememberVisitCampaign());
  }

  function handleSelect(event: ReactMouseEvent<HTMLAnchorElement>, locale: MarketingLocale) {
    if (isContentLocale(locale)) document.cookie = contentLocaleCookie(locale);
    const destination = visitHref(locale);
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      event.currentTarget.href = destination;
      return;
    }

    event.preventDefault();
    if (menuRef.current) menuRef.current.open = false;
    if (locale === currentLocale) return;

    const navigate = () => {
      // eslint-disable-next-line no-restricted-syntax -- full reload, wrapped in navigationGuard.tryNavigate below
      window.location.href = destination;
    };

    if (navigationGuard) navigationGuard.tryNavigate(navigate);
    else navigate();
  }

  function placeList() {
    const menu = menuRef.current;
    const summary = menu?.querySelector("summary");
    if (!menu?.open || !summary) return;

    const gap = 8;
    const rect = summary.getBoundingClientRect();
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const below = viewportHeight - rect.bottom - gap;
    const above = rect.top - gap;
    const wanted = Math.min(listRef.current?.scrollHeight ?? LIST_MAX_HEIGHT, LIST_MAX_HEIGHT);
    const preferred = side === "top" ? above : below;
    const other = side === "top" ? below : above;
    const next = preferred >= wanted || preferred >= other ? side : side === "top" ? "bottom" : "top";
    const room = next === "top" ? above : below;

    setPlacement({ maxHeight: Math.max(LIST_MIN_HEIGHT, Math.min(LIST_MAX_HEIGHT, room)), side: next });
  }

  function preserveVisit(event: ReactMouseEvent<HTMLAnchorElement>, locale: MarketingLocale) {
    event.currentTarget.href = visitHref(locale);
  }

  if (offeredLocales.length < 2) return null;

  return (
    <details ref={menuRef} className={cn("relative", className)} onToggle={placeList}>
      <Button
        asChild
        className="size-8 rounded-md p-0 text-subdued hover:text-foreground [&::-webkit-details-marker]:hidden"
        size="icon-sm"
        variant="ghost"
      >
        <summary
          aria-label={`${t("Common.language")}: ${currentLocaleLabel}`}
          className="list-none"
          title={currentLocaleLabel}
        >
          <Globe aria-hidden className="size-4" data-locale-menu-icon={currentLocale} />
        </summary>
      </Button>

      <nav
        ref={listRef}
        aria-label={t("Common.language")}
        className={cn(
          "absolute z-50 max-h-72 min-w-44 overflow-y-auto overscroll-contain rounded-md border border-border-strong bg-popover p-1 text-popover-foreground shadow-md",
          placement.side === "top" ? "bottom-full mb-1" : "top-full mt-1",
          align === "end" ? "right-0" : "left-0",
        )}
        style={placement.maxHeight ? { maxHeight: placement.maxHeight } : undefined}
      >
        {offeredLocales.map((locale) => {
          const label = t(`Common.locales.${locale}`);
          const isSelected = locale === currentLocale;

          return (
            <a
              key={locale}
              aria-current={isSelected ? "true" : undefined}
              className={cn(
                "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm no-underline transition-colors hover:bg-accent",
                isSelected && "bg-accent",
                FOCUS_EDGE_CLASS,
              )}
              data-selected={isSelected}
              href={buildLocalePath(locale, pathname)}
              hrefLang={locale}
              lang={locale}
              onAuxClick={(event) => preserveVisit(event, locale)}
              onClick={(event) => handleSelect(event, locale)}
              onContextMenu={(event) => preserveVisit(event, locale)}
            >
              {appMode === "self-hosted" ? (
                <span aria-hidden className="grid size-5 shrink-0 place-items-center leading-none">
                  {emojiFlag(flagCodeFor(locale))}
                </span>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- a lazy flag inside a closed disclosure must not be requested, which next/image cannot express.
                <img
                  aria-hidden
                  alt={label}
                  className="size-5 shrink-0 rounded-full object-cover"
                  height={20}
                  loading="lazy"
                  src={flagImageSrc(flagCodeFor(locale))}
                  width={20}
                  onError={(event) => {
                    event.currentTarget.style.visibility = "hidden";
                  }}
                />
              )}

              <span className="truncate">{label}</span>
            </a>
          );
        })}
      </nav>
    </details>
  );
}
