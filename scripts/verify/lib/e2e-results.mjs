/**
 * Playwright JSON reports reduced to one outcome per test, compared against the checked-in list of tests that are
 * known to fail on main (tests/e2e/known-failures.json). Test identities leave out line numbers, so editing a spec
 * file above a known failure does not turn it into a "new" failure.
 */

import { dirname, join } from "node:path";

export const TARGETS = ["cloud-chromium", "cloud-firefox", "cloud-webkit", "cloud-mobile", "self-hosted-chromium"];

export function parseTarget(target) {
  const match = /^(cloud|self-hosted)-(chromium|firefox|webkit|mobile)$/.exec(target);
  if (!match) throw new Error(`Unknown E2E target ${target}; expected one of ${TARGETS.join(", ")}.`);
  return { mode: match[1], project: match[2] };
}

function firstLine(text) {
  return String(text ?? "")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean)
    ?.slice(0, 240);
}

/** Flattens a Playwright JSON report into { id, file, line, status, error, duration } per test. */
export function testOutcomes(report) {
  const outcomes = [];
  const visit = (suite, titles) => {
    const ownTitles = suite.file && suite.title === suite.file ? titles : [...titles, suite.title].filter(Boolean);
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const results = test.results ?? [];
        const last = results.at(-1);
        const failed = results.find((result) => result.status !== "passed" && result.status !== "skipped");
        outcomes.push({
          id: [spec.file, ...ownTitles, spec.title].join(" › "),
          file: spec.file,
          line: spec.line,
          project: test.projectName,
          status: test.status === "expected" ? "passed" : test.status === "unexpected" ? "failed" : test.status,
          attempts: results.length,
          duration: results.reduce((total, result) => total + (result.duration ?? 0), 0),
          error: failed ? firstLine(failed.error?.message ?? failed.errors?.[0]?.message) : undefined,
          interrupted: last?.status === "interrupted",
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child, ownTitles);
  };
  for (const suite of report.suites ?? []) visit(suite, []);
  return outcomes;
}

function reportTests(report) {
  const tests = [];
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) tests.push(...(spec.tests ?? []));
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites ?? []) visit(suite);
  return tests;
}

/**
 * Why one shard's Playwright run does not stand for its tests, empty when it does. Playwright exits 0, or 1 when a
 * test failed; any other exit, a global error, an interrupted test or a test that never started (the run was stopped
 * or its server or worker died) means part of the shard did not run, even when every test in the report passed.
 * A shard picked with --shard-index (`selected`) must report at least one test, run or skipped on purpose: a filter
 * that leaves it empty would otherwise pass without testing anything. A null `code` (a report read without its run)
 * checks the report alone.
 */
export function shardProblems({ code, report, selected = false }) {
  if (!report) return [`no report (exit ${code})`];
  const problems = code == null || code === 0 || code === 1 ? [] : [`exit ${code}`];
  const errors = report.errors ?? [];
  if (errors.length > 0) problems.push(`${errors.length} global error(s): ${firstLine(errors[0].message ?? errors[0].value)}`);
  const tests = reportTests(report);
  if (selected && tests.length === 0) problems.push("no test in the selected shard");
  // As Playwright's own summary counts them: a skipped test without a result or not skipped on purpose did not run.
  const interrupted = tests.filter((test) => (test.results ?? []).some((result) => result.status === "interrupted"));
  const notStarted = tests.filter(
    (test) => test.status === "skipped" && !interrupted.includes(test) && (!test.results?.length || test.expectedStatus !== "skipped"),
  );
  if (interrupted.length > 0) problems.push(`${interrupted.length} interrupted test(s)`);
  if (notStarted.length > 0) problems.push(`${notStarted.length} test(s) never started`);
  if (code === 1 && problems.length === 0 && !tests.some((test) => test.status === "unexpected")) problems.push("exit 1 without a failed test");
  return problems;
}

/** The shards --shard-index names, "3" or a list such as "2,4" (a resumed run); empty when it is not given. */
export function shardIndices(shardIndex) {
  return shardIndex ? String(shardIndex).split(",").map((value) => Number(value.trim())) : [];
}

/** Every shard a run must report: each shard of each target, or only those --shard-index names when it is given. */
export function expectedShards({ targets, shards, shardIndex }) {
  const picked = shardIndices(shardIndex);
  return targets.flatMap((target) =>
    Array.from({ length: shards }, (_, index) => ({ target, shard: index + 1 })).filter(({ shard }) => !picked.length || picked.includes(shard)),
  );
}

/**
 * Why a run's results do not cover what it was asked to run, as { target, problem } (no target for the run as a
 * whole); empty when every expected shard of every expected target reported exactly once, complete, for this run,
 * and each target reported at least one test (one shard of a filtered run may be empty, not all of them).
 * `entries` are e2e.mjs's per-target results (as in its summary.json), each listing its shards as `shardResults`.
 */
