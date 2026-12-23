import { existsSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readSourceText, REPO_ROOT } from "./walk";

const HEADER = "| Rule | Copy | Checked by |";

type PatternRow = { copy: string; tests: string[] };

function codeSpans(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/gu)].map(([, name]) => name);
}

function patternRows(page: string): PatternRow[] {
  return page
    .split(HEADER)
    .slice(1)
    .flatMap((table) => table.split("\n\n")[0].trim().split("\n").slice(1))
    .map((line) => {
      const [, copy, checkedBy] = line.slice(2, -2).split(" | ");
      return { copy: codeSpans(copy).join(), tests: codeSpans(checkedBy) };
    });
}

function missingFiles(rows: PatternRow[]): string[] {
  return rows
    .flatMap(({ copy, tests }) => [copy, ...tests.map((name) => `tests/conventions/${name}.test.ts`)])
    .filter((path) => !path || !existsSync(`${REPO_ROOT}/${path}`));
}

describe("docs/engineering/patterns.md", () => {
  const rows = patternRows(readSourceText(`${REPO_ROOT}/docs/engineering/patterns.md`));

  it("names a file to copy and tests that exist in every row", () => {
    expect(rows.length).toBeGreaterThan(50);
    expect(missingFiles(rows)).toEqual([]);
  });

  it("notices a file that was moved and a row without one", () => {
    const page = [HEADER, "| --- | --- | --- |", "| Moved. | `core/gone.ts` | `gone` |", "| None. | none | review |"];

    expect(missingFiles(patternRows(page.join("\n")))).toEqual(["core/gone.ts", "tests/conventions/gone.test.ts", ""]);
  });
});
