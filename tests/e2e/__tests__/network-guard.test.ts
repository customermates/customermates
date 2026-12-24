import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const FOLDER = join(__dirname, "..");
const SUITES = readdirSync(FOLDER).filter((name) => /^network-guard.*\.test\.mjs$/.test(name));

describe("the network guard of the browser tests", () => {
  it("has a suite for the part that every project shares", () => {
    expect(SUITES).toContain("network-guard-core.test.mjs");
  });

  // The guard replaces fetch, http, https and net for the whole process, so each suite runs in a process of its own.
  it.each(SUITES)("passes %s in a process of its own", (suite) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ["--test", "--test-reporter=tap", join(FOLDER, suite)],
      { encoding: "utf8", timeout: 60_000 },
    );

    expect(status, `${stdout}\n${stderr}`).toBe(0);
    expect(stdout).toMatch(/# pass [1-9]/);
    expect(stdout).toContain("# fail 0");
  });
});