export function runProblems({ runId, expectedRunId = runId, expected, entries }) {
  /** @type {{ target?: string, problem: string }[]} */ const problems = [];
  if (runId !== expectedRunId) {
    problems.push({ problem: `the results are of run ${runId}, not of this run ${expectedRunId}` });
    return problems;
  }
  const targets = [...new Set(expected.map(({ target }) => target))];
  for (const entry of entries) if (!targets.includes(entry.target)) problems.push({ target: entry.target, problem: "not asked for" });
  for (const target of targets) {
    const reported = entries.filter((entry) => entry.target === target);
    if (reported.length !== 1) {
      problems.push({ target, problem: reported.length === 0 ? "no result" : `reported ${reported.length} times` });
      continue;
    }
    const [entry] = reported;
    const before = problems.length;
    if (entry.error) problems.push({ target, problem: entry.error });
    const shards = entry.shardResults ?? [];
    if (entry.error && shards.length === 0) continue;
    const planned = expected.filter((shard) => shard.target === target).map(({ shard }) => shard);
    for (const shard of planned) {
      const count = shards.filter((result) => result.shard === shard).length;
      if (count !== 1) problems.push({ target, problem: count === 0 ? `shard ${shard} missing` : `shard ${shard} reported ${count} times` });
    }
    for (const result of shards) {
      if (!planned.includes(result.shard)) problems.push({ target, problem: `shard ${result.shard} was not planned` });
      for (const problem of result.problems ?? []) problems.push({ target, problem: `shard ${result.shard}: ${problem}` });
    }
    if (problems.length === before && (entry.outcomes ?? []).length === 0) problems.push({ target, problem: "no test reported" });
  }
  return problems;
}

