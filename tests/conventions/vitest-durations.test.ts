import { describe, expect, it } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { REPO_ROOT } from "./walk";

describe("vitest durations", () => {
  it("weights only test files that exist, so a moved file does not lose its weight to a stale path", () => {
    const { files } = JSON.parse(readFileSync(join(REPO_ROOT, "tests", "vitest-durations.json"), "utf8")) as {
      files: Record<string, number>;
    };

    expect(Object.keys(files).length).toBeGreaterThan(0);
    // After moving or renaming test files, run node scripts/verify/refresh-durations.mjs with a CI run of the change.
    expect(Object.keys(files).filter((file) => !existsSync(join(REPO_ROOT, file)))).toEqual([]);
    expect(Object.entries(files).filter(([, weight]) => !Number.isInteger(weight) || weight < 1)).toEqual([]);
  });
});
