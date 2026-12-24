import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

import { domTestFiles, nodeTestInclude } from "@/vitest.config";

const TEST_FILE = /\.test\.(?:[cm]?[jt]s|[jt]sx)$/;

// The vitest include lists use only ** and *; other characters, such as the brackets in [locale], are literal there.
function globPattern(pattern: string) {
  const source = pattern
    .split(/(\*\*\/|\*)/)
    .map((part) => (part === "**/" ? "(?:.*/)?" : part === "*" ? "[^/]*" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${source}$`);
}

const matchesPattern = (file: string, pattern: string) => globPattern(pattern).test(file);

function packageScripts(): string[] {
  const manifest = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };
  return Object.values(manifest.scripts);
}

function testFiles(): string[] {
  return walkFiles(REPO_ROOT, (path) => TEST_FILE.test(path)).map((path) =>
    relative(REPO_ROOT, path).split(sep).join("/"),
  );
}

describe("test runner coverage", () => {
  it(
    "collects every *.test file in a vitest project or a package script",
    () => {
      const scripts = packageScripts();
      const uncovered = testFiles().filter((file) => {
        const dom = domTestFiles.some((pattern) => matchesPattern(file, pattern));
        const node = nodeTestInclude.some((pattern) => matchesPattern(file, pattern));
        return !dom && !node && !scripts.some((script) => script.includes(file));
      });

      expect(uncovered).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "finds a test for every pattern of the browser project",
    () => {
      const files = testFiles();
      const unused = domTestFiles.filter((pattern) => !files.some((file) => matchesPattern(file, pattern)));

      expect(unused).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