/** Several shard reports of one target merged; a test seen twice keeps its worst outcome. */
export function mergeOutcomes(lists) {
  const rank = { failed: 3, flaky: 2, passed: 1, skipped: 0 };
  const byId = new Map();
  for (const outcome of lists.flat()) {
    const known = byId.get(outcome.id);
    if (!known || (rank[outcome.status] ?? 0) > (rank[known.status] ?? 0)) byId.set(outcome.id, outcome);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Why shard results do not cover their targets, empty when they do: each target (each of `targets`, when given, and
 * no other) has every shard 1..N of a single shard count N exactly once. `shards` lists one { target, shard, of, file }
 * per shard result, so a duplicated shard report that stands in for a missing one is caught although the file count
 * is right.
 */
function coverageProblems({ shards, targets = [] }) {
  const problems = [];
  for (const target of [...new Set([...targets, ...shards.map((entry) => entry.target)])]) {
    const own = shards.filter((entry) => entry.target === target);
    if (targets.length > 0 && !targets.includes(target)) problems.push(`${target}: not asked for`);
    if (own.length === 0) {
      problems.push(`${target}: no result`);
      continue;
    }
    const counts = [...new Set(own.map((entry) => entry.of))];
    if (counts.length !== 1 || !Number.isInteger(counts[0]) || counts[0] < 1) {
      problems.push(`${target}: shards of different or unknown shard counts (${counts.join(", ")})`);
      continue;
    }
    const [of] = counts;
    for (let shard = 1; shard <= of; shard++) {
      const seen = own.filter((entry) => entry.shard === shard);
      if (seen.length === 0) problems.push(`${target}: shard ${shard} of ${of} missing`);
      if (seen.length > 1) problems.push(`${target}: shard ${shard} of ${of} reported ${seen.length} times (${seen.map((entry) => entry.file).join(", ")})`);
    }
    for (const entry of own)
      if (!Number.isInteger(entry.shard) || entry.shard < 1 || entry.shard > of) problems.push(`${target}: shard ${entry.shard} of ${of} in ${entry.file} is not a shard of the run`);
  }
  return problems;
}

/**
 * What baselineInput gathers: its problems, the shard each file stands for and the outcome lists per target.
 * @typedef {object} BaselineInput
 * @property {string[]} problems
 * @property {{ target: string, shard: number, of: number, file: string }[]} shards
 * @property {Record<string, any[][]>} lists
 */

/** A raw Playwright JSON report of `target`: complete, of that target's browser project, and its --shard. */
function addPlaywrightReport(input, target, file, report) {
  for (const problem of shardProblems({ code: null, report })) input.problems.push(`${file}: ${problem}`);
  const { project } = parseTarget(target);
  const stranger = reportTests(report).find((test) => test.projectName !== project);
  if (stranger) input.problems.push(`${file}: holds ${stranger.projectName} tests, not ${target}'s ${project} project`);
  const shard = report.config?.shard;
  input.shards.push({ target, shard: shard?.current ?? 1, of: shard?.total ?? 1, file });
  (input.lists[target] ??= []).push(testOutcomes(report));
}

/** An e2e.mjs outcomes.json, whose summary.json beside it must be without problems and give its targets and shards. */
function addOutcomesFile(input, file, outcomes, summary) {
  if (!summary) {
    input.problems.push(`${file}: no summary.json beside it, so its targets and shards cannot be checked`);
    return;
  }
  for (const issue of summary.problems ?? []) input.problems.push(`${file}: [${issue.target ?? "run"}] ${issue.problem}`);
  const entries = summary.targets ?? [];
  const named = Object.keys(outcomes).sort().join(", ");
  const summarized = entries.map((entry) => entry.target).sort().join(", ");
  if (named !== summarized) input.problems.push(`${file}: names ${named || "no target"}, its summary.json ${summarized || "none"}`);
  for (const entry of entries)
    for (const result of entry.shardResults ?? [])
      input.shards.push({ target: entry.target, shard: result.shard, of: entry.shardsPerTarget ?? summary.shardsPerTarget, file });
  for (const [name, list] of Object.entries(outcomes)) (input.lists[name] ??= []).push(list);
}

/**
 * The outcomes per target that e2e-baseline.mjs compares or writes, and why they do not stand for complete runs
 * (`problems`, empty when they do). With `target`, `files` are raw Playwright JSON reports of that target: each must
 * be complete (shardProblems without an exit code), hold only that target's browser project, and several must be
 * Playwright --shard reports covering each shard once. Otherwise `files` are e2e.mjs outcomes.json files: each needs
 * the summary.json beside it, without problems, whose shard results give the targets and shards it covers. Every
 * target must report a test, and with `targets` exactly those targets must be covered. `read` returns a file's JSON,
 * or null when it does not exist.
 * @param {{ target?: string, targets?: string[], files: string[], read: (path: string) => any }} options
 */
export function baselineInput({ target = "", targets = [], files, read }) {
  /** @type {BaselineInput} */ const input = { problems: [], shards: [], lists: {} };
  for (const file of files) {
    const content = read(file);
    if (!content) input.problems.push(`${file}: not found`);
    else if (target) addPlaywrightReport(input, target, file, content);
    else addOutcomesFile(input, file, content, read(join(dirname(file), "summary.json")));
  }
  const { problems, shards, lists } = input;
  problems.push(...coverageProblems({ shards, targets }));
  const byTarget = Object.fromEntries(Object.entries(lists).map(([name, outcomes]) => [name, mergeOutcomes(outcomes)]));
  for (const [name, outcomes] of Object.entries(byTarget)) if (outcomes.length === 0) problems.push(`${name}: no test reported`);
  return { byTarget, problems };
}

/**
 * Splits a target's outcomes by the baseline: failures not in the baseline are new (they fail the run), baseline
 * failures that passed are fixed (remove them from the baseline), flaky tests passed only on retry.
 */
export function compareWithBaseline(outcomes, baselineTarget = {}) {
  const knownFailing = new Set(baselineTarget.failing ?? []);
  const knownFlaky = new Set(baselineTarget.flaky ?? []);
  /** @type {any[]} */ const none = [];
  const summary = { passed: 0, failed: 0, flaky: 0, skipped: 0, newFailures: [...none], knownFailures: [...none], fixed: [...none], flakyTests: [...none] };
  for (const outcome of outcomes) {
    if (outcome.status === "passed") summary.passed++;
    else if (outcome.status === "skipped") summary.skipped++;
    else if (outcome.status === "flaky") {
      summary.flaky++;
      summary.flakyTests.push({ ...outcome, known: knownFlaky.has(outcome.id) || knownFailing.has(outcome.id) });
    } else {
      summary.failed++;
      (knownFailing.has(outcome.id) ? summary.knownFailures : summary.newFailures).push(outcome);
    }
    if ((outcome.status === "passed" || outcome.status === "flaky") && knownFailing.has(outcome.id)) summary.fixed.push(outcome);
  }
  return summary;
}

/** The baseline entry a run of `outcomes` would produce: tests failing after the retry, and tests that needed it. */
export function baselineEntry(outcomes) {
  return {
    failing: outcomes.filter((outcome) => outcome.status === "failed").map((outcome) => outcome.id),
    flaky: outcomes.filter((outcome) => outcome.status === "flaky").map((outcome) => outcome.id),
  };
}

/**
 * Updates a baseline document. With `union`, an entry keeps its previous failures too (for combining runs from
 * different machines), otherwise it is replaced by what this run observed.
 */
export function updateBaseline(baseline, target, outcomes, { union = false, source } = {}) {
  const entry = baselineEntry(outcomes);
  const previous = baseline.targets?.[target] ?? { failing: [], flaky: [] };
  const merged = union
    ? {
        failing: [...new Set([...previous.failing, ...entry.failing])].sort(),
        flaky: [...new Set([...previous.flaky, ...entry.flaky])].filter((id) => !entry.failing.includes(id)).sort(),
      }
    : { failing: entry.failing.sort(), flaky: entry.flaky.sort() };
  return {
    version: 1,
    description:
      "Playwright tests known to fail (after one retry) or to need a retry on main, per build mode and browser project. Generated by scripts/verify/e2e-baseline.mjs write; regenerate it from a main run, do not edit by hand to hide a regression.",
    ...baseline,
    updatedAt: new Date().toISOString().slice(0, 10),
    ...(source ? { source } : {}),
    targets: { ...(baseline.targets ?? {}), [target]: { tests: outcomes.length, ...merged } },
  };
}
