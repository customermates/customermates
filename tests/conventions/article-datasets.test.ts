import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { resolveCommercialTokens } from "@/core/commercial/commercial-tokens";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT, walkFiles } from "./walk";

type Dataset = { anchor: string; description: string; file: string; measuredOn: string; name: string };

// The columns of the file and the column of the table that shows each.
const FIGURES: Record<string, Record<string, number>> = {
  "crm-cost": { paid_monthly_per_month: 2, paid_yearly_per_month: 3, three_people_first_year: 5 },
  "crm-mcp-servers": { mcp_server: 1, tools_shown_before_sign_in: 2 },
  "open-source-crm": {
    version: 0,
    containers: 1,
    memory_at_rest_mib: 2,
    download_compressed_mb: 3,
    start_to_login_page_seconds: 4,
  },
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

function tableRows(source: string, anchor: string): string[][] {
  const section = source.split(`[#${anchor}]`)[1].split(/^## /mu)[0];
  return section
    .split("\n")
    .filter((line) => /^\| (?!---)/u.test(line))
    .map((line) => line.slice(2, -2).split(" | "));
}

// 1,411.20, 1.411,20 and 1 411,20 are one figure; a round amount stands without its cents.
function figure(value: string): string {
  return value.startsWith("http") ? value : value.replace(/\.00$/u, "").replace(/\D/gu, "");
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
          tableRows(source, dataset.anchor).filter((row) => row.join().includes("[[derived.")),
          `${where}: a measured figure never follows the product`,
        ).toEqual([]);
        expect(dataset.description.replaceAll("\u00a0", " "), where).toContain(
          new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { dateStyle: "long", timeZone: "UTC" }).format(
            new Date(dataset.measuredOn),
          ),
        );
        expect(
          source.split("\n").find((line) => line.startsWith("> Customermates, ")),
          where,
        ).toSatisfy((line: string) => line.includes(`"${dataset.name}"`) && line.endsWith(address));
      }
    }
  });

  it("offers in the file the figures each language shows, and no figure where the table has none", () => {
    for (const locale of CONTENT_LOCALES) {
      for (const { dataset, slug, source } of datasets(locale)) {
        const [, ...table] = tableRows(source, dataset.anchor);
        const rows = csvRows(dataset.file);

        expect(rows.length, `${locale}/${slug}`).toBe(table.length);
        for (const row of rows) {
          const [system] = Object.values(row)[0].split(" (");
          const cells = table.find(([name]) => name.replace(/^\[/u, "").startsWith(system)) ?? [];

          for (const [column, index] of Object.entries(FIGURES[slug])) {
            const shown = resolveCommercialTokens(cells[index] ?? "missing", locale).replaceAll("`", "");
            expect(figure(shown.replaceAll("&nbsp;", "")), `${locale}/${slug}: ${system}, ${column}`).toBe(
              figure(row[column]),
            );
          }
        }
      }
    }
  });
});
