import type { ComponentProps } from "react";

import { CTASection } from "./cta-section";
import { OverviewLinks } from "./overview-links";
import { RelatedSection } from "./related-section";

type Props = {
  cta: ComponentProps<typeof CTASection>;
  path: string;
  relatedHrefs: readonly string[];
};

export function PageEnding({ cta, path, relatedHrefs }: Props) {
  return (
    <>
      <RelatedSection hrefs={relatedHrefs}>
        <OverviewLinks path={path} relatedHrefs={relatedHrefs} />
      </RelatedSection>

      <CTASection {...cta} />
    </>
  );
}
