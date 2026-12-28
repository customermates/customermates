const OVERVIEWS = {
  "/blog/best-crm-startups": ["/for"],
  "/blog/crm-for-independent-consultants": ["/for"],
  "/blog/crm-for-small-business": ["/for"],
  "/compare": ["/blog/crm-comparison"],
  "/compare/*": ["/compare", "/blog/crm-comparison"],
  "/features/api": ["/n8n-crm"],
  "/for": ["/blog/crm-for-independent-consultants", "/blog/crm-for-small-business", "/blog/best-crm-startups"],
  "/for/*": ["/for"],
  "/n8n-crm": ["/features/api"],
} as const satisfies Record<string, readonly string[]>;

export type OverviewHref = (typeof OVERVIEWS)[keyof typeof OVERVIEWS][number];

export function overviewHrefs(path: string): readonly OverviewHref[] {
  const entries: Partial<Record<string, readonly OverviewHref[]>> = OVERVIEWS;
  return entries[path] ?? entries[path.replace(/[^/]+$/u, "*")] ?? [];
}
