"use client";

import { useEffect } from "react";

import { isSameSiteCampaignLink, isSameSiteSignupLink, signupLinkFromPage } from "@/features/acquisition/campaign-link";
import { isRoutingLocale } from "@/i18n/locale-registry";
import { useRouter } from "@/i18n/navigation";

import { trackSignupLink } from "./signup-link-analytics";
import { rememberVisitCampaign } from "./visit-campaign";

const CARRY_EVENTS = ["click", "auxclick", "keydown", "contextmenu"] as const;

function isPlainClick(event: Event): event is MouseEvent {
  return (
    event instanceof MouseEvent &&
    event.type === "click" &&
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function isFollowingClick(event: Event): boolean {
  if (!(event instanceof MouseEvent) || event.defaultPrevented) return false;
  return (event.type === "click" && event.button === 0) || (event.type === "auxclick" && event.button === 1);
}

function opensInPlace(anchor: HTMLAnchorElement): boolean {
  return (!anchor.target || anchor.target === "_self") && !anchor.hasAttribute("download");
}

export function CampaignLinkCarrier({ signupOrigins }: { signupOrigins?: readonly string[] }) {
  const router = useRouter();

  useEffect(() => {
    rememberVisitCampaign();

    function carry(event: Event) {
      if (event instanceof KeyboardEvent && event.key !== "Enter") return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const campaign = rememberVisitCampaign();
      const next = signupLinkFromPage(anchor.href, window.location.href, { campaign, signupOrigins });
      if (next !== anchor.href) anchor.href = next;
      if (isFollowingClick(event) && isSameSiteSignupLink(next, window.location.href))
        trackSignupLink(next, window.location);

      if (!isPlainClick(event) || !opensInPlace(anchor) || !isSameSiteCampaignLink(next, window.location.href)) return;
      event.preventDefault();
      event.stopPropagation();
      const target = new URL(next);
      const [, first = "", ...rest] = target.pathname.split("/");
      const locale = isRoutingLocale(first) ? first : undefined;
      const pathname = locale ? `/${rest.join("/")}` : target.pathname;
      router.push(`${pathname}${target.search}${target.hash}`, locale ? { locale } : undefined);
    }

    for (const type of CARRY_EVENTS) document.addEventListener(type, carry, true);

    return () => {
      for (const type of CARRY_EVENTS) document.removeEventListener(type, carry, true);
    };
  }, [router, signupOrigins]);

  return null;
}
