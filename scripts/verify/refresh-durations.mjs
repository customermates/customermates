#!/usr/bin/env node
/**
 * Rewrites tests/e2e/durations.json and tests/vitest-durations.json from the reports of finished CI runs, so the
 * Playwright and Vitest shards stay balanced as test files are added. Each file's duration is its mean over the given
 * runs; a browser target counts only where a run covered most spec files (not the Firefox smoke subset). A file the
 * runs did not report keeps its checked-in duration, files that no longer exist are dropped, and a failed download
 * stops the refresh before anything is written. Without run IDs it reads the last three finished Tests runs of main
 * (all browser targets and Vitest) and the latest nightly E2E run (all five browser targets). Needs gh signed in.
 *
 *   node scripts/verify/refresh-durations.mjs [RUN_ID ...]
 */

import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { e2eSpecFiles } from "./lib/e2e-specs.mjs";
import { gh as runGh } from "./lib/github.mjs";
import { REPO_ROOT } from "./lib/process.mjs";
import { summarizeVitest } from "./lib/vitest-results.mjs";

const E2E_FILE = "tests/e2e/durations.json";
const VITEST_FILE = "tests/vitest-durations.json";

/**
 * A measured file path as the duration tables key it: relative to the repository root with forward slashes. Node's
 * path functions give backslashes on Windows, which would otherwise add a second key for the same file.
 * @param {string} path
 */
export function durationKey(path) {
  return path.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
}

/**
 * Mean of each file over the samples that contain it, keyed by durationKey, rounded to whole milliseconds and sorted.
 * @param {Array<Record<string, number>>} samples
 * @param {(key: string) => boolean} [keep]
 */
export function meanDurations(samples, keep = () => true) {
  const totals = {};
  for (const sample of samples)
    for (const [path, value] of Object.entries(sample)) {
      const key = durationKey(path);
      if (!keep(key) || typeof value !== "number") continue;
      totals[key] ??= { sum: 0, count: 0 };
      totals[key].sum += value;
      totals[key].count += 1;
    }
  return Object.fromEntries(
    Object.keys(totals)
      .sort()
      .map((key) => [key, Math.max(1, Math.round(totals[key].sum / totals[key].count))]),
  );
}

/**
 * The checked-in durations of files that still exist, updated with the measured ones, sorted by key. A file a partial
 * report left out keeps its weight instead of falling back to the median.
 * @param {Record<string, number>} current
 * @param {Record<string, number>} measured
 * @param {(key: string) => boolean} exists
 */
export function mergeDurations(current, measured, exists) {
  const merged = { ...current, ...measured };
  return Object.fromEntries(
    Object.keys(merged)
      .filter((key) => exists(key) && typeof merged[key] === "number")
      .sort()
      .map((key) => [key, merged[key]]),
  );
}

// What gh says when a run has no artifact of that name, for example the Vitest shards of a nightly E2E run.
const NO_ARTIFACT = /no artifact matches any of the names or patterns provided|no valid artifacts found to download/i;

/**
 * Downloads a run's Playwright and Vitest reports. A run without one of the two kinds is fine; any other failure
 * throws, so an interrupted download never passes for a run that measured fewer files.
 * @param {string} run
 * @param {string} directory
 * @param {(args: string[]) => unknown} [gh]
 */
export function downloadReports(run, directory, gh = runGh) {
  for (const pattern of ["e2e-*", "vitest-shard-*"])
    try {
      gh(["run", "download", run, "--pattern", pattern, "--dir", directory]);
    } catch (error) {
      const message = String(error?.stderr || error?.message || error).trim();
      if (!NO_ARTIFACT.test(message)) throw new Error(`gh run download ${run} --pattern ${pattern} failed: ${message}`);
    }
}

/**
 * Per-target spec-file durations of one run, from the outcomes.json of each shard; partial targets are left out.
 * @param {Array<Record<string, Array<{ file: string, duration: number }>>>} outcomeFiles
 * @param {number} specCount
 */
