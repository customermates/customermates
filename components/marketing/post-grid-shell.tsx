import type { ReactNode } from "react";

import type { Hero } from "@/core/fumadocs/schemas/common";

import { LandingHero } from "@/components/marketing/landing-hero";
import { MarketingSection } from "@/components/marketing/marketing-section";

type Props = {
  children: ReactNode;
  hero: Hero;
  shortTitle?: string;
};

export function PostGridShell({ children, hero, shortTitle }: Props) {
  return (
    <div className="flex w-full flex-col items-center">
      {shortTitle ? null : <LandingHero hero={hero} />}

      <MarketingSection
        className="mk-section-tight"
        headingAs="h1"
        spaceTop={shortTitle ? undefined : "small"}
        title={shortTitle}
      >
        <div className="grid grid-cols-1 gap-4 sm:auto-rows-fr sm:grid-cols-2 lg:grid-cols-3" data-hub-results="">
          {children}
        </div>
      </MarketingSection>
    </div>
  );
}
