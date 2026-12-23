import type { PUBLIC_ROUTES_SEO } from "@/i18n/routing";

import { templatePagesSource, templatesHubSource } from "@/core/templates/templates-source";

import {
  aboutSource,
  affiliateSource,
  apiDocsSource,
  apiOverviewSource,
  authSource,
  automationSource,
  blogPostsSource,
  blogSource,
  comparePagesSource,
  compareSource,
  contactSource,
  docsSource,
  featurePagesSource,
  featuresAllSource,
  featuresSource,
  forPagesSource,
  forSource,
  helpAndFeedbackSource,
  homepageSource,
  legalSource,
  pricingSource,
} from "./source";

export const ROUTE_SOURCE_MAP = {
  "/": {
    source: homepageSource,
    path: ["homepage"],
  },
  "/features": {
    source: featuresSource,
    path: ["features"],
  },
  "/features/all": {
    source: featuresAllSource,
    path: ["all"],
  },
  "/pricing": {
    source: pricingSource,
    path: ["pricing"],
  },
  "/n8n-crm": {
    source: automationSource,
    path: ["automation"],
  },
  "/about": {
    source: aboutSource,
    path: ["about"],
  },
  "/help-and-feedback": {
    source: helpAndFeedbackSource,
    path: ["help-and-feedback"],
  },
  "/imprint": {
    source: legalSource,
    path: ["imprint"],
  },
  "/privacy": {
    source: legalSource,
    path: ["privacy"],
  },
  "/terms": {
    source: legalSource,
    path: ["terms"],
  },
  "/subprocessors": {
    source: legalSource,
    path: ["subprocessors"],
  },
  "/dpa": {
    source: legalSource,
    path: ["dpa"],
  },
  "/business-contacts": {
    source: legalSource,
    path: ["business-contacts"],
  },
  "/auth/signin": {
    source: authSource,
    path: ["signin"],
  },
  "/auth/signup": {
    source: authSource,
    path: ["signup"],
  },
  "/auth/forgot-password": {
    source: authSource,
    path: ["forgot-password"],
  },
  "/auth/reset-password": {
    source: authSource,
    path: ["reset-password"],
  },
  "/blog": {
    source: blogSource,
    path: ["blog"],
  },
  "/blog/:slug": {
    source: blogPostsSource,
    path: [":slug"],
  },
  "/compare": {
    source: compareSource,
    path: ["compare"],
  },
  "/compare/:competitor": {
    source: comparePagesSource,
    path: [":competitor"],
  },
  "/for": {
    source: forSource,
    path: ["for"],
  },
  "/for/:industry": {
    source: forPagesSource,
    path: [":industry"],
  },
  "/templates": {
    source: templatesHubSource,
    path: ["templates"],
  },
  "/templates/:slug": {
    source: templatePagesSource,
    path: [":slug"],
  },
  "/features/:slug": {
    source: featurePagesSource,
    path: [":slug"],
  },
  "/affiliate": {
    source: affiliateSource,
    path: ["affiliate"],
  },
  "/docs": {
    source: docsSource,
    path: ["intro-page"],
  },
  "/docs/:slug": {
    source: docsSource,
    path: [":slug"],
  },
  "/contact": {
    source: contactSource,
    path: ["contact"],
  },
  "/docs/openapi": {
    source: apiOverviewSource,
    path: ["openapi"],
  },
  "/docs/openapi/:slug": {
    source: apiDocsSource,
    path: [":slug"],
  },
} satisfies Record<
  (typeof PUBLIC_ROUTES_SEO)[number] | "/contact" | "/docs/openapi" | "/docs/openapi/:slug",
  { source: unknown; path: string[] }
>;