export function e2eSample(outcomeFiles, specCount) {
  const perTarget = {};
  for (const outcomes of outcomeFiles)
    for (const [target, results] of Object.entries(outcomes))
      for (const { file, duration } of results) {
        perTarget[target] ??= {};
        perTarget[target][file] = (perTarget[target][file] ?? 0) + duration;
      }
  return Object.fromEntries(
    Object.entries(perTarget).filter(([, files]) => Object.keys(files).length >= specCount * 0.8),
  );
}

/**
 * The repository-relative path of a file a CI runner reported by its absolute path.
 * @param {string} absolute
 * @param {(path: string) => boolean} exists
 */
export function repositoryPath(absolute, exists) {
  const parts = absolute.split(/[\\/]/);
  for (let index = 1; index < parts.length; index++) {
    const candidate = parts.slice(index).join("/");
    if (exists(candidate)) return candidate;
  }
  return null;
}

function latestRuns(workflow, limit, extra) {
  const output = runGh([
    "run",
    "list",
    "--workflow",
    workflow,
    "--status",
    "completed",
    "--limit",
    String(limit),
    "--json",
    "databaseId",
    "-q",
    ".[].databaseId",
    ...extra,
  ]).trim();
  if (!output) throw new Error(`No finished ${workflow} run found`);
  return output.split("\n");
}

function main(runIds) {
  // A merge that only changed docs or content leaves no browser or Vitest reports, so several main runs are read.
  const runs = runIds.length
    ? runIds
    : [
        ...latestRuns("test.yml", 3, ["--branch", "main", "--event", "push"]),
        ...latestRuns("e2e.yml", 1, ["--event", "schedule"]),
      ];
  const specs = e2eSpecFiles();
  const exists = (path) => existsSync(join(REPO_ROOT, path));
  const e2eSamples = {};
  const vitestSamples = [];
  const scratch = mkdtempSync(join(tmpdir(), "customermates-durations-"));
  try {
    for (const run of runs) {
      const directory = join(scratch, run);
      downloadReports(run, directory);
      const outcomes = globSync("*/**/outcomes.json", { cwd: directory }).map((file) =>
        JSON.parse(readFileSync(join(directory, file), "utf8")),
      );
      for (const [target, files] of Object.entries(e2eSample(outcomes, specs.length)))
        (e2eSamples[target] ??= []).push(files);
      const vitest = {};
      for (const file of globSync("vitest-shard-*/shard-*.json", {
        cwd: directory,
      }).filter((file) => !file.endsWith(".flaky.json"))) {
        const report = JSON.parse(readFileSync(join(directory, file), "utf8"));
        for (const result of report.testResults ?? []) result.name = repositoryPath(result.name, exists) ?? result.name;
        Object.assign(vitest, summarizeVitest(report, ".").fileDurations);
      }
      if (Object.keys(vitest).length) vitestSamples.push(vitest);
      console.log(
        `run ${run}: browser targets ${Object.keys(e2eSample(outcomes, specs.length)).join(", ") || "none"}; ${Object.keys(vitest).length} Vitest files`,
      );
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  const specExists = (file) => specs.includes(file);
  if (Object.keys(e2eSamples).length) {
    const current = JSON.parse(readFileSync(join(REPO_ROOT, E2E_FILE), "utf8"));
    const targets = { ...current.targets };
    for (const [target, samples] of Object.entries(e2eSamples))
      targets[target] = mergeDurations(targets[target] ?? {}, meanDurations(samples, specExists), specExists);
    writeFileSync(
      join(REPO_ROOT, E2E_FILE),
      `${JSON.stringify({ description: current.description, targets }, null, 2)}\n`,
    );
    console.log(
      `${E2E_FILE}: ${Object.entries(e2eSamples)
        .map(([target, samples]) => `${target} from ${samples.length} run(s)`)
        .join(", ")}`,
    );
  }
  if (vitestSamples.length) {
    const current = JSON.parse(readFileSync(join(REPO_ROOT, VITEST_FILE), "utf8"));
    const files = mergeDurations(current.files ?? {}, meanDurations(vitestSamples, exists), exists);
    writeFileSync(
      join(REPO_ROOT, VITEST_FILE),
      `${JSON.stringify({ description: current.description, files }, null, 2)}\n`,
    );
    console.log(`${VITEST_FILE}: ${Object.keys(files).length} files from ${vitestSamples.length} run(s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
