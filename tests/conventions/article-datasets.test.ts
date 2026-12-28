import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT, walkFiles } from "./walk";

type Dataset = { anchor: string; description: string; file: string; measuredOn: string; name: string };

const FIGURES: Record<string, readonly string[]> = {
  "crm-cost": ["paid_monthly_per_month", "paid_yearly_per_month", "three_people_first_year"],
  "crm-mcp-servers": ["mcp_server", "tools_shown_before_sign_in"],
  "open-source-crm": [
    "version",
    "containers",
    "memory_at_rest_mib",
    "download_compressed_mb",
    "start_to_login_page_seconds",
  ],
};

function datasets(locale: string) {
  return walkFiles(join(REPO_ROOT, "content", "blog-posts", locale), (path) => path.endsWith(".mdx")).flatMap(
    (path) => {
      const source = readFileSync(path, "utf8");
      const { dataset } = parse(/^---\n(.*?)\n---/su.exec(source)?.[1] ?? "") as { dataset?: Dataset };
      return dataset ? [{ dataset, slug: basename(path, ".mdx"), source }] : [];
    },
  );
}

function csvRows(file: string): Record<string, string>[] {
  const [head, ...rows] = readFileSync(join(REPO_ROOT, "public", file), "utf8")
    .trim()
    .split("\n")
    .map((line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/gu)].map((cell) => cell[1] ?? cell[2]));
  return rows.map((row) => Object.fromEntries(head.map((name, index) => [name, row[index]])));
}

function tableRows(source: string, anchor: string): string[] {
  const section = source.split(`[#${anchor}]`)[1].split(/^## /mu)[0];
  return section.split("\n").filter((line) => /^\| (?!---)/u.test(line));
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
          tableRows(source, dataset.anchor).filter((row) => row.includes("[[derived.")),
          `${where}: a measured figure never follows the product`,
        ).toEqual([]);
        expect(dataset.description, where).toContain(dataset.measuredOn.slice(0, 4));
        expect(
          source.split("\n").find((line) => line.startsWith("> Customermates, ")),
          where,
        ).toSatisfy((line: string) => line.includes(`"${dataset.name}"`) && line.endsWith(address));
      }
    }
  });

  it("offers in the file the figures of the table", () => {
    for (const { dataset, slug, source } of datasets("en")) {
      const table = tableRows(source, dataset.anchor);
      const rows = csvRows(dataset.file);

      expect(rows.length, slug).toBe(table.length - 1);
      for (const row of rows) {
        const [system] = Object.values(row);
        const [name] = system.split(" (");
        const line = table.find((entry) =>
          entry
            .replace(/^\| \[?/u, "")
            .split(/\]| \||,/u)[0]
            .startsWith(name),
        );
        // Our own prices stand in the table as facts the product fills in.
        if (line?.includes("[[commercial.price.")) continue;

        for (const column of FIGURES[slug])
          expect(line?.replaceAll(",", ""), `${slug}: ${system}, ${column}`).toContain(
            row[column].replace(/\.00$/u, ""),
          );
      }
    }
  });
});
