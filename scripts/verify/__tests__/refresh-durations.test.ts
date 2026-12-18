import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { e2eSpecFiles } from "../lib/e2e-specs.mjs";
import { downloadReports, e2eSample, meanDurations, mergeDurations, repositoryPath } from "../refresh-durations.mjs";

const root = fileURLToPath(new URL("../../..", import.meta.url));

// Stands in for gh: the run has Vitest shards but no Playwright reports, and shard 1 measured a.test.ts only.
const FAKE_GH = `#!/usr/bin/env node
const { mkdirSync, writeFileSync } = require("node:fs");
const [, , command, action, , , pattern, , directory] = process.argv;
if (command !== "run" || action !== "download") process.exit(2);
if (pattern !== "vitest-shard-*") {
  process.stderr.write("no artifact matches any of the names or patterns provided\\n");
  process.exit(1);
}
mkdirSync(directory + "/vitest-shard-1", { recursive: true });
const name = "/home/runner/work/customermates/customermates/a.test.ts";
const report = { testResults: [{ name, startTime: 0, endTime: 50, assertionResults: [] }] };
writeFileSync(directory + "/vitest-shard-1/shard-1.json", JSON.stringify(report));
`;

describe("refresh durations", () => {
  it("averages each file over the runs that ran it and drops files that no longer exist", () => {
    expect(
      meanDurations(
        [{ "a.spec.ts": 100, "b.spec.ts": 10, "gone.spec.ts": 5 }, { "a.spec.ts": 201 }],
        (file) => file !== "gone.spec.ts",
      ),
    ).toEqual({ "a.spec.ts": 151, "b.spec.ts": 10 });
  });

  it("sums a spec file's tests per target and leaves out a target the run covered only partly", () => {
    const shard = (target: string, files: string[]) => ({
      [target]: files.map((file) => ({ file, duration: 10 })),
    });
    const sample = e2eSample(
      [
        shard("cloud-chromium", ["a.spec.ts", "a.spec.ts", "b.spec.ts"]),
        shard("cloud-chromium", ["c.spec.ts", "d.spec.ts"]),
        shard("cloud-firefox", ["a.spec.ts"]),
      ],
      5,
    );
    expect(sample).toEqual({
      "cloud-chromium": {
        "a.spec.ts": 20,
        "b.spec.ts": 10,
        "c.spec.ts": 10,
        "d.spec.ts": 10,
      },
    });
  });

  it("maps a runner's absolute test path to the repository path", () => {
    const exists = (path: string) => path === "scripts/verify/__tests__/refresh-durations.test.ts";
    expect(
      repositoryPath(
        "/home/runner/work/customermates/customermates/scripts/verify/__tests__/refresh-durations.test.ts",
        exists,
      ),
    ).toBe("scripts/verify/__tests__/refresh-durations.test.ts");
    expect(repositoryPath("/elsewhere/unknown.test.ts", exists)).toBeNull();
  });

  it("keeps the weight of a file a partial report left out and drops files that no longer exist", () => {
    expect(
      mergeDurations(
        { "kept.test.ts": 154_000, "measured.test.ts": 10, "gone.test.ts": 5 },
        { "measured.test.ts": 20, "new.test.ts": 30 },
        (file) => file !== "gone.test.ts",
      ),
    ).toEqual({ "kept.test.ts": 154_000, "measured.test.ts": 20, "new.test.ts": 30 });
  });

  it("accepts a run without one kind of report but stops on any other failed download", () => {
    const missing = Object.assign(new Error("exit 1"), {
      stderr: "no artifact matches any of the names or patterns provided\n",
    });
    const calls: string[][] = [];
    downloadReports("42", "/scratch/42", (args) => {
      calls.push(args);
      if (args.includes("e2e-*")) throw missing;
    });
    expect(calls.map((args) => args[4])).toEqual(["e2e-*", "vitest-shard-*"]);

    const interrupted = Object.assign(new Error("exit 1"), { stderr: "HTTP 502: Bad Gateway\n" });
    expect(() =>
      downloadReports("42", "/scratch/42", (args) => {
        if (args.includes("vitest-shard-*")) throw interrupted;
      }),
    ).toThrow(/vitest-shard-\* failed: HTTP 502/);
  });

  it("refreshes a checkout whose path contains spaces", () => {
    const sandbox = mkdtempSync(join(tmpdir(), "refresh durations "));
    try {
      const checkout = join(sandbox, "customer mates");
      const write = (file: string, text: string) => {
        mkdirSync(dirname(join(checkout, file)), { recursive: true });
        writeFileSync(join(checkout, file), text);
      };
      for (const file of ["refresh-durations.mjs", "lib/e2e-specs.mjs", "lib/process.mjs", "lib/vitest-results.mjs"]) {
        write(`scripts/verify/${file}`, "");
        copyFileSync(join(root, "scripts/verify", file), join(checkout, "scripts/verify", file));
      }
      const e2e = JSON.stringify({ description: "e2e", targets: { "cloud-chromium": { "a.spec.ts": 7 } } });
      write("tests/e2e/a.spec.ts", "");
      write("tests/e2e/durations.json", e2e);
      write("a.test.ts", "");
      write("b.test.ts", "");
      write(
        "tests/vitest-durations.json",
        JSON.stringify({ description: "vitest", files: { "a.test.ts": 10, "b.test.ts": 20, "gone.test.ts": 30 } }),
      );
      write("bin/gh", FAKE_GH);
      chmodSync(join(checkout, "bin/gh"), 0o755);

      execFileSync(process.execPath, [join(checkout, "scripts/verify/refresh-durations.mjs"), "42"], {
        env: { ...process.env, PATH: `${join(checkout, "bin")}:${process.env.PATH}` },
        stdio: "pipe",
      });

      expect(JSON.parse(readFileSync(join(checkout, "tests/vitest-durations.json"), "utf8"))).toEqual({
        description: "vitest",
        files: { "a.test.ts": 50, "b.test.ts": 20 },
      });
      expect(readFileSync(join(checkout, "tests/e2e/durations.json"), "utf8")).toBe(e2e);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it("keeps the checked-in timings covering the current test files, so shards stay balanced", () => {
    const e2e = JSON.parse(readFileSync(join(root, "tests/e2e/durations.json"), "utf8")) as {
      targets: Record<string, Record<string, number>>;
    };
    const specs = e2eSpecFiles();
    for (const target of ["cloud-chromium", "self-hosted-chromium"]) {
      const missing = specs.filter((file) => !(file in e2e.targets[target]));
      // A few new files fall back to the median; once many are missing, run node scripts/verify/refresh-durations.mjs.
      expect(missing.length, `${target} lacks ${missing.join(", ")}`).toBeLessThanOrEqual(
        Math.ceil(specs.length * 0.1),
      );
    }
  });
});
