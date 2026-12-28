import type { ComponentProps } from "react";

import { CTASection } from "./cta-section";
import { MarketingSection } from "./marketing-section";
import { OverviewLinks } from "./overview-links";
import { RelatedPage, RelatedPages } from "./related-pages";

type Props = {
  cta: ComponentProps<typeof CTASection>;
  path: string;
  relatedHrefs: readonly string[];
};

export function PageEnding({ cta, path, relatedHrefs }: Props) {
  return (
    <>
      <MarketingSection className="mk-section-tight">
        <RelatedPages>
          {relatedHrefs.map((href) => (
            <RelatedPage key={href} href={href} />
          ))}
        </RelatedPages>

        <OverviewLinks path={path} />
      </MarketingSection>

      <CTASection {...cta} />
    </>
  );
}
