import type { TOCItemType } from "fumadocs-core/toc";

import { TocDisclosure } from "@/components/shared/toc-disclosure";

import { MarketingContainer } from "./marketing-container";

type Props = {
  items: TOCItemType[];
};

export function LandingContents({ items }: Props) {
  return (
    <MarketingContainer className="lg:hidden print:hidden">
      <TocDisclosure className="mb-8" items={items} />
    </MarketingContainer>
  );
}
