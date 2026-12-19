import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { e2eSpecFiles } from "../lib/e2e-specs.mjs";
import {
  downloadReports,
  durationKey,
  e2eSample,
  meanDurations,
  mergeDurations,
  repositoryPath,
} from "../refresh-durations.mjs";

const root = fileURLToPath(new URL("../../..", import.meta.url));

// Stands in for lib/github.mjs, so the copied script never reaches gh, PATH or an executable file: the run has Vitest
// shards but no Playwright reports, and shard 1 measured a.test.ts only.
const FAKE_GITHUB = `import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function gh([command, action, , , pattern, , directory]) {
  if (command !== "run" || action !== "download") throw new Error("unexpected gh " + command + " " + action);
  if (pattern !== "vitest-shard-*")
    throw Object.assign(new Error("exit 1"), { stderr: "no artifact matches any of the names or patterns provided\\n" });
  mkdirSync(join(directory, "vitest-shard-1"), { recursive: true });
  const name = "/home/runner/work/customermates/customermates/a.test.ts";
  const report = { testResults: [{ name, startTime: 0, endTime: 50, assertionResults: [] }] };
  writeFileSync(join(directory, "vitest-shard-1", "shard-1.json"), JSON.stringify(report));
  return "";
}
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

  it("keys a file measured with Windows separators like the checked-in table, so it keeps one weight", () => {
    // Like existsSync on Windows, which finds a file by either separator.
    const exists = (file: string) =>
      ["tests/seed/converge.test.ts", "tests/e2e/a.spec.ts"].includes(file.replaceAll("\\", "/"));
    const measured = meanDurations(
      [
        { "tests\\seed\\converge.test.ts": 205_341, ".\\tests\\e2e\\a.spec.ts": 30 },
        { "tests/seed/converge.test.ts": 205_000 },
      ],
      exists,
    );
    expect(measured).toEqual({ "tests/e2e/a.spec.ts": 30, "tests/seed/converge.test.ts": 205_171 });
    expect(mergeDurations({ "tests/seed/converge.test.ts": 154_273 }, measured, exists)).toEqual({
      "tests/e2e/a.spec.ts": 30,
      "tests/seed/converge.test.ts": 205_171,
    });
    expect(durationKey("tests\\e2e\\nested\\b.spec.ts")).toBe("tests/e2e/nested/b.spec.ts");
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
      write("scripts/verify/lib/github.mjs", FAKE_GITHUB);

      execFileSync(process.execPath, [join(checkout, "scripts/verify/refresh-durations.mjs"), "42"], { stdio: "pipe" });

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
