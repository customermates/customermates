import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";

import { BLOG_TOPICS } from "@/app/[locale]/(static)/blog/blog-topics";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT, walkFiles } from "./walk";

function publishedSlugs(locale: string): string[] {
  return walkFiles(join(REPO_ROOT, "content", "blog-posts", locale), (path) => path.endsWith(".mdx"))
    .map((path) => basename(path, ".mdx"))
    .sort();
}

describe("topic index of the blog", () => {
  it("lists every article in exactly one topic, so each is one click from the blog", () => {
    const listed = Object.values(BLOG_TOPICS).flat();

    expect(new Set(listed).size, "an article stands in two topics").toBe(listed.length);
    expect([...listed].sort()).toEqual(publishedSlugs("en"));
  });

  it("knows no article of another language that the index would leave out", () => {
    const listed = new Set<string>(Object.values(BLOG_TOPICS).flat());

    for (const locale of CONTENT_LOCALES)
      expect(
        publishedSlugs(locale).filter((slug) => !listed.has(slug)),
        locale,
      ).toEqual([]);
  });
});
