import type { Hero } from "@/core/fumadocs/schemas/common";

import { LandingHero } from "@/components/marketing/landing-hero";
import { LinkCard } from "@/components/marketing/link-card";
import { MarketingCardGrid } from "@/components/marketing/marketing-card-grid";
import { MarketingSection } from "@/components/marketing/marketing-section";

const GROUP_HEADING_CLASS = "mb-4 text-xl font-semibold tracking-tight text-foreground";

export type HubGridItem = {
  description: string;
  href: string;
  name: string;
};

export type HubGridGroup = {
  id: string;
  items: HubGridItem[];
  title: string;
};

type Props = {
  groups?: HubGridGroup[];
  hero: Hero;
  items: HubGridItem[];
  resultsTitle?: string;
  shortTitle?: string;
};

export function HubGridCards({ heading, items }: { heading: "h2" | "h3"; items: HubGridItem[] }) {
  return items.map((item) => (
    <li key={item.href}>
      <LinkCard heading={heading} href={item.href} text={item.description} title={item.name} />
    </li>
  ));
}

export function HubGrid({ groups = [], hero, items, resultsTitle, shortTitle }: Props) {
  const visibleGroups = groups.filter((group) => group.items.length > 0);
  const cardHeading = visibleGroups.length > 0 || resultsTitle ? "h3" : "h2";

  return (
    <div className="flex w-full flex-col items-center">
      {shortTitle ? null : <LandingHero hero={hero} />}

      <MarketingSection
        className="mk-section-tight"
        headingAs="h1"
        spaceTop={shortTitle ? undefined : "small"}
        title={shortTitle}
      >
        {visibleGroups.map((group) => (
          <section key={group.id} aria-labelledby={`hub-group-${group.id}`} className="mb-14" data-hub-group={group.id}>
            <h2 className={GROUP_HEADING_CLASS} id={`hub-group-${group.id}`}>
              {group.title}
            </h2>

            <MarketingCardGrid>
              <HubGridCards heading={cardHeading} items={group.items} />
            </MarketingCardGrid>
          </section>
        ))}

        {resultsTitle ? <h2 className={GROUP_HEADING_CLASS}>{resultsTitle}</h2> : null}

        <MarketingCardGrid data-hub-results="">
          <HubGridCards heading={cardHeading} items={items} />
        </MarketingCardGrid>
      </MarketingSection>
    </div>
  );
}
