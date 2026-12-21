#!/usr/bin/env node
/**
 * The GitHub part of the full gate: every Playwright target (Cloud Chromium, Firefox, WebKit, mobile and self-hosted
 * Chromium) in parallel shards, the static checks, the whole Vitest suite, PostgreSQL 16 and the self-hosted Docker
 * image built and started, all on the pushed head of this branch (.github/workflows/full-gate.yml). The result is the
 * newest dispatched Full gate run of that commit (shown on it as the check run full-gate), so whether a commit passed
 * is answered by GitHub, not by a local log.
 *
 *   yarn verify:gate                 run it for HEAD and wait: reuses a run of HEAD that passed or is still going,
 *                                    otherwise dispatches a new one (HEAD must be pushed and the worktree clean)
 *   yarn verify:gate --resume        when the last run of HEAD failed, rerun only its failed jobs instead of all
 *   yarn verify:gate --check [sha]   exit 0 when the commit (default HEAD) passed the full gate, 1 when not, no run
 *   yarn verify:gate --no-wait       dispatch (or find) the run and exit
 *
 * Options: --run-id <id> (the summary goes to .runs/verify/<id>/full-gate.json), --poll <seconds> (default 60).
 * It stops at the first failed job (the run itself goes on; its failed jobs can be rerun with --resume once it ends).
 * A browser shard with new test failures still ends green as a job; those failures fail the run's final e2e job.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { GATE_WORKFLOW, gateResult, jobProgress, pickRun, preflightProblem } from "./lib/full-gate.mjs";
import { gh } from "./lib/github.mjs";
import { capture, formatDuration, parseArguments, REPO_ROOT, seconds } from "./lib/process.mjs";
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n/, "").replace(/^\/\*\*?|^ \* ?/gm, ""));
  process.exit(0);
}

const options = parseArguments(process.argv.slice(2), { check: "", resume: false, wait: true, runId: "", poll: "60" });
const startedAt = Date.now();
const json = (args) => JSON.parse(gh(args));
const log = (message) => console.log(`[full-gate ${formatDuration(seconds(startedAt))}] ${message}`);
const RUN_FIELDS = "databaseId,headSha,status,conclusion,createdAt,url,event";
/** Runs of the gate workflow for a commit; GitHub knows a workflow_dispatch workflow only once it is on main. */
function listRuns(sha) {
  try {
    return json(["run", "list", "--workflow", GATE_WORKFLOW, "--commit", sha, "--limit", "20", "--json", RUN_FIELDS]);
  } catch (error) {
    if (/404|could not find any workflows/i.test(error.stderr ?? error.message))
      throw new Error(`${GATE_WORKFLOW} is not on main yet, so GitHub cannot run it; use yarn verify:full --browsers vm until it is.`);
    throw error;
  }
}

if (options.check) {
  const sha = await capture("git", ["rev-parse", options.check === "true" ? "HEAD" : options.check]);
  const result = gateResult(listRuns(sha), sha);
  console.log(`${sha.slice(0, 9)}: full gate ${result.state}${result.url ? ` (${result.url})` : ""}`);
  process.exit(result.state === "passed" ? 0 : 1);
}

const branch = await capture("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
const head = await capture("git", ["rev-parse", "HEAD"]);
const dirty = await capture("git", ["status", "--porcelain", "--untracked-files=normal"]);
const remoteHead = (await capture("git", ["ls-remote", "origin", `refs/heads/${branch}`]).catch(() => "")).split(/\s/)[0] ?? "";
const problem = preflightProblem({ branch, head, remoteHead, dirty });
if (problem) {
  console.error(`full gate: ${problem}`);
  process.exit(2);
}

let { action, run } = pickRun(listRuns(head), head);
if (action === "passed") log(`${head.slice(0, 9)} already passed the full gate: ${run.url}`);
else if (action === "wait") log(`waiting for the run of ${head.slice(0, 9)} that is already going: ${run.url}`);
else if (action === "failed" && options.resume) {
  log(`rerunning the failed jobs of ${run.url}`);
  const { attempt } = json(["run", "view", String(run.databaseId), "--json", "attempt"]);
  gh(["run", "rerun", String(run.databaseId), "--failed"]);
  // The rerun starts asynchronously; until its attempt shows, the run still reads as the failed one.
  for (let tries = 0; tries < 30; tries++) {
    const now = json(["run", "view", String(run.databaseId), "--json", "attempt,status"]);
    if (now.attempt > attempt || now.status !== "completed") break;
    await sleep(4000);
  }
  action = "wait";
} else {
  if (action === "failed") log(`the last run of ${head.slice(0, 9)} failed (${run.url}); starting a new one (--resume reruns only its failed jobs)`);
  const dispatchedAt = Date.now();
  gh(["workflow", "run", GATE_WORKFLOW, "--ref", branch]);
  run = null;
  // The dispatch returns before the run exists; it shows up within seconds.
  for (let attempt = 0; attempt < 30 && !run; attempt++) {
    await sleep(4000);
    // A run that ended at once (a startup failure) still counts: it is this dispatch's result.
    run = listRuns(head).find((candidate) => candidate.event === "workflow_dispatch" && Date.parse(candidate.createdAt) >= dispatchedAt - 60_000) ?? null;
  }
  if (!run) {
    console.error(`full gate: dispatched ${GATE_WORKFLOW} on ${branch}, but no run of ${head.slice(0, 9)} appeared; see gh run list --workflow ${GATE_WORKFLOW}.`);
    process.exit(2);
  }
  log(`started ${run.url}`);
  action = "wait";
}

if (action === "wait" && !options.wait) {
  log("not waiting (--no-wait); check later with yarn verify:gate --check");
  process.exit(0);
}

let view = json(["run", "view", String(run.databaseId), "--json", "status,conclusion,jobs,url,createdAt,updatedAt"]);
let last = "";
while (action === "wait" && view.status !== "completed") {
  const progress = jobProgress(view.jobs);
  const line = `${progress.done} of ${progress.total} jobs done${progress.failed.length ? `, failed: ${progress.failed.join(", ")}` : ""}`;
  if (line !== last) log(line);
  last = line;
  if (progress.failed.length) break;
  await sleep((Number(options.poll) || 60) * 1000);
  view = json(["run", "view", String(run.databaseId), "--json", "status,conclusion,jobs,url,createdAt,updatedAt"]);
}

const progress = jobProgress(view.jobs);
const passed = view.status === "completed" && view.conclusion === "success";
const wallMinutes = Math.round((Date.parse(view.updatedAt) - Date.parse(view.createdAt)) / 6000) / 10;
const summary = {
  sha: head,
  branch,
  url: view.url,
  status: view.status,
  conclusion: view.conclusion,
  passed,
  failedJobs: progress.failed,
  jobs: progress.total,
  wallMinutes: view.status === "completed" ? wallMinutes : null,
  runnerMinutes: progress.minutes,
};
if (options.runId) {
  const directory = resolve(REPO_ROOT, ".runs/verify", options.runId);
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, "full-gate.json"), JSON.stringify(summary, null, 2));
}
log(
  passed
    ? `passed: ${progress.total} jobs, ${wallMinutes} min on GitHub, ${progress.minutes} runner minutes. ${view.url}`
    : `FAILED${progress.failed.length ? ` (${progress.failed.join(", ")})` : ` (${view.conclusion ?? view.status})`}: ${view.url}`,
);
process.exit(passed ? 0 : 1);
