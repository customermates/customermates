import { describe, expect, it } from "vitest";

import { unlinkedInvalidControls } from "./rules/field-error-association";
import { problemsOf } from "./rules/finding";
import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, repoFiles } from "./walk";

describe("a control that says it is wrong", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("also names the text that says why", () => {
    const files = repoFiles(UI_DIRECTORIES, /\.tsx?$/).filter((file) => !isTestPath(file));
    expect(problemsOf(files.flatMap((file) => unlinkedInvalidControls(file)))).toEqual([]);
  });
});
