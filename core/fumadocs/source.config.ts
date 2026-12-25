import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import jsonSchema from "fumadocs-mdx/plugins/json-schema";
import lastModified from "fumadocs-mdx/plugins/last-modified";
import { defineConfig, defineCollections } from "fumadocs-mdx/config";

import { affiliateSchema } from "./schemas/affiliate";
import { authSchema } from "./schemas/auth";
import { automationSchema } from "./schemas/automation";
import { blogPostsSchema } from "./schemas/blog-posts";
import { blogSchema } from "./schemas/blog";
import { compareSchema } from "./schemas/compare";
import { docsSchema } from "./schemas/docs";
import { featurePagesSchema } from "./schemas/feature-pages";
import { featuresSchema } from "./schemas/features";
import { forPagesSchema } from "./schemas/for-pages";
import { helpAndFeedbackSchema } from "./schemas/help-and-feedback";
import { homepageSchema } from "./schemas/homepage";
import { hubSchema } from "./schemas/hub";
import { legalSchema } from "./schemas/legal";
import { pricingSchema } from "./schemas/pricing";
import { collectionModules } from "./collection-modules";
import { commercialTokens } from "./commercial-tokens";
import { createGitLastModifiedResolver } from "./git-last-modified";

const gitLastModified = createGitLastModifiedResolver();

export const blog = defineCollections({
  type: "doc",
  dir: "content/blog",
  schema: blogSchema,
});

export const blogPosts = defineCollections({
  type: "doc",
  dir: "content/blog-posts",
  schema: blogPostsSchema,
});

export const legal = defineCollections({
  type: "doc",
  dir: "content/legal",
  schema: legalSchema,
});

export const docs = defineCollections({
  type: "doc",
  dir: "content/docs",
  schema: docsSchema,
});

export const apiDocs = defineCollections({
  type: "doc",
  dir: "content/api",
  schema: docsSchema,
});

export const about = defineCollections({
  type: "doc",
  dir: "content/about",
  schema: docsSchema,
});

export const contact = defineCollections({
  type: "doc",
  dir: "content/contact",
  schema: docsSchema,
});

export const apiOverview = defineCollections({
  type: "doc",
  dir: "content/api-overview",
  schema: docsSchema,
});

export const compare = defineCollections({
  type: "doc",
  dir: "content/compare",
  schema: hubSchema,
});

export const comparePages = defineCollections({
  type: "doc",
  dir: "content/compare-pages",
  schema: compareSchema,
});

export const forHub = defineCollections({
  type: "doc",
  dir: "content/for",
  schema: hubSchema,
});

export const pricing = defineCollections({
  type: "doc",
  dir: "content/pricing",
  schema: pricingSchema,
});

export const featurePages = defineCollections({
  type: "doc",
  dir: "content/feature-pages",
  schema: featurePagesSchema,
});

export const features = defineCollections({
  type: "doc",
  dir: "content/features",
  schema: featuresSchema,
});

export const featuresAll = defineCollections({
  type: "doc",
  dir: "content/features-all",
  schema: hubSchema,
});

export const forPages = defineCollections({
  type: "doc",
  dir: "content/for-pages",
  schema: forPagesSchema,
});

export const helpAndFeedback = defineCollections({
  type: "doc",
  dir: "content/help-and-feedback",
  schema: helpAndFeedbackSchema,
});

export const homepage = defineCollections({
  type: "doc",
  dir: "content/homepage",
  schema: homepageSchema,
});

export const automation = defineCollections({
  type: "doc",
  dir: "content/automation",
  schema: automationSchema,
});

export const auth = defineCollections({
  type: "doc",
  dir: "content/auth",
  schema: authSchema,
});

export const affiliate = defineCollections({
  type: "doc",
  dir: "content/affiliate",
  schema: affiliateSchema,
});

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      ...rehypeCodeDefaultOptions,
      defaultLanguage: "text",
      transformers: [
        ...(rehypeCodeDefaultOptions.transformers ?? []),
        {
          name: "language-attribute",
          pre(element) {
            element.properties["data-language"] = this.options.lang;
          },
        },
      ],
    },
  },
  plugins: [
    commercialTokens(),
    jsonSchema(),
    lastModified({ versionControl: gitLastModified }),
    collectionModules({ lastModified: gitLastModified }),
  ],
});
