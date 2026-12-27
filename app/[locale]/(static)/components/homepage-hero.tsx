import type { Hero } from "@/core/fumadocs/schemas/homepage";

import { ArrowRight, Play } from "lucide-react";
import { useTranslations } from "next-intl";

import { CONSENT_KEEP_CLEAR } from "@/components/acquisition/consent-keep-clear";
import { AgentStartPill } from "@/components/agent-start/agent-start-pill";
import { CONNECT_AGENT_PATH } from "@/core/agent-start/connect-agent-path";

import { HeadingText } from "@/components/marketing/heading-text";
import { HomepageHeroParticles } from "@/components/marketing/homepage-hero-particles";
import { marketingButtonClassName } from "@/components/marketing/marketing-button";
import { MarketingContainer } from "@/components/marketing/marketing-container";
import { AppLink } from "@/components/shared/app-link";

import { HomepageHeroDrift } from "./homepage-hero-drift";
import { HomepageHeroPicker } from "./homepage-hero-picker";
import { homepageHeroSignupHref } from "./homepage-hero-signup";

type Props = {
  heroSection: Hero;
};

export function HomepageHero({ heroSection }: Props) {
  const { assurances, badge, picker, primaryCta, secondaryCta, subtitle, title } = heroSection;
  const t = useTranslations();
  const agentActions = (
    <AgentStartPill className="homepage-hero-agent-pill" href={CONNECT_AGENT_PATH} label={t("AgentStart.label")} />
  );

  return (
    <section className="mk-hero-section relative isolate w-full" data-homepage-hero="" data-homepage-section="hero">
      <div aria-hidden className="mk-hero-light" />

      <div aria-hidden className="homepage-hero-field">
        <HomepageHeroParticles className="block size-full" />
      </div>

      <MarketingContainer className="relative pt-14 pb-12 sm:pt-20 sm:pb-14 lg:pt-24 lg:pb-16">
        <div
          className="mk-enter relative z-10 mx-auto flex max-w-200 flex-col items-center text-center"
          data-homepage-hero-column=""
          {...CONSENT_KEEP_CLEAR}
        >
          <p data-plain className="homepage-hero-badge">
            {badge}
          </p>

          <h1 className="mk-hero mt-6">
            <HeadingText text={title} />
          </h1>

          <p className="mk-lede homepage-hero-lede mt-5">{subtitle}</p>

          <div className="mt-7 w-full" data-homepage-hero-actions="">
            {picker ? (
              <HomepageHeroPicker
                choices={picker.choices.map((choice) => ({
                  href: homepageHeroSignupHref(choice.template),
                  label: choice.label,
                  template: choice.template,
                }))}
                cta={picker.cta}
                question={picker.question}
              >
                {agentActions}
              </HomepageHeroPicker>
            ) : primaryCta ? (
              <div className="flex w-full flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-center sm:gap-2">
                <AppLink
                  appearance="unstyled"
                  className={marketingButtonClassName({ size: "lg" })}
                  data-homepage-hero-cta=""
                  href={primaryCta.href}
                >
                  {primaryCta.label}

                  <ArrowRight aria-hidden data-mk-arrow="" />
                </AppLink>

                {agentActions}
              </div>
            ) : null}
          </div>

          <ul className="homepage-hero-assurances mt-5" data-homepage-assurances="">
            <li>
              <a className="homepage-hero-film" data-homepage-hero-film="" href={secondaryCta.href}>
                <Play aria-hidden className="size-3 fill-current" />

                {secondaryCta.label}
              </a>
            </li>

            <li>{assurances.noCard}</li>

            <li>{assurances.database}</li>
          </ul>
        </div>
      </MarketingContainer>

      <HomepageHeroDrift />
    </section>
  );
}
