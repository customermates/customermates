import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, isTestPath, readSourceText, repoFiles } from "./walk";

const COLOUR_ON_A_GROUND = /\b(?:bg|border|fill|ring|stroke|text)-([a-z][a-z0-9-]*-foreground)\b/gu;

function declaredColours(): Set<string> {
  const sheets = readdirSync(join(REPO_ROOT, "styles")).filter((name) => name.endsWith(".css"));

  return new Set(
    sheets.flatMap((sheet) =>
      [...readSourceText(join("styles", sheet)).matchAll(/--color-([a-z0-9-]+):/gu)].map((match) => match[1]),
    ),
  );
}

describe("colour names in classes", () => {
  it(
    "name a colour that a style sheet declares, because any other name leaves the text in the colour around it",
    () => {
      const declared = declaredColours();
      const sources = repoFiles(UI_DIRECTORIES, /\.tsx?$/u).filter((path) => !isTestPath(path));
      const unknown = sources.flatMap((path) =>
        [...readSourceText(path).matchAll(COLOUR_ON_A_GROUND)]
          .filter((match) => !declared.has(match[1]))
          .map((match) => `${path}: ${match[0]}`),
      );

      expect(declared.has("muted-foreground")).toBe(true);
      expect(sources.length).toBeGreaterThan(500);
      expect(unknown).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
