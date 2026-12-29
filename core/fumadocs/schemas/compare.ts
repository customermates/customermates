import { frontmatterSchema } from "fumadocs-mdx/config";
import { z } from "zod";

import { ctaSchema, heroSchema, relatedHrefsSchema } from "./common";
import { compareSectionsSchema } from "./landing-sections";

const comparisonFeatureSchema = z.object({
  name: z.string(),
  source: z.union([z.boolean(), z.string()]),
  competitor: z.union([z.boolean(), z.string()]),
  competitor2: z.union([z.boolean(), z.string()]).optional(),
});

const comparisonItemSchema = z.object({
  title: z.string(),
  features: z.array(comparisonFeatureSchema),
});

export const comparisonTableSchema = z
  .object({
    competitorName: z.string(),
    competitor2Name: z.string().optional(),
    sections: z.array(comparisonItemSchema),
    title: z.string(),
  })
  .superRefine(({ competitor2Name, sections }, context) => {
    if (!competitor2Name) return;

    sections.forEach((section, sectionIndex) => {
      section.features.forEach((feature, featureIndex) => {
        if (feature.competitor2 !== undefined) return;

        context.addIssue({
          code: "custom",
          path: ["sections", sectionIndex, "features", featureIndex, "competitor2"],
          message: `The row "${feature.name}" has no value for ${competitor2Name}.`,
        });
      });
    });
  });

export const compareSchema = frontmatterSchema.extend({
  comparison: comparisonTableSchema,
  cta: ctaSchema,
  description: z.string(),
  hero: heroSchema,
  relatedHrefs: relatedHrefsSchema,
  sections: compareSectionsSchema,
  competitorName: z.string(),
  title: z.string(),
});
