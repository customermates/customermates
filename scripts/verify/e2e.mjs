#!/usr/bin/env node
/**
 * Playwright matrix: one production build per APP_MODE (reused across browser projects and across runs while the
 * sources are unchanged), one migrated and seeded template database per mode, and shards that run at the same time,
 * each with its own server port and its own copy of the template database. Results are compared with
 * tests/e2e/known-failures.json, so only new failures fail the run; flaky tests (passed on the retry) are listed.
 * Targets run on this machine get at most 2 shards each; offloaded targets go through `workspace offload` (the offload
 * machine or this one, whichever is freer) one build mode at a time.
 * Exits 1 when a test fails that is not in the baseline, and 2 when the run is incomplete: a target or shard missing,
 * stopped, without a report or with tests that never ran, a --shard-index shard without a test, or a target without
 * any test (a filter after -- may leave one of several shards empty, not all). An incomplete target records no
 * durations, and an incomplete run writes no outcomes.json, so no baseline is made from it.
 *
 *   node scripts/verify/e2e.mjs --targets cloud-chromium,self-hosted-chromium [--shards 4] [--parallel 8]
 *   node scripts/verify/e2e.mjs --targets all --offload self-hosted-chromium,cloud-webkit   # those are offloaded
 *   node scripts/verify/e2e.mjs --targets cloud-chromium -- tests/e2e/records.spec.ts --grep "decimal"
 *   node scripts/verify/e2e.mjs --targets cloud-webkit --offload cloud-webkit --shard-index 2,4 --fail-fast
 *
 * --shard-index runs only the named shards (one, or a comma-separated list); --fail-fast starts no further shard once
 * one failed, and reports the shards it left out as not run.
 */

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { cpus, homedir, hostname, totalmem } from "node:os";
import { relative, resolve } from "node:path";

import {
  appDirectory,
  buildAppCopy,
  e2eEnvironment,
  sourceDigest,
  syncAppCopy,
  withCopyLock,
  writeEnvFile,
} from "./lib/app-copy.mjs";
import { prepareDatabase } from "./lib/database.mjs";
import { defaultParallel, memoryBudgetGb, offloadMemoryStop } from "./lib/memory-budget.mjs";
import {
  compareWithBaseline,
  expectedShards,
  mergeOutcomes,
  parseTarget,
  runProblems,
  shardIndices,
  shardProblems,
  testOutcomes,
} from "./lib/e2e-results.mjs";
import {
  emptyShardProblem,
  offloadDestination,
  offloadGroups,
  runnerArgumentsProblem,
  shardIndexProblem,
  shardsPerTarget as plannedShards,
  targetList,
} from "./lib/playwright-plan.mjs";
import { dropDatabase, ensureCluster, recreateDatabase } from "./lib/postgres.mjs";
import { assignShards } from "./lib/vitest-results.mjs";
import { e2eSpecFiles } from "./lib/e2e-specs.mjs";
import {
  capture,
  cleanEnvironment,
  formatDuration,
  parseArguments,
  pool,
  REPO_ROOT,
  run,
  seconds,
  table,
} from "./lib/process.mjs";
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(
    readFileSync(new URL(import.meta.url), "utf8")
      .split("*/")[0]
      .replace(/^#!.*\n/, "")
      .replace(/^\/\*\*?|^ \* ?/gm, ""),
  );
  process.exit(0);
}

const separator = process.argv.indexOf("--");
const playwrightArgs = separator >= 0 ? process.argv.slice(separator + 1) : [];
const options = parseArguments(process.argv.slice(2, separator >= 0 ? separator : undefined), {
  targets: "cloud-chromium,self-hosted-chromium",
  shards: "",
  parallel: "",
  retries: "1",
  workers: "1",
  offload: "",
  runId: "",
  rebuild: false,
  baseline: "tests/e2e/known-failures.json",
  remote: false,
  prebuilt: false,
  shardIndex: "",
  failFast: false,
});
if (options.prebuilt && !process.env.CI && existsSync(resolve(REPO_ROOT, ".env")))
  throw new Error(
    "--prebuilt uses the worktree's own .next and writes its .env; it is meant for CI. Locally, leave it out.",
  );
