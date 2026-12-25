import type { ReactNode } from "react";

import { Play } from "lucide-react";

import { CONSENT_KEEP_CLEAR } from "@/components/acquisition/consent-keep-clear";
import { cn } from "@/core/utils/cn";

import { AiBadge } from "./ai-badge";
import { HeroParticleField } from "./hero-particle-field";
import { SourceBadge } from "./source-badge";
import { MarketingButton } from "./marketing-button";
import { MarketingContainer } from "./marketing-container";
import { TwoToneTitle } from "./section-header";

type Action = {
  href: string;
  label: string;
};

type Props = {
  children?: ReactNode;
  description: string;
  eyebrow?: string;
  footnotes?: ReactNode;
  primary?: Action & { note?: string };
  secondary?: Action & { play?: boolean };
  showOpenSourceBadge?: boolean;
  sourceBadge?: boolean;
  title: string;
  titleAccent?: string;
  visual?: ReactNode;
};

export function MarketingHero({
  children,
  description,
  eyebrow,
  footnotes,
  primary,
  secondary,
  showOpenSourceBadge = true,
  sourceBadge = false,
  title,
  titleAccent,
  visual,
}: Props) {
  const hasEyebrow = Boolean(eyebrow) && !sourceBadge;
  const hasChip = sourceBadge || (showOpenSourceBadge && !eyebrow);

  return (
    <section className="mk-hero-section relative isolate w-full" data-marketing-hero="">
      <div aria-hidden className="mk-hero-light" data-extend={children ? "" : undefined} />

      <HeroParticleField mark={!visual} />

      <MarketingContainer
        className={cn(
          "relative pt-8 pb-10 sm:pt-20 sm:pb-12 lg:pt-24",
          visual && "grid gap-12 lg:grid-cols-2 lg:items-start lg:gap-16",
        )}
      >
        <div
          className={cn(
            "mk-enter flex flex-col",
            visual ? "min-w-0 items-start" : "mx-auto max-w-(--mk-panel) items-center text-center",
          )}
          {...CONSENT_KEEP_CLEAR}
        >
          {sourceBadge ? (
            <SourceBadge className="mk-hero-chip" />
          ) : eyebrow ? (
            <p className="homepage-hero-badge" data-plain="">
              {eyebrow}
            </p>
          ) : showOpenSourceBadge ? (
            <AiBadge className="mk-hero-chip" />
          ) : null}

          <h1
            className={cn(visual ? "mk-display" : "mk-hero", hasChip && "mt-3 sm:mt-4", hasEyebrow && "mt-3 sm:mt-6")}
          >
            {titleAccent ? (
              <>
                {`${title} `}

                <span className="mk-quiet">{titleAccent}</span>
              </>
            ) : (
              <TwoToneTitle title={title} />
            )}
          </h1>

          <p className="mk-lede mt-3 sm:mt-6">{description}</p>

          {primary || secondary ? (
            <div
              className={cn(
                "mt-5 flex w-full flex-col items-stretch gap-3 sm:mt-9 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-4",
                !visual && "sm:justify-center",
              )}
            >
              {primary ? (
                <MarketingButton arrow href={primary.href} size="lg">
                  {primary.label}
                </MarketingButton>
              ) : null}

              {primary?.note ? (
                <p
                  className="mk-hero-footnotes font-medium max-sm:-mt-1 sm:order-last sm:basis-full"
                  data-hero-price-note=""
                >
                  {primary.note}
                </p>
              ) : null}

              {secondary ? (
                secondary.play ? (
                  <a className="mk-button mk-button-lg mk-button-ghost" href={secondary.href}>
                    <span aria-hidden className="mk-play">
                      <Play className="!size-3 fill-current" />
                    </span>

                    {secondary.label}
                  </a>
                ) : (
                  <MarketingButton href={secondary.href} size="lg" variant="secondary">
                    {secondary.label}
                  </MarketingButton>
                )
              ) : null}
            </div>
          ) : null}

          {footnotes ? <div className="mk-hero-footnotes mt-5 grid gap-1">{footnotes}</div> : null}
        </div>

        {visual ? <div className="min-w-0">{visual}</div> : null}

        {children}
      </MarketingContainer>
    </section>
  );
}
