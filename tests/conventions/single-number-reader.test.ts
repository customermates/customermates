import { describe, expect, it } from "vitest";

import { problemsOf } from "./rules/finding";
import { numberReaders } from "./rules/number-readers";
import { APPLICATION_DIRECTORIES } from "./scan-directories";
import { isTestPath, REPO_SCAN_TIMEOUT_MS, repoFiles } from "./walk";

const READER = "core/utils/localized-number.ts";

describe("typed numbers", () => {
  it(
    "are read by one file, which knows the notations",
    () => {
      const files = repoFiles(APPLICATION_DIRECTORIES, /\.tsx?$/).filter(
        (file) => !isTestPath(file) && file !== READER,
      );
      const own = problemsOf(files.flatMap((file) => numberReaders(file)));

      expect(own, `${own.join("\n")}\nread the number with ${READER}`).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
