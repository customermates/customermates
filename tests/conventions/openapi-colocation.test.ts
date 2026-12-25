import { describe, expect, it } from "vitest";

import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { readSourceText, REPO_ROOT, repoFiles, walkFiles } from "./walk";

const LONG_DESCRIPTION_LINES = 500;

function namedAfterOneUseCase(files: readonly string[]): string[] {
  const interactors = new Set(files.filter((file) => file.endsWith(".interactor.ts")));
  return files.filter(
    (file) => file.endsWith(".openapi.ts") && interactors.has(file.replace(/\.openapi\.ts$/, ".interactor.ts")),
  );
}

function splitWithoutNeed(linesOf: Readonly<Record<string, number>>): string[] {
  const folders = Map.groupBy(Object.keys(linesOf), (file) => dirname(file));
  return [...folders]
    .filter(([, files]) => files.length > 1 && files.every((file) => linesOf[file] <= LONG_DESCRIPTION_LINES))
    .map(([folder]) => folder);
}

describe("openapi colocation", () => {
  it("keeps every openapi file in a directory with interactors", () => {
    const violations: string[] = [];
    for (const root of ["features", "ee"]) {
      for (const file of walkFiles(join(REPO_ROOT, root), (path) => path.endsWith(".openapi.ts"))) {
        const siblings = readdirSync(dirname(file));
        if (!siblings.some((name) => name.endsWith(".interactor.ts"))) {
          violations.push(`${file.slice(REPO_ROOT.length + 1)} has no interactor in its directory`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("describes a feature in one openapi file, not every use case in its own", () => {
    const example = ["features/a/get-a.interactor.ts", "features/a/get-a.openapi.ts", "features/a/a.openapi.ts"];
    expect(namedAfterOneUseCase(example)).toEqual(["features/a/get-a.openapi.ts"]);

    const files = repoFiles(["features", "ee"], /\.(interactor|openapi)\.ts$/);
    expect(namedAfterOneUseCase(files), "describe the operation in the <feature>.openapi.ts beside it").toEqual([]);
  });

  it("splits the description of a feature only when it is long", () => {
    const example = { "features/a/a.openapi.ts": 500, "features/a/b.openapi.ts": 40, "features/c/c.openapi.ts": 40 };
    expect(splitWithoutNeed(example)).toEqual(["features/a"]);
    expect(splitWithoutNeed({ ...example, "features/a/a.openapi.ts": 501 })).toEqual([]);

    const files = repoFiles(["features", "ee"], /\.openapi\.ts$/);
    const linesOf = Object.fromEntries(files.map((file) => [file, readSourceText(file).trimEnd().split("\n").length]));
    expect(splitWithoutNeed(linesOf), "one <feature>.openapi.ts is enough up to 500 lines").toEqual([]);
  });
});
