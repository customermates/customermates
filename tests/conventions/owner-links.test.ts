import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT } from "./walk";

const FOLDERS: Record<string, string> = {
  blog: "blog-posts",
  compare: "compare-pages",
  features: "feature-pages",
  for: "for-pages",
};

// The page that shall answer a search, and the pages on the same subject that lead to it and are named by it.
const OWNER_PAGES: Record<string, readonly string[]> = {
  "/blog/agentic-crm": [
    "/blog/agentforce",
    "/blog/agentic-ai",
    "/blog/ai-crm",
    "/blog/ai-in-sales",
    "/blog/ai-sales-agent",
    "/features/ai-native-crm",
  ],
  "/blog/best-mcp-servers-for-sales": [
    "/blog/crm-mcp-servers",
    "/blog/hubspot-mcp",
    "/blog/mcp-vs-api",
    "/blog/n8n-mcp",
    "/blog/salesforce-mcp",
  ],
  "/blog/claude-connectors": [
    "/blog/claude-crm",
    "/blog/claude-data-privacy",
    "/blog/claude-for-sales",
    "/blog/claude-outlook-gmail",
    "/blog/claude-skills-follow-up",
    "/features/claude-linkedin",
  ],
  "/blog/claude-crm": [
    "/blog/claude-connectors",
    "/blog/claude-data-privacy",
    "/blog/claude-for-sales",
    "/blog/crm-mcp-servers",
    "/blog/hubspot-mcp",
    "/blog/what-is-an-mcp-server",
    "/features/claude-crm",
  ],
  "/blog/sales-forecasting": ["/blog/sales-plan-template", "/features/pipeline", "/features/reporting"],
  "/features/cloud-crm": ["/blog/gdpr-crm"],
  "/blog/client-database-software": [
    "/blog/contact-list-template",
    "/blog/crm-database",
    "/blog/excel-crm-template",
    "/blog/google-sheets-crm",
    "/features/contact-management",
  ],
  "/blog/crm-cost": [
    "/blog/affordable-crm-software",
    "/blog/attio-pricing",
    "/blog/crm-for-small-business",
    "/blog/free-crm",
    "/blog/hubspot-pricing",
    "/blog/pipedrive-pricing",
    "/blog/salesforce-pricing",
    "/blog/zoho-crm-pricing",
  ],
  "/blog/crm-mcp-servers": [
    "/blog/best-mcp-servers-for-sales",
    "/blog/claude-crm",
    "/blog/hubspot-mcp",
    "/blog/mcp-vs-api",
    "/blog/salesforce-mcp",
    "/blog/what-is-an-mcp-server",
    "/features/api",
  ],
  "/blog/digital-rolodex": [
    "/blog/client-database-software",
    "/blog/contact-list-template",
    "/blog/tickler-file",
    "/for/personal",
  ],
  "/blog/open-source-crm": [
    "/blog/customizable-crm",
    "/blog/free-crm",
    "/compare/espocrm-alternative",
    "/compare/odoo",
    "/compare/suitecrm-alternative",
    "/compare/twenty-alternative",
    "/compare/vtiger-alternative",
    "/features/self-hosted",
  ],
  "/blog/outlook-crm-integration": [
    "/blog/calendly-crm-integration",
    "/blog/claude-outlook-gmail",
    "/blog/copilot-for-sales",
    "/blog/gmail-crm-integration",
    "/compare/microsoft-dynamics-alternative",
    "/features/unified-inbox",
  ],
  "/blog/sales-follow-up-email": [
    "/blog/claude-skills-follow-up",
    "/blog/cold-calling",
    "/blog/cold-email-templates",
    "/blog/tickler-file",
    "/features/follow-up",
  ],
  "/blog/tickler-file": [
    "/blog/digital-rolodex",
    "/blog/sales-follow-up-email",
    "/features/follow-up",
    "/features/task-management",
  ],
  "/compare/attio-alternative": [
    "/blog/attio-pricing",
    "/compare/breakcold-alternative",
    "/compare/folk",
    "/compare/notion-alternative",
    "/compare/twenty-alternative",
  ],
  "/compare/folk": [
    "/compare/attio-alternative",
    "/compare/breakcold-alternative",
    "/compare/kondo-alternative",
    "/compare/salesflare-alternative",
  ],
  "/features/ai-native-crm": ["/blog/agentic-crm", "/blog/ai-crm", "/features/claude-crm"],
  "/features/api": [
    "/blog/crm-erp-integration",
    "/blog/mcp-vs-api",
    "/blog/n8n-mcp",
    "/features/integrations",
    "/features/workflow-automation",
  ],
  "/features/claude-crm": [
    "/blog/claude-crm",
    "/blog/crm-mcp-servers",
    "/features/ai-native-crm",
    "/features/claude-linkedin",
  ],
  "/features/claude-linkedin": [
    "/blog/claude-connectors",
    "/blog/claude-for-sales",
    "/compare/kondo-alternative",
    "/features/claude-crm",
    "/features/linkedin-integration",
  ],
  "/features/contact-management": [
    "/blog/client-database-software",
    "/blog/contact-list-template",
    "/blog/crm-database",
    "/blog/customer-interaction-management",
    "/blog/key-account-management",
    "/features/simple-crm",
  ],
  "/features/linkedin-integration": [
    "/compare/breakcold-alternative",
    "/compare/folk",
    "/compare/kondo-alternative",
    "/features/claude-linkedin",
    "/features/unified-inbox",
  ],
  "/features/whatsapp-integration": [
    "/compare/superchat-alternative",
    "/features/linkedin-integration",
    "/features/unified-inbox",
  ],
};

function linksOf(source: string): Set<string> {
  return new Set(
    [...source.matchAll(/(?:\]\(|[hH]ref="|^ +- )(\/(?:blog|compare|features|for)\/[a-z0-9-]+)/gmu)].map(
      (match) => match[1],
    ),
  );
}

function linksOn(path: string, locale: string): Set<string> {
  const [, section, slug] = path.split("/");
  return linksOf(readFileSync(join(REPO_ROOT, "content", FOLDERS[section], locale, `${slug}.mdx`), "utf8"));
}

describe("owner pages", () => {
  it.each(CONTENT_LOCALES)("are one click from every page on their subject, and lead back to it (%s)", (locale) => {
    const missing = Object.entries(OWNER_PAGES).flatMap(([owner, supports]) => {
      const named = linksOn(owner, locale);
      return supports.flatMap((support) => [
        ...(linksOn(support, locale).has(owner) ? [] : [`${support} does not lead to ${owner}`]),
        ...(named.has(support) ? [] : [`${owner} does not name ${support}`]),
      ]);
    });

    expect(missing).toEqual([]);
  });

  it("reads links from the text, from components and from the related pages", () => {
    expect(
      linksOf('relatedHrefs:\n  - /blog/a\n---\n[b](/features/b#part) <LinkCard href="/for/c" /> /compare/d'),
    ).toEqual(new Set(["/blog/a", "/features/b", "/for/c"]));
  });
});