const argumentProblem = runnerArgumentsProblem({
  targets: options.targets,
  offload: options.offload,
  shards: options.shards,
});
if (argumentProblem) throw new Error(argumentProblem);

const startedAt = Date.now();
const runId =
  options.runId ||
  `e2e-${new Date()
    .toISOString()
    .replace(/[^0-9]/g, "")
    .slice(0, 14)}`;
if (!/^[a-zA-Z0-9_-]+$/.test(runId) || `${runId}-remote-self-hosted-chromium-99`.length > 100)
  throw new Error(
    "--run-id must be letters, digits, - and _, short enough for Playwright's 100-character evidence directory names.",
  );
const directory = resolve(REPO_ROOT, ".runs/verify", runId);
// Database names carry the run, so several runs of this worktree (or of agents sharing its cluster) never collide.
const runKey = createHash("sha256").update(runId).digest("hex").slice(0, 8);
mkdirSync(directory, { recursive: true });
// A reused run id must not leave an earlier run's results for a caller (or the offloading machine) to read.
for (const file of ["summary.json", "outcomes.json"]) rmSync(resolve(directory, file), { force: true });
const targets = targetList(options.targets);
const offloaded = options.offload ? options.offload.split(",").map((target) => target.trim()) : [];
const local = targets.filter((target) => !offloaded.includes(target));

const cores = cpus().length;
const memoryGb = memoryBudgetGb({ totalGb: totalmem() / 1024 ** 3 });
const parallel =
  Number(options.parallel) ||
  defaultParallel({ cores, budgetGb: memoryGb, projects: local.map((target) => parseTarget(target).project) });
const requestedShards = Number(options.shards) || Math.max(1, Math.floor(parallel / Math.max(1, local.length)));
const shardsPerTarget = plannedShards({
  requested: requestedShards,
  remote: options.remote,
  ci: Boolean(process.env.CI),
});
const shardIndexError = shardIndexProblem({
  shardIndex: options.shardIndex,
  requested: requestedShards,
  remote: options.remote,
  ci: Boolean(process.env.CI),
  local: local.length > 0,
  offloaded: offloaded.length > 0,
});
if (shardIndexError) throw new Error(shardIndexError);

const DURATION_FILES = [
  resolve(REPO_ROOT, ".runs/verify/e2e-durations.json"),
  resolve(REPO_ROOT, "tests/e2e/durations.json"),
];

/** Spec-file durations (ms) per target from earlier runs, used to balance shards; Playwright's own --shard splits by count. */
function durations() {
  for (const file of DURATION_FILES) if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")).targets ?? {};
  return {};
}

const scheduledDurations = durations();
const scheduledSpecs = e2eSpecFiles();
const pickedShards = shardIndices(options.shardIndex);
for (const target of local)
  for (const shard of pickedShards) {
    const emptyShard = emptyShardProblem({ target, shardIndex: String(shard), files: shardFiles(target, shard) });
    if (emptyShard) throw new Error(emptyShard);
  }

/** The files of one shard, or null for Playwright's own --shard when the caller filters specs or no timings exist. */
function shardFiles(target, shard) {
  const known = scheduledDurations[target] ?? scheduledDurations["cloud-chromium"];
  if (playwrightArgs.length > 0 || !known) return null;
  return assignShards(scheduledSpecs, shardsPerTarget, known)[shard - 1].map((file) => `tests/e2e/${file}`);
}

function log(message) {
  console.log(`[e2e ${formatDuration(seconds(startedAt))}] ${message}`);
}

async function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

/**
 * Runs the offloaded targets through `workspace offload`, one build mode per offload so a job never builds two apps
 * within its memory limit, and copies their reports back from the machine the job ran on: `workspace offload` picks
 * the freer one, the offload machine or this one, and names it in its output (offloadDestination). Each group's offload
 * log starts empty, so a reused run id never reads an earlier run's machine.
 */
async function runOffloaded() {
  const results = { entries: [], problems: [] };
  for (const [index, group] of offloadGroups(offloaded).entries()) {
    const { entries, problems } = await runOffloadedGroup(group, index);
    results.entries.push(...entries);
    results.problems.push(...problems);
  }
  return results;
}

