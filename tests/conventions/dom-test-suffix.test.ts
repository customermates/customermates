import { describe, expect, it } from "vitest";

import { relative } from "node:path";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, readSourceText, walkFiles } from "./walk";

import { domTestFiles } from "@/vitest.config";

const TEST_FILE = /\.test\.tsx?$/;
const ANY_FILE_WITH_THE_SUFFIX = /\/\*\.dom\.test\.tsx?$/;
// Vitest reads this line wherever it stands in a test file, so the example below keeps its two words apart.
const OWN_ENVIRONMENT = /@(?:vitest|jest)-environment\s+[\w-]+/;

const namesFiles = (pattern: string) => !ANY_FILE_WITH_THE_SUFFIX.test(pattern);
const namesItsEnvironment = (source: string) => OWN_ENVIRONMENT.test(source);

describe("dom test suffix", () => {
  it("notices a file on the list and a test that names its environment", () => {
    const listed = "components/ui/__tests__/popover.dom.test.tsx";
    expect(["**/__tests__/**/*.dom.test.tsx", "app/**/*.test.tsx", listed].filter(namesFiles)).toEqual([
      "app/**/*.test.tsx",
      listed,
    ]);
    expect(namesItsEnvironment(["// @vitest-environment", "jsdom"].join(" "))).toBe(true);
    expect(namesItsEnvironment("// the environment of the project")).toBe(false);
  });

  it(
    "gives a browser document to every test that ends in .dom.test.ts(x) and to no other",
    () => {
      const own = walkFiles(REPO_ROOT, (path) => TEST_FILE.test(path))
        .map((path) => relative(REPO_ROOT, path).split("\\").join("/"))
        .filter((file) => namesItsEnvironment(readSourceText(file)));

      expect(domTestFiles.filter(namesFiles), "vitest.config.ts names endings, not files").toEqual([]);
      expect(own, "end the name of the test in .dom.test.ts instead").toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
