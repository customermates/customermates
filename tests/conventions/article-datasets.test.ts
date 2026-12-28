import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT, walkFiles } from "./walk";

type Dataset = { anchor: string; file: string; measuredOn: string; name: string };

function datasets(locale: string) {
  return walkFiles(join(REPO_ROOT, "content", "blog-posts", locale), (path) => path.endsWith(".mdx")).flatMap((path) => {
    const source = readFileSync(path, "utf8");
    const { dataset } = parse(/^---\n(.*?)\n---/su.exec(source)?.[1] ?? "") as { dataset?: Dataset };
    return dataset ? [{ dataset, slug: basename(path, ".mdx"), source }] : [];
  });
}

describe("articles with figures of our own", () => {
  it("names the same table, day and address in every language", () => {
    const facts = (locale: string) =>
      Object.fromEntries(
        datasets(locale).map(({ dataset: { anchor, file, measuredOn }, slug }) => [slug, { anchor, file, measuredOn }]),
      );
    const reference = facts("en");

    expect(Object.keys(reference)).not.toEqual([]);
    for (const locale of CONTENT_LOCALES) expect(facts(locale), locale).toEqual(reference);
  });

  it("offers the table and a text to cite that leads to the measured section", () => {
    for (const locale of CONTENT_LOCALES) {
      for (const { dataset, slug, source } of datasets(locale)) {
        const where = `${locale}/${slug}`;
        const address = `https://customermates.com/${locale}/blog/${slug}#${dataset.anchor}`;

        expect(existsSync(join(REPO_ROOT, "public", dataset.file)), where).toBe(true);
        expect(source, where).toContain(`](${dataset.file})`);
        expect(source, where).toMatch(new RegExp(`^## .+ \\[#${dataset.anchor}\\]$`, "mu"));
        expect(source, where).toMatch(/^### .+ \[#cite\]$/mu);
        expect(
          source.split("\n").find((line) => line.startsWith("> Customermates, ")),
          where,
        ).toSatisfy((line: string) => line.includes(`"${dataset.name}"`) && line.endsWith(address));
      }
    }
  });
});
