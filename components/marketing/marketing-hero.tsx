import type { ReactNode } from "react";

import { Play } from "lucide-react";

import { CONSENT_KEEP_CLEAR } from "@/components/acquisition/consent-keep-clear";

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
}: Props) {
  return (
    <section className="mk-hero-section relative isolate w-full" data-marketing-hero="">
      <div aria-hidden className="mk-hero-light" data-extend={children ? "" : undefined} />

      <HeroParticleField />

      <MarketingContainer className="relative pt-8 pb-10 sm:pt-20 sm:pb-12 lg:pt-24">
        <div
          className="mk-enter mx-auto flex max-w-(--mk-panel) flex-col items-center text-center"
          {...CONSENT_KEEP_CLEAR}
        >
          {sourceBadge ? (
            <SourceBadge className="mk-hero-chip" />
          ) : eyebrow ? (
            <p className="homepage-hero-badge" data-plain="">
              {eyebrow}
            </p>
          ) : showOpenSourceBadge ? (
            <AiBadge className="mk-hero-chip mb-6" />
          ) : null}

          <h1 className={eyebrow && !sourceBadge ? "mk-hero mt-3 sm:mt-6" : "mk-hero mt-3 sm:mt-4"}>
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
            <div className="mt-5 flex w-full flex-col items-stretch gap-3 sm:mt-9 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-center sm:gap-4">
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

        {children}
      </MarketingContainer>
    </section>
  );
}
