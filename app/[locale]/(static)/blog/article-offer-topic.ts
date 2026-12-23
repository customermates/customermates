export const ARTICLE_OFFER_SLUGS = {
  claude: [
    "agentforce",
    "agentic-ai",
    "agentic-crm",
    "ai-crm",
    "ai-in-sales",
    "ai-sales-agent",
    "best-mcp-servers-for-sales",
    "chatgpt-for-sales",
    "claude-connectors",
    "claude-crm",
    "claude-data-privacy",
    "claude-for-sales",
    "claude-outlook-gmail",
    "claude-skills-follow-up",
    "copilot-for-sales",
    "crm-mcp-servers",
    "hubspot-mcp",
    "mcp-vs-api",
    "n8n-mcp",
    "salesforce-mcp",
    "what-is-an-mcp-server",
  ],
  contacts: [
    "client-database-software",
    "contact-list-template",
    "crm-database",
    "customer-segmentation",
    "digital-rolodex",
    "excel-crm-template",
    "google-sheets-crm",
  ],
  inbox: [
    "complaint-management",
    "crm-with-linkedin-and-email",
    "customer-interaction-management",
    "gmail-crm-integration",
    "outlook-crm-integration",
    "sales-channels",
  ],
  pricing: [
    "affordable-crm-software",
    "attio-pricing",
    "best-crm-startups",
    "crm-comparison",
    "crm-cost",
    "crm-for-small-business",
    "crm-systems",
    "free-crm",
    "hubspot-pricing",
    "pipedrive-pricing",
    "salesforce-pricing",
    "zoho-crm-pricing",
  ],
  selfhosted: ["customizable-crm", "gdpr-crm", "open-source-crm"],
} as const;

export type ArticleOfferTopic = keyof typeof ARTICLE_OFFER_SLUGS | "followup";

const TOPIC_BY_SLUG = new Map<string, ArticleOfferTopic>(
  (Object.keys(ARTICLE_OFFER_SLUGS) as (keyof typeof ARTICLE_OFFER_SLUGS)[]).flatMap((topic) =>
    ARTICLE_OFFER_SLUGS[topic].map((slug) => [slug, topic] as const),
  ),
);

export function articleOfferTopic(slug: string): ArticleOfferTopic {
  return TOPIC_BY_SLUG.get(slug) ?? "followup";
}