async function runOffloadedGroup(group, index) {
  const remoteRunId = `${runId}-r${index}`;
  const groupDirectory = resolve(directory, `remote-${index}`);
  log(`offloading ${group.join(", ")} through workspace offload`);
  const args = [
    "offload",
    "customermates",
    "--",
    "bash",
    "-lc",
    [
      "set -e",
      `export CRM_VERIFY_ENV_TEMPLATE_B64=${readFileSync(resolve(REPO_ROOT, ".env.cloud.template")).toString("base64")}`,
      `export CRM_VERIFY_INSTALL='${JSON.parse(readFileSync(resolve(REPO_ROOT, "vercel.json"), "utf8")).installCommand} --prefer-offline'`,
      'stamp="$(cat yarn.lock patches/* | sha256sum | cut -c1-16)"',
      'if [ ! -f node_modules/.verify-lock ] || [ "$(cat node_modules/.verify-lock)" != "$stamp" ]; then DATABASE_URL=postgresql://localhost/unused bash -c "$CRM_VERIFY_INSTALL" >/dev/null; echo "$stamp" > node_modules/.verify-lock; fi',
      `node scripts/verify/e2e.mjs --remote --targets ${group.join(",")} --run-id ${remoteRunId} --retries ${options.retries} --workers ${options.workers}${options.parallel ? ` --parallel ${parallel}` : ""}${options.shards ? ` --shards ${options.shards}` : ""}${options.shardIndex ? ` --shard-index ${options.shardIndex}` : ""}${options.failFast ? " --fail-fast" : ""}${options.rebuild ? " --rebuild" : ""} ${playwrightArgs.length ? `-- ${playwrightArgs.map((arg) => `'${arg.replace(/'/g, "'\\''")}'`).join(" ")}` : ""}`,
    ].join("\n"),
  ];
  const offloadLog = resolve(directory, `offload-${index}.log`);
  rmSync(offloadLog, { force: true });
  const result = await run("workspace", args, { log: offloadLog, echo: true, prefix: "  [offload] " });
  const output = existsSync(offloadLog) ? readFileSync(offloadLog, "utf8") : "";
  const configuredHost =
    (await capture("python3", [
      "-c",
      "import json,os;print(json.load(open(os.path.expanduser('~/.config/workspace-ops/config.json'))).get('offload_host','ws-test'))",
    ]).catch(() => "ws-test")) || "ws-test";
  const destination = offloadDestination(output, {
    localHost: hostname(),
    fallbackHost: configuredHost,
    fallbackDirectory: `offload/customermates--${REPO_ROOT.split("/").pop()}`,
  });
  const runDirectory = `${destination.directory}/.runs/verify/${remoteRunId}/`;
  log(`copying the ${group.join(", ")} reports back from ${destination.local ? "this machine" : destination.host}`);
  rmSync(groupDirectory, { recursive: true, force: true });
  const copyProblem = await copyReportsBack(destination, runDirectory, groupDirectory, offloadLog);
  const summaryFile = resolve(groupDirectory, "summary.json");
  if (!existsSync(summaryFile)) {
    const problem = offloadMemoryStop(output)
      ? "stopped at the offload job's memory limit; rerun with a smaller --parallel"
      : `offload exited ${result.code} without a report on ${destination.host}`;
    return {
      entries: group.map((target) => ({ target, outcomes: [], remote: true, host: destination.host })),
      problems: group.map((target) => ({ target, problem })),
    };
  }
  const summary = JSON.parse(readFileSync(summaryFile, "utf8"));
  const shards = options.shards
    ? plannedShards({ requested: Number(options.shards), remote: true, ci: Boolean(process.env.CI) })
    : summary.shardsPerTarget;
  const problems = runProblems({
    runId: summary.runId,
    expectedRunId: remoteRunId,
    expected: expectedShards({ targets: group, shards, shardIndex: options.shardIndex }),
    entries: summary.targets ?? [],
  });
  if (copyProblem) problems.push({ problem: copyProblem });
  if (problems.length === 0 && result.code !== 0 && result.code !== 1)
    problems.push({ problem: `offload exited ${result.code}` });
  const reported = summary.runId === remoteRunId ? (summary.targets ?? []) : [];
  const entries = group.map((target) => ({
    target,
    outcomes: [],
    ...reported.find((entry) => entry.target === target),
    remote: true,
    host: destination.host,
  }));
  return { entries, problems };
}

