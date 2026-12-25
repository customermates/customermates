import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ALL_LEGAL_DOCUMENTS, LEGAL_DOCUMENT_VERSIONS } from "@/constants/legal-documents";
import { CONTENT_LOCALES, type ContentLocale } from "@/i18n/locale-registry";
import { isNoindexPublicRoute, SITEMAP_CONTENT_ROUTES } from "@/i18n/routing";

import { REPO_ROOT } from "./walk";

const RECIPIENTS = [
  "Forward Email LLC",
  "Unipile SAS",
  "Vercel Inc.",
  "Databricks, Inc.",
  "Neon",
  "OVH GmbH",
  "Anthropic Ireland, Limited",
];

function legal(locale: ContentLocale, slug: string): string {
  return readFileSync(join(REPO_ROOT, "content", "legal", locale, `${slug}.mdx`), "utf8");
}

describe("business contacts page", () => {
  it("is no versioned legal document, so publishing or changing it mails no customer", () => {
    expect(ALL_LEGAL_DOCUMENTS).not.toContain("business-contacts");
    expect(Object.keys(LEGAL_DOCUMENT_VERSIONS)).not.toContain("business-contacts");
  });

  it("can be found: it is indexed and in the sitemap like the other legal pages", () => {
    expect(isNoindexPublicRoute("/business-contacts")).toBe(false);
    expect(SITEMAP_CONTENT_ROUTES).toContain("/business-contacts");
  });

  it.each(CONTENT_LOCALES)("names every recipient in %s and is linked from the imprint", (locale) => {
    const page = legal(locale, "business-contacts");
    for (const recipient of RECIPIENTS) expect(page, `${locale} does not name ${recipient}`).toContain(recipient);
    expect(page.match(/^## /gm)).toHaveLength(legal("de", "business-contacts").match(/^## /gm)!.length);
    expect(page).toContain("](/privacy)");
    expect(legal(locale, "imprint")).toContain("](/business-contacts)");
  });

  it.each(CONTENT_LOCALES)("carries the same date in %s as the binding German page", (locale) => {
    const date = /^_[^_\n]*?(\d{4}-\d{2}-\d{2})_$/m;
    const binding = legal("de", "business-contacts").match(date)?.[1];
    expect(binding).toBeDefined();
    expect(legal(locale, "business-contacts").match(date)?.[1]).toBe(binding);
  });
});
