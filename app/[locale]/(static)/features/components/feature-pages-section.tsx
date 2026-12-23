import { getTranslations } from "next-intl/server";

import { type HubGridItem, HubGridCards } from "@/components/marketing/hub-grid";
import { MarketingCardGrid } from "@/components/marketing/marketing-card-grid";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { featurePagesSource } from "@/core/fumadocs/source";
import { type ContentLocale, formattingTagFor } from "@/i18n/locale-registry";

export async function FeaturePagesSection({ locale }: { locale: ContentLocale }) {
  const t = await getTranslations();
  const collator = new Intl.Collator(formattingTagFor(locale));
  const items = featurePagesSource
    .getPages(locale)
    .map(
      ({ data, slugs }): HubGridItem => ({
        description: data.description,
        href: `/features/${slugs[0]}`,
        name: data.featureName,
      }),
    )
    .sort((a, b) => collator.compare(a.name, b.name));

  return (
    <MarketingSection
      className="mk-section-tight scroll-mt-[var(--toc-anchor-offset)]"
      id="all-features"
      title={t("NavigationBar.public.allFeatures")}
    >
      <MarketingCardGrid>
        <HubGridCards heading="h3" items={items} />
      </MarketingCardGrid>
    </MarketingSection>
  );
}
