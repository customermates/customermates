export const FOOTER_COLUMN_SIZE = 6;

export const FOOTER_PREFERRED_SLUGS = {
  "blog-posts": [
    "sales-follow-up-email",
    "tickler-file",
    "client-database-software",
    "agentic-crm",
    "ai-crm",
    "excel-crm-template",
  ],
  "feature-pages": [
    "claude-crm",
    "follow-up",
    "unified-inbox",
    "contact-management",
    "lead-management",
    "whatsapp-integration",
    "workflow-automation",
    "self-hosted",
  ],
  "for-pages": ["professional-services", "agencies", "consultants", "recruiting", "startups", "freelancers"],
} as const;

export type FooterCollection = keyof typeof FOOTER_PREFERRED_SLUGS;

export const FOOTER_RENDERED_COLLECTION_SIZE: Record<FooterCollection, number> = {
  "blog-posts": 3,
  "feature-pages": 8,
  "for-pages": FOOTER_COLUMN_SIZE,
};

export function footerPostLabel(title: string): string {
  return title.split(/\s*:\s/u)[0];
}

export function selectFooterSlugs(
  collection: FooterCollection,
  available: readonly string[],
  size: number = FOOTER_COLUMN_SIZE,
): string[] {
  const pool = new Set(available);
  const selected: string[] = [];

  for (const slug of FOOTER_PREFERRED_SLUGS[collection]) {
    if (selected.length >= size) break;
    if (!pool.delete(slug)) continue;
    selected.push(slug);
  }

  for (const slug of [...pool].sort()) {
    if (selected.length >= size) break;
    selected.push(slug);
  }

  return selected;
}
