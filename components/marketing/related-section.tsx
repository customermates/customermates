import type { ReactNode } from "react";

import { MarketingSection } from "./marketing-section";
import { RelatedPage, RelatedPages } from "./related-pages";

type Props = {
  children?: ReactNode;
  hrefs: readonly string[];
};

export function RelatedSection({ children, hrefs }: Props) {
  return (
    <MarketingSection className="mk-section-tight">
      <RelatedPages>
        {hrefs.map((href) => (
          <RelatedPage key={href} href={href} />
        ))}
      </RelatedPages>

      {children}
    </MarketingSection>
  );
}
