import type { ComparisonColumn } from "@/components/marketing/responsive-comparison-table";

import { ThemedImage } from "@/components/shared/themed-image";
import { BRAND_NAME } from "@/core/config/brand";
import { ResponsiveComparisonTable } from "@/components/marketing/responsive-comparison-table";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { SectionHeader } from "@/components/marketing/section-header";

export type ComparisonFeature = {
  competitor?: string | boolean;
  competitor2?: string | boolean;
  name: string;
  source: string | boolean;
};

export type ComparisonSection = {
  features: ComparisonFeature[];
  title: string;
};

export type ComparisonTableProps = {
  competitor2Name?: string;
  competitorName?: string;
  eyebrow?: string;
  sections: ComparisonSection[];
  title: string;
};

export function ComparisonTable({ competitor2Name, competitorName, eyebrow, sections, title }: ComparisonTableProps) {
  const competitors = [
    { key: "competitor", name: competitorName },
    { key: "competitor2", name: competitor2Name },
  ] as const;
  const comparedColumns = competitors.flatMap(({ key, name }) => (name ? [{ key, header: name }] : []));

  const columns: ComparisonColumn[] = [
    {
      featured: comparedColumns.length > 0,
      key: "source",
      label: BRAND_NAME,
      header: (
        <ThemedImage
          alt={BRAND_NAME}
          className="mx-auto h-auto w-full max-w-32.5"
          height={27}
          src="customermates.svg"
          width={150}
        />
      ),
    },
    ...comparedColumns,
  ];

  const mappedSections = sections.map((section) => ({
    title: section.title,
    rows: section.features.map((feature) => ({
      label: feature.name,
      values: [
        feature.source,
        ...comparedColumns.map(({ key, header }) => {
          const value = feature[key];
          if (value === undefined) throw new Error(`The row "${feature.name}" has no value for ${header}.`);

          return value;
        }),
      ],
    })),
  }));

  return (
    <MarketingSection className="mk-section" id="comparison">
      <SectionHeader eyebrow={eyebrow} title={title} />

      <div className="mx-auto max-w-5xl">
        <ResponsiveComparisonTable columns={columns} sections={mappedSections} />
      </div>
    </MarketingSection>
  );
}
