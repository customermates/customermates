import { frontmatterSchema } from "fumadocs-mdx/config";
import { z } from "zod";

import { acquisitionPageSchema, relatedHrefsSchema } from "./common";

export const blogPostSchema = z.object({
  author: z.string(),
  by: z.string(),
  date: z.date().or(z.iso.date()),
  tags: z.array(z.string()),
  updated: z.date().or(z.iso.date()).optional(),
});
export type BlogPost = z.infer<typeof blogPostSchema>;

const heroSchema = z.object({
  description: z.string(),
  title: z.string(),
});

const datasetSchema = z.strictObject({
  anchor: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  description: z.string().min(50).max(5000),
  file: z.string().regex(/^\/downloads\/[a-z0-9-]+\.csv$/u),
  measuredOn: z.date().or(z.iso.date()),
  name: z.string(),
});

export const blogPostsSchema = frontmatterSchema.extend({
  acquisition: acquisitionPageSchema.optional(),
  blogPost: blogPostSchema,
  dataset: datasetSchema.optional(),
  description: z.string(),
  hero: heroSchema,
  relatedHrefs: relatedHrefsSchema.optional(),
  title: z.string(),
});
