import { describe, expect, it } from "vitest";

import { relative } from "node:path";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, readSourceText, walkFiles } from "./walk";

const TEST_FILE = /\.test\.tsx?$/;
const DATABASE_TEST_FILE = /\.database\.test\.tsx?$/;
const DATABASE_GATE = /from "[^"]*tests\/helpers\/database-test"/;

const NOT_DATABASE_SUITES = new Set(["tests/helpers/__tests__/database-test.test.ts"]);

describe("database test suffix", () => {
  it(
    "a test file reads the local test database if and only if its name ends in .database.test.ts",
    () => {
      const files = walkFiles(REPO_ROOT, (path) => TEST_FILE.test(path))
        .map((path) => relative(REPO_ROOT, path).split("\\").join("/"))
        .filter((path) => !path.startsWith("tests/e2e/live/") && !NOT_DATABASE_SUITES.has(path));

      const gated = new Set(files.filter((path) => DATABASE_GATE.test(readSourceText(`${REPO_ROOT}/${path}`))));
      const named = new Set(files.filter((path) => DATABASE_TEST_FILE.test(path)));

      expect(
        [...gated].filter((path) => !named.has(path)),
        "gated on the test database but not named .database.test.ts",
      ).toEqual([]);
      expect(
        [...named].filter((path) => !gated.has(path)),
        "named .database.test.ts but not gated on the test database",
      ).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
