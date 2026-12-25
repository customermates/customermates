import { describe, expect, it } from "vitest";

import { REPO_SCAN_TIMEOUT_MS, repoFiles } from "./walk";

const TEST_FILE = /\.test\.tsx?$/;
const OF_NO_SINGLE_AREA = /^tests\/(?:conventions|e2e|helpers)\//;

const testsOfOneArea = (files: readonly string[]) => files.filter((file) => !OF_NO_SINGLE_AREA.test(file));

describe("tests beside the code", () => {
  it("notices a unit test of one area below tests/", () => {
    expect(
      testsOfOneArea([
        "tests/conventions/walk.test.ts",
        "tests/helpers/__tests__/database-test.test.ts",
        "tests/modal/__tests__/app-modal.dom.test.ts",
      ]),
    ).toEqual(["tests/modal/__tests__/app-modal.dom.test.ts"]);
  });

  it(
    "keeps below tests/ only conventions, browser tests and helpers",
    () => {
      const files = repoFiles(["tests"], TEST_FILE);

      expect(testsOfOneArea(files), "a unit test lies in the folder __tests__ beside the code it tests").toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
