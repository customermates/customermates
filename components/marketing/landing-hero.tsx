import type { ReactNode } from "react";
import type { Hero } from "@/core/fumadocs/schemas/common";

import { HeroAssurances } from "./hero-assurances";
import { MarketingHero } from "./marketing-hero";

type Props = {
  eyebrow?: string;
  hero: Hero;
  meta?: ReactNode;
  sourceBadge?: boolean;
};

export function LandingHero({ eyebrow, hero, meta, sourceBadge }: Props) {
  return (
    <div className="contents" data-landing-hero="">
      <MarketingHero
        description={hero.description}
        eyebrow={hero.eyebrow ?? eyebrow}
        footnotes={
          <>
            <HeroAssurances text={hero.hint} />

            {meta ? <div className="mt-1 text-xs text-muted-foreground">{meta}</div> : null}
          </>
        }
        primary={{ href: hero.buttonLeftHref, label: hero.buttonLeftText, note: hero.priceNote }}
        secondary={{ href: hero.buttonRightHref, label: hero.buttonRightText }}
        showOpenSourceBadge={hero.showOpenSourceBadge ?? true}
        sourceBadge={sourceBadge}
        title={hero.title}
        titleAccent={hero.titleAccent}
      />
    </div>
  );
}
