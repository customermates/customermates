import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { ARTICLE_OFFER_SLUGS, articleOfferTopic } from "@/app/[locale]/(static)/blog/article-offer-topic";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT } from "./walk";

type BlogFrontmatter = { offers: Record<string, { action: string; buttonLeftHref: string; description: string }> };

function blogFrontmatter(locale: string): BlogFrontmatter {
  const source = readFileSync(join(REPO_ROOT, "content", "blog", locale, "blog.mdx"), "utf8");
  return parse(/^---\n(.*?)\n---/su.exec(source)?.[1] ?? "") as BlogFrontmatter;
}

describe("offers inside blog posts", () => {
  it("gives every listed post one topic and falls back to follow-up", () => {
    const slugs = Object.values(ARTICLE_OFFER_SLUGS).flat();

    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.filter((slug) => !existsSync(join(REPO_ROOT, "content", "blog-posts", "en", `${slug}.mdx`)))).toEqual(
      [],
    );
    expect(articleOfferTopic("outlook-crm-integration")).toBe("inbox");
    expect(articleOfferTopic("claude-crm")).toBe("claude");
    expect(articleOfferTopic("tickler-file")).toBe("followup");
  });

  it("opens the same sign-up path for a topic in every language", () => {
    const reference = blogFrontmatter("en").offers;

    for (const locale of CONTENT_LOCALES) {
      const { offers } = blogFrontmatter(locale);
      const hrefs = (source: BlogFrontmatter["offers"]) =>
        Object.fromEntries(Object.entries(source).map(([topic, offer]) => [topic, offer.buttonLeftHref]));

      expect(hrefs(offers), locale).toEqual(hrefs(reference));
    }
  });

  it("shows the offer once, before the first section of the post", () => {
    const page = readFileSync(
      join(REPO_ROOT, "app", "[locale]", "(static)", "blog", "[slug]", "page.tsx"),
      "utf8",
    );

    expect(page.match(/<ArticleOffer\b/gu)).toHaveLength(1);
    expect(page).toContain("page.data.toc.find((item) => item.depth === 2)");
  });
});