/** Copies an offloaded run's reports into `groupDirectory`, locally or over SSH; why that failed, or null. */
async function copyReportsBack({ host, local }, runDirectory, groupDirectory, copyLog) {
  if (!local) {
    const { code } = await run("rsync", ["-a", `${host}:${runDirectory}`, `${groupDirectory}/`], { log: copyLog });
    return code === 0 ? null : `copying the reports back exited ${code}`;
  }
  try {
    cpSync(resolve(homedir(), runDirectory), groupDirectory, { recursive: true });
    return null;
  } catch (error) {
    return `copying the reports back failed: ${error.message}`;
  }
}

async function runLocal() {
  if (local.length === 0) return [];
  const modes = [...new Set(local.map((target) => parseTarget(target).mode))];
  const cluster = await ensureCluster(17);
  const digest = options.prebuilt ? "prebuilt" : await sourceDigest();

  log(`preparing ${modes.map((mode) => `${mode} build + template database`).join(" and ")} (sources ${digest})`);
  const prepared = await Promise.all(
    modes.map(async (mode) => {
      const template = `crm_e2e_tpl_${mode.replace("-", "_")}_${runKey}`;
      const templateUrl = await recreateDatabase(cluster, template);
      const prepare = async () => {
        const copy = options.prebuilt
          ? {
              directory: REPO_ROOT,
              secret: process.env.BETTER_AUTH_SECRET || "synthetic-ci-e2e-auth-secret-0123456789abcdef",
            }
          : await syncAppCopy(mode, { digest, databaseUrl: templateUrl, log: resolve(directory, `build-${mode}.log`) });
        if (options.prebuilt) writeEnvFile(REPO_ROOT, mode, { databaseUrl: templateUrl, secret: copy.secret });
        const [database, build] = await Promise.all([
          prepareDatabase(templateUrl, { seedTimes: 2, mode, log: resolve(directory, `database-${mode}.log`) }),
          options.prebuilt
            ? { code: existsSync(resolve(REPO_ROOT, ".next/BUILD_ID")) ? 0 : 1, seconds: 0, reused: true }
            : buildAppCopy(mode, {
                digest,
                databaseUrl: templateUrl,
                secret: copy.secret,
                log: resolve(directory, `build-${mode}.log`),
                force: options.rebuild,
              }),
        ]);
        return { copy, database, build };
      };
      const { copy, database, build } = options.prebuilt ? await prepare() : await withCopyLock(mode, digest, prepare);
      log(
        `${mode}: build ${build.reused ? "reused (sources unchanged)" : `${build.code === 0 ? "done" : "FAILED"} in ${formatDuration(build.seconds)}`}, database ${database.ok ? "ready" : `FAILED at ${database.failedStep}`} in ${formatDuration(database.seconds)}`,
      );
      return {
        mode,
        template,
        copy,
        ok: build.code === 0 && database.ok,
        buildSeconds: build.seconds,
        buildReused: build.reused,
      };
    }),
  );
  const byMode = Object.fromEntries(prepared.map((entry) => [entry.mode, entry]));

  const jobs = local.flatMap((target) =>
    Array.from({ length: shardsPerTarget }, (_, index) => ({ target, shard: index + 1 })).filter(
      ({ shard }) => !pickedShards.length || pickedShards.includes(shard),
    ),
  );
  log(
    `running ${jobs.length} shards (${shardsPerTarget} per target, ${Math.min(parallel, jobs.length)} at a time, retries ${options.retries})`,
  );
  // WebKit renders on the CPU; a WebKit or mobile shard takes about two Chromium shards' worth of the machine.
  const weight = (target) => (/webkit|mobile/.test(target) ? 2 : 1);
  let used = 0;
  const waiting = [];
  const acquire = async (cost) => {
    while (used > 0 && used + cost > parallel) await new Promise((resolveSlot) => waiting.push(resolveSlot));
    used += cost;
  };
  const release = (cost) => {
    used -= cost;
    waiting.splice(0).forEach((wake) => wake());
  };
  // --fail-fast: once a shard failed, shards that have not started are not run (they are reported as not run, so the
  // run is incomplete and a later --shard-index run, such as verify.mjs --resume, picks them up).
  let failedShard = null;
  const results = await pool(jobs, jobs.length, async (job) => {
    await acquire(weight(job.target));
    try {
      if (options.failFast && failedShard)
        return {
          target: job.target,
          shard: job.shard,
          code: null,
          outcomes: [],
          seconds: 0,
          problems: [`not run: ${failedShard} failed first (--fail-fast)`],
        };
      const result = await runShard(job);
      if (options.failFast && !failedShard && (result.code !== 0 || result.problems.length > 0))
        failedShard = `${job.target} shard ${job.shard}`;
      return result;
    } finally {
      release(weight(job.target));
    }
  });
  async function runShard({ target, shard }) {
    const { mode, project } = parseTarget(target);
    const setup = byMode[mode];
    if (!setup.ok) return { target, shard, code: 1, outcomes: [], problems: ["build or database preparation failed"] };
    const database = `crm_e2e_${target.replace(/-/g, "_")}_${shard}_${runKey}`;
    const url = await recreateDatabase(cluster, database, setup.template);
    const port = await freePort();
    const shardRunId = `${runId}-${target}-${shard}`;
    // Self-hosted runs with an address service (record-address.spec.ts serves it from this loopback port), cloud
    // without one, so both the lookup and the hand-entered address flows run in every full verification.
    const addressLookup = mode === "self-hosted" ? { ADDRESS_LOOKUP_URL: `http://127.0.0.1:${await freePort()}` } : {};
    const env = cleanEnvironment({
      ...e2eEnvironment(mode, { baseUrl: `http://127.0.0.1:${port}`, databaseUrl: url, secret: setup.copy.secret }),
      ...addressLookup,
      CRM_E2E_RUN_ID: shardRunId,
      CRM_E2E_RETRIES: options.retries,
      CRM_E2E_WORKERS: options.workers,
      PATH: `${resolve(setup.copy.directory, "node_modules/.bin")}:${process.env.PATH}`,
    });
    const shardLog = resolve(directory, `${target}-${shard}.log`);
    const files = shardFiles(target, shard);
    if (files?.length === 0) return { target, shard, code: 0, outcomes: [], seconds: 0, problems: [] };
    const reportFile = resolve(setup.copy.directory, ".runs/e2e", shardRunId, "results.json");
    rmSync(reportFile, { force: true });
    const started = Date.now();
    const result = await run(
      "node",
      [
        "node_modules/.bin/playwright",
        "test",
        `--project=${project}`,
        ...(files ? files : ["--shard", `${shard}/${shardsPerTarget}`, ...playwrightArgs]),
      ],
      { cwd: setup.copy.directory, env, log: shardLog },
    );
    let report = null;
    if (existsSync(reportFile)) {
      cpSync(reportFile, resolve(directory, `${target}-${shard}.json`));
      try {
        report = JSON.parse(readFileSync(reportFile, "utf8"));
      } catch {
        // A report cut short counts as none.
      }
    }
    const outcomes = report ? testOutcomes(report) : [];
    await dropDatabase(cluster, database).catch(() => undefined);
    rmSync(resolve(setup.copy.directory, ".runs/e2e", database), { recursive: true, force: true });
    log(
      `${target} shard ${shard}/${shardsPerTarget}: exit ${result.code}, ${outcomes.length} tests in ${formatDuration(seconds(started))}`,
    );
    const problems = shardProblems({ code: result.code, report, selected: Boolean(options.shardIndex) }).map(
      (problem) => `${problem}; see ${relative(REPO_ROOT, shardLog)}`,
    );
    return { target, shard, code: result.code, outcomes, seconds: seconds(started), problems };
  }

  await Promise.all(prepared.map((entry) => dropDatabase(cluster, entry.template).catch(() => undefined)));
  return local.map((target) => {
    const shardResults = results.filter((result) => result.target === target);
    return {
      target,
      outcomes: mergeOutcomes(shardResults.map((result) => result.outcomes)),
      seconds: Math.max(...shardResults.map((result) => result.seconds ?? 0)),
      buildSeconds: byMode[parseTarget(target).mode].buildSeconds,
      buildReused: byMode[parseTarget(target).mode].buildReused,
      shardsRun: shardResults.length,
      shardsPerTarget,
      shardResults: shardResults.map(({ shard, code, problems }) => ({ shard, code, problems })),
    };
  });
}

