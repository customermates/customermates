import { frontmatterSchema } from "fumadocs-mdx/config";
import { z } from "zod";

import { ctaSchema } from "./common";

const heroSchema = z.object({
  buttonLeftHref: z.string(),
  buttonLeftText: z.string(),
  buttonRightHref: z.string(),
  buttonRightText: z.string(),
  description: z.string(),
  hint: z.string(),
  title: z.string(),
});

const articleOfferSchema = z.strictObject({
  action: z.string(),
  buttonLeftHref: z.string(),
  description: z.string(),
});

export const blogSchema = frontmatterSchema.extend({
  cta: ctaSchema,
  description: z.string(),
  hero: heroSchema,
  offers: z.strictObject({
    claude: articleOfferSchema,
    contacts: articleOfferSchema,
    followup: articleOfferSchema,
    inbox: articleOfferSchema,
    pricing: articleOfferSchema,
    selfhosted: articleOfferSchema,
  }),
  title: z.string(),
  topics: z.strictObject({
    groups: z.strictObject({
      agents: z.string(),
      choosing: z.string(),
      claude: z.string(),
      contacts: z.string(),
      followup: z.string(),
      pricing: z.string(),
      sales: z.string(),
    }),
    title: z.string(),
  }),
});
