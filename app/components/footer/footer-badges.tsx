"use client";

import { useTranslations } from "next-intl";

import { BRAND_DOMAIN } from "@/core/config/brand";
import { cn } from "@/core/utils/cn";

type Badge = {
  name: string;
  platform: string;
  kind: "featured" | "reviews";
  href: string;
  light: string;
  dark: string;
  width: number;
  height: number;
  nofollow?: boolean;
};

const BADGES: Badge[] = [
  {
    name: "uneed",
    platform: "Uneed",
    kind: "featured",
    href: "https://www.uneed.best/tool/customermates",
    light: "/images/light/uneed-badge.png",
    dark: "/images/dark/uneed-badge.png",
    width: 140,
    height: 54,
    nofollow: true,
  },
  {
    name: "sourceforge",
    platform: "SourceForge",
    kind: "reviews",
    href: "https://sourceforge.net/software/product/Customermates/?pk_campaign=badge&pk_source=vendor",
    light: "/images/light/sourceforge-badge.svg",
    dark: "/images/dark/sourceforge-badge.svg",
    width: 124,
    height: 143,
    nofollow: true,
  },
  {
    name: "twelve-tools",
    platform: "Twelve Tools",
    kind: "featured",
    href: "https://twelve.tools",
    light: "/images/light/twelve-tools-badge.svg",
    dark: "/images/dark/twelve-tools-badge.svg",
    width: 200,
    height: 54,
  },
  {
    name: "wired-business",
    platform: "Wired Business",
    kind: "featured",
    href: "https://wired.business",
    light: "/images/light/wired-business-badge.svg",
    dark: "/images/dark/wired-business-badge.svg",
    width: 200,
    height: 54,
  },
  {
    name: "startup-fame",
    platform: "Startup Fame",
    kind: "featured",
    href: `https://startupfa.me/s/customermates?utm_source=${BRAND_DOMAIN}`,
    light: "/images/light/startup-fame-badge.webp",
    dark: "/images/dark/startup-fame-badge.webp",
    width: 171,
    height: 54,
  },
  {
    name: "open-launch",
    platform: "Open-Launch",
    kind: "featured",
    href: "https://open-launch.com/projects/customermates",
    light: "/images/light/open-launch-badge.svg",
    dark: "/images/dark/open-launch-badge.svg",
    width: 200,
    height: 50,
  },
  {
    name: "1000-tools",
    platform: "1000 Tools",
    kind: "featured",
    href: "https://1000tools.best/projects/customermates?utm_source=badge",
    light: "/images/brand/1000-tools-badge.svg",
    dark: "/images/brand/1000-tools-badge.svg",
    width: 150,
    height: 44,
  },
];

const MARQUEE_GAP_REM = 2.5;
const MARQUEE_COPIES = 4;

const MARQUEE_STYLES = `
@keyframes footer-badges-marquee {
  from { transform: translateX(0); }
  to { transform: translateX(calc(-${100 / MARQUEE_COPIES}% - ${MARQUEE_GAP_REM / MARQUEE_COPIES}rem)); }
}
.footer-badges-mask {
  -webkit-mask-image: linear-gradient(to right, transparent 0%, black 8%, black 92%, transparent 100%);
  mask-image: linear-gradient(to right, transparent 0%, black 8%, black 92%, transparent 100%);
}
.footer-badges-mask:has(:focus-visible) {
  -webkit-mask-image: none;
  mask-image: none;
}
.footer-badges-track:has(:focus-visible) {
  animation: none !important;
  transform: translateX(0) !important;
}
@media print, (prefers-reduced-motion: reduce) {
  .footer-badges-track { animation: none !important; }
}
@media print, (prefers-reduced-motion: reduce) and (width < 64rem) {
  .footer-badges-mask {
    -webkit-mask-image: none;
    mask-image: none;
  }
  .footer-badges-track {
    flex-wrap: wrap;
    gap: 1.25rem 2rem;
    justify-content: center;
    width: auto;
  }
  .footer-badges-track > [aria-hidden] { display: none; }
}
`;

const BADGE_CLASS = "shrink-0 opacity-70 grayscale";

function BadgeImages({ alt, badge }: { alt: string; badge: Badge }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- third-party badge images are served by the listing platforms. */}
      <img
        alt={alt}
        className="h-8 w-auto dark:hidden"
        height={badge.height}
        loading="lazy"
        src={badge.light}
        width={badge.width}
      />

      {/* eslint-disable-next-line @next/next/no-img-element -- third-party badge images are served by the listing platforms. */}
      <img
        alt={alt}
        className="h-8 w-auto not-dark:hidden"
        height={badge.height}
        loading="lazy"
        src={badge.dark}
        width={badge.width}
      />
    </>
  );
}

function BadgeLink({ badge, label }: { badge: Badge; label: string }) {
  return (
    <a
      className={cn(
        BADGE_CLASS,
        "transition-[opacity,filter] duration-200 hover:opacity-100 hover:grayscale-0 focus-visible:opacity-100 focus-visible:grayscale-0",
      )}
      href={badge.href}
      rel={badge.nofollow ? "nofollow noopener noreferrer" : "noopener noreferrer"}
      target="_blank"
    >
      <BadgeImages alt={label} badge={badge} />
    </a>
  );
}

function BadgeCopy({ badge }: { badge: Badge }) {
  return (
    <span aria-hidden className={BADGE_CLASS}>
      <BadgeImages alt="" badge={badge} />
    </span>
  );
}

export function FooterBadges() {
  const t = useTranslations();
  return (
    <>
      <style>{MARQUEE_STYLES}</style>

      <div className="border-t border-border pt-6 pb-4">
        <p className="mb-5 text-center text-xs uppercase tracking-[0.2em] text-subdued">{t("Footer.featuredOn")}</p>

        <div className="footer-badges-mask -m-1 overflow-hidden p-1">
          <div className="footer-badges-track flex w-max items-center gap-10 animate-[footer-badges-marquee_25s_linear_infinite] hover:[animation-play-state:paused]">
            {BADGES.map((badge) => (
              <BadgeLink
                key={badge.name}
                badge={badge}
                label={
                  badge.kind === "reviews"
                    ? t("Footer.reviewsOnPlatform", { platform: badge.platform })
                    : t("Footer.featuredOnPlatform", { platform: badge.platform })
                }
              />
            ))}

            {Array.from({ length: MARQUEE_COPIES - 1 }).flatMap((_, copyIndex) =>
              BADGES.map((badge) => <BadgeCopy key={`${copyIndex}-${badge.name}`} badge={badge} />),
            )}
          </div>
        </div>
      </div>
    </>
  );
}
