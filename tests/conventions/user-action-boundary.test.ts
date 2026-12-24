import { describe, expect, it } from "vitest";

import { droppedPromises } from "./rules/dropped-promises";
import { problemsOf } from "./rules/finding";
import { UI_DIRECTORIES } from "./scan-directories";
import { isTestPath, REPO_SCAN_TIMEOUT_MS, repoFiles } from "./walk";

describe("user action promise boundaries", () => {
  it(
    "uses runUserAction for UI gestures and explicit catches for background work",
    () => {
      const files = repoFiles([...UI_DIRECTORIES, "core"], /\.tsx$/).filter((file) => !isTestPath(file));
      const dropped = problemsOf(files.flatMap((file) => droppedPromises(file)));

      expect(files.length).toBeGreaterThan(500);
      expect(dropped, dropped.join("\n")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