const [localResults, remoteResults] = await Promise.all([runLocal(), runOffloaded()]);
const problems = [
  ...runProblems({
    expected: expectedShards({ targets: local, shards: shardsPerTarget, shardIndex: options.shardIndex }),
    entries: localResults,
  }),
  ...remoteResults.problems,
];
const incomplete = (target) => problems.some((issue) => !issue.target || issue.target === target);
{
  const known = durations();
  for (const entry of [...localResults, ...remoteResults.entries]) {
    if (incomplete(entry.target)) continue;
    const perFile = {};
    for (const outcome of entry.outcomes ?? []) perFile[outcome.file] = (perFile[outcome.file] ?? 0) + outcome.duration;
    if (Object.keys(perFile).length > 0 && playwrightArgs.length === 0)
      known[entry.target] = { ...(known[entry.target] ?? {}), ...perFile };
  }
  writeFileSync(DURATION_FILES[0], JSON.stringify({ targets: known }, null, 2));
}
const baseline = existsSync(resolve(REPO_ROOT, options.baseline))
  ? JSON.parse(readFileSync(resolve(REPO_ROOT, options.baseline), "utf8"))
  : { targets: {} };
const all = [...localResults, ...remoteResults.entries].map((entry) => ({
  ...entry,
  comparison: compareWithBaseline(entry.outcomes ?? [], baseline.targets?.[entry.target]),
}));

writeFileSync(
  resolve(directory, "summary.json"),
  JSON.stringify(
    {
      runId,
      seconds: seconds(startedAt),
      shardsPerTarget,
      shardIndex: options.shardIndex,
      problems,
      targets: all.map(({ comparison, ...entry }) => entry),
    },
    null,
    1,
  ),
);
// The baseline is written from outcomes.json, so an incomplete run leaves none behind.
if (problems.length === 0)
  writeFileSync(
    resolve(directory, "outcomes.json"),
    JSON.stringify(Object.fromEntries(all.map((entry) => [entry.target, entry.outcomes ?? []])), null, 1),
  );

if (!options.remote) {
  const rows = all.map(
    ({ target, comparison, seconds: targetSeconds, shardsRun, remote, buildSeconds, buildReused }) => ({
      target: `${target}${remote ? " (offloaded)" : ""}`,
      passed: comparison.passed,
      flaky: comparison.flaky,
      "new failures": comparison.newFailures.length,
      "known failures": comparison.knownFailures.length,
      fixed: comparison.fixed.length,
      skipped: comparison.skipped,
      shards: shardsRun ?? "-",
      build: buildReused ? "reused" : formatDuration(buildSeconds),
      tests: formatDuration(targetSeconds),
      result: incomplete(target) ? "INCOMPLETE" : comparison.newFailures.length ? "FAIL" : "pass",
    }),
  );
  console.log(`\nPlaywright (${runId}), compared with ${options.baseline}`);
  console.log(table(rows, Object.keys(rows[0] ?? { target: "" })));
  for (const entry of all) {
    for (const failure of entry.comparison.newFailures)
      console.log(`  NEW FAILURE [${entry.target}] ${failure.id}:${failure.line}\n      ${failure.error ?? ""}`);
    for (const flaky of entry.comparison.flakyTests)
      console.log(`  FLAKY [${entry.target}] ${flaky.id}${flaky.known ? " (known)" : ""}`);
    for (const fixed of entry.comparison.fixed)
      console.log(`  NOW PASSING (remove from the baseline) [${entry.target}] ${fixed.id}`);
  }
  for (const issue of problems) console.log(`  INCOMPLETE [${issue.target ?? "run"}] ${issue.problem}`);
  if (problems.length)
    console.log(
      "  The run is incomplete: no durations were recorded for those targets and no outcomes.json was written.",
    );
  console.log(
    `Total ${formatDuration(seconds(startedAt))}. Reports: ${relative(REPO_ROOT, directory)}/ (HTML reports and traces under ${relative(REPO_ROOT, appDirectory("<mode>"))}/.runs/e2e/)`,
  );
}

process.exit(problems.length > 0 ? 2 : all.some((entry) => entry.comparison.newFailures.length > 0) ? 1 : 0);
