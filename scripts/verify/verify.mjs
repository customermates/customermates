#!/usr/bin/env node
/**
 * Verification tiers for a pull request. Lanes run at the same time; each prints its own report and the end is one
 * summary table.
 *
 *   yarn verify:fast   static checks, the Vitest files affected by the change (with database tests), Playwright on
 *                      Cloud Chromium and self-hosted Chromium, and the migration matrix when prisma/ changed
 *   yarn verify:full   the full end-to-end gate: on GitHub (.github/workflows/full-gate.yml, on the pushed head) all
 *                      five Playwright targets in parallel shards, the whole Tests workflow and the self-hosted image
 *                      built and started; here the static checks, the whole Vitest suite, the migration matrix and the
 *                      live draft-send checks. HEAD must be pushed and the worktree clean.
 *   yarn verify:full --browsers vm
 *                      the same, with the five targets and the image on the VMs through workspace offload instead of
 *                      GitHub (for code that must not reach the public runners, such as a private advisory fork):
 *                      both Chromium targets first, stops after the first failed shard (--no-fail-fast runs them all),
 *                      and --resume [run-id] reruns only the shards of an earlier run of the same sources without a pass
 *
 * Options: --base origin/main (the change is HEAD and the working tree against its merge base), --browsers github|vm,
 * --offload [targets] / --no-offload (VMs: run Playwright on this machine, at most 2 shards per target), --no-e2e,
 * --no-vitest, --no-static, --live / --no-live, --migrations / --no-migrations (by default the full tier, or a change
 * under prisma/), --shards N (Playwright shards per target on the VMs), --no-image (VMs: skip the image), --resume
 * (GitHub: rerun only the failed jobs of HEAD's last gate run; VMs: see above). Use the full tier for auth, roles and
 * permissions, migrations, sending, billing, before a release, and before merging a pull request yourself.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { preflightProblem } from "./lib/full-gate.mjs";
import { offloadGroups, VERIFY_OPTIONS, verifyArgumentsProblem, verifyPlan } from "./lib/playwright-plan.mjs";
import { capture, cleanEnvironment, formatDuration, parseArguments, REPO_ROOT, run, seconds, table } from "./lib/process.mjs";
import { failFastOrder, mergePassedShards, missingShards, resumeProblem, resumeShardIndex } from "./lib/resume.mjs";
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n/, "").replace(/^\/\*\*?|^ \* ?/gm, ""));
  process.exit(0);
}

const RISKY = [
  [/^prisma\//, "database schema or migrations"],
  [/(^|\/)(auth|better-auth|session|invitation|api-key)/i, "authentication"],
  [/(role|permission|access)/i, "roles and permissions"],
  [/(messaging|unipile|send-email|draft)/i, "sending"],
  [/(billing|lemonsqueezy|subscription|entitlement|pricing)/i, "billing"],
];

const options = parseArguments(process.argv.slice(2), VERIFY_OPTIONS);
const argumentProblem = verifyArgumentsProblem(options);
if (argumentProblem) throw new Error(argumentProblem);
const { full, browsers, offloaded, local: localTargets, shards, live: runLive, image: runImage } = verifyPlan(options);
const startedAt = Date.now();
const runId = `${options.tier}-${new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14)}`;
const directory = resolve(REPO_ROOT, ".runs/verify", runId);

// GitHub runs the pushed commit, so the gate refuses a worktree whose HEAD is not exactly what origin has.
if (full && browsers === "github" && options.e2e) {
  const branch = await capture("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const problem = preflightProblem({
    branch,
    head: await capture("git", ["rev-parse", "HEAD"]),
    remoteHead: (await capture("git", ["ls-remote", "origin", `refs/heads/${branch}`]).catch(() => "")).split(/\s/)[0] ?? "",
    dirty: await capture("git", ["status", "--porcelain", "--untracked-files=normal"]),
  });
  if (problem) {
    console.error(`verify:full: ${problem}\n  To run the browsers on the VMs instead (without pushing), add --browsers vm.`);
    process.exit(2);
  }
}
mkdirSync(directory, { recursive: true });

const mergeBase = await capture("git", ["merge-base", options.base, "HEAD"]).catch(() => options.base);
const changed = [
  ...new Set(
    [
      ...(await capture("git", ["diff", "--name-only", mergeBase])).split("\n"),
      ...(await capture("git", ["ls-files", "--others", "--exclude-standard"])).split("\n"),
    ].filter(Boolean),
  ),
];
const risks = [...new Set(changed.flatMap((file) => RISKY.filter(([pattern]) => pattern.test(file)).map(([, area]) => area)))];
const runMigrations = options.migrations === "" ? full || changed.some((file) => file.startsWith("prisma/")) : options.migrations !== "false";

console.log(`verify:${options.tier} on ${(await capture("git", ["rev-parse", "--short", "HEAD"]))}${changed.length ? ` + ${changed.length} changed files since ${options.base}` : ""}`);
if (!full && risks.length) console.log(`  This change touches ${risks.join(", ")}: run yarn verify:full before merging.`);

const results = [];
async function stage(name, command, args, extra = {}) {
  const log = resolve(directory, `${name.replace(/[^a-z0-9]+/gi, "-")}.log`);
  console.log(`  started ${name}`);
  const result = await run(command, args, { log, env: cleanEnvironment(extra.env ?? {}), echo: extra.echo ?? false, prefix: `  [${name}] ` });
  const entry = { stage: name, result: result.code === 0 ? "pass" : "FAIL", time: formatDuration(result.seconds), log: `.runs/verify/${runId}/${log.split("/").pop()}` };
  results.push(entry);
  console.log(`  ${entry.result === "pass" ? "passed" : "FAILED"} ${name} in ${entry.time}`);
  return entry;
}

function skipped(name, reason, result = "skipped") {
  results.push({ stage: name, result, time: "-", log: reason });
  console.log(`  ${result} ${name}: ${reason}`);
}

const staticLane = async () => {
  if (!options.static) return;
  await Promise.all([
    stage("generated files", "bash", ["-c", "yarn -s openapi:generate >/dev/null && yarn -s raw-docs:generate >/dev/null && yarn -s mcp:generate-card >/dev/null && yarn -s licenses:generate >/dev/null && git diff --exit-code --stat -- public generated content THIRD_PARTY_LICENSES.md && yarn -s templates:generate --check"], { env: { APP_MODE: "self-hosted" } }),
    stage("typecheck", "yarn", ["-s", "typecheck"]),
    stage("lint", "yarn", ["-s", "lint", "--cache", "--cache-location", ".runs/verify/.eslintcache", "--cache-strategy", "content"], { env: { NODE_OPTIONS: "--max-old-space-size=8192" } }),
    stage("i18n audit", "yarn", ["-s", "i18n:audit"], { env: { APP_MODE: "self-hosted" } }),
    stage("ci plan", "yarn", ["-s", "test:ci-plan"]),
    stage("network guard", "yarn", ["-s", "test:network-guard"]),
  ]);
};

const vitestLane = async () => {
  if (!options.vitest) return;
  await stage(full ? "vitest (all)" : "vitest (affected)", "node", ["scripts/verify/vitest.mjs", "--run-id", `${runId}-vitest`, ...(full ? [] : ["--changed", mergeBase])], { echo: true });
};

function playwrightStage(name, targets, key, shardCount, extra = []) {
  return stage(
    name,
    "node",
    // Short run ids: Playwright's evidence directory name (run id plus target and shard) must stay within 100 characters.
    ["scripts/verify/e2e.mjs", "--targets", targets.join(","), "--run-id", `${runId}-${key}`, "--shards", String(shardCount), ...extra],
    { echo: true },
  );
}

/** What the sources are, so a resumed run never counts shards that ran against other code: HEAD's tree and every change on top. */
async function sourceState() {
  const parts = await Promise.all([
    capture("git", ["rev-parse", "HEAD^{tree}"]),
    capture("git", ["diff", "HEAD", "--binary"]),
    capture("bash", ["-c", "git ls-files --others --exclude-standard -z | xargs -0 -r git hash-object --"]),
  ]);
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 16);
}

/** The browser state of an earlier full run on the VMs: the named run id, or with --resume alone the newest one. */
function previousBrowserState() {
  const root = resolve(REPO_ROOT, ".runs/verify");
  const named = options.resume !== "true" ? options.resume : readdirSync(root).filter((name) => name !== runId && existsSync(resolve(root, name, "browsers.json"))).sort().pop();
  const file = named ? resolve(root, named, "browsers.json") : null;
  return { runId: named ?? "(none)", state: file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null };
}

const gitHubLane = async () => {
  if (!options.e2e) return;
  await stage("full gate on GitHub (5 browser targets, Tests, image)", "node", ["scripts/verify/full-gate.mjs", "--run-id", runId, ...(options.resume ? ["--resume"] : [])], { echo: true });
};

const vmLanes = async () => {
  const lanes = [];
  const state = full ? await sourceState() : null;
  let browserState = { state, shards: shards.offloaded, passed: {}, image: false };
  if (options.resume && full) {
    const previous = previousBrowserState();
    const problem = resumeProblem(previous.state, { state, shards: shards.offloaded, runId: previous.runId });
    if (problem) throw new Error(`--resume: ${problem}`);
    browserState = { ...previous.state, resumedFrom: previous.runId };
    console.log(`  resuming ${previous.runId}: ${Object.entries(browserState.passed).map(([target, passed]) => `${target} ${passed.length}/${shards.offloaded}`).join(", ") || "no shard passed"}`);
  }
  const saveState = () => full && writeFileSync(resolve(directory, "browsers.json"), JSON.stringify(browserState, null, 2));
  saveState();

  if (options.e2e && localTargets.length) lanes.push(playwrightStage(`playwright ${localTargets.join(" + ")}`, localTargets, "e2e", shards.local, full && options.failFast ? ["--fail-fast"] : []));
  if (options.e2e && offloaded.length)
    lanes.push(
      (async () => {
        let failed = false;
        for (const [index, group] of failFastOrder(offloadGroups(offloaded)).entries()) {
          const name = `playwright ${group.join(" + ")} (offloaded)`;
          const missing = missingShards(browserState.passed, group, shards.offloaded);
          const targets = group.filter((target) => missing[target]);
          if (!targets.length) {
            skipped(name, `every shard passed in ${browserState.resumedFrom}`, "pass");
            continue;
          }
          if (failed && full && options.failFast) {
            skipped(name, "not run: an earlier group failed (fail fast; --no-fail-fast runs every group)", "NOT RUN");
            continue;
          }
          const shardIndex = resumeShardIndex(missing, targets, shards.offloaded);
          const key = `e2e-offload${index}`;
          const entry = await playwrightStage(`${name}${shardIndex ? ` shards ${shardIndex}` : ""}`, targets, key, shards.offloaded, [
            "--offload",
            targets.join(","),
            ...(shardIndex ? ["--shard-index", shardIndex] : []),
            ...(full && options.failFast ? ["--fail-fast"] : []),
          ]);
          const summaryFile = resolve(REPO_ROOT, ".runs/verify", `${runId}-${key}`, "remote-0", "summary.json");
          if (full && existsSync(summaryFile)) {
            browserState = { ...browserState, passed: mergePassedShards(browserState.passed, [JSON.parse(readFileSync(summaryFile, "utf8"))]) };
            saveState();
          }
          if (entry.result !== "pass") failed = true;
        }
      })(),
    );
  if (runImage)
    lanes.push(
      (async () => {
        if (browserState.image) return skipped("self-hosted image (build and start)", `passed in ${browserState.resumedFrom}`, "pass");
        const entry = await stage("self-hosted image (build and start, offloaded)", "workspace", ["offload", "customermates", "--", "node", "scripts/verify/image-smoke.mjs", "--run-id", `${runId}-image`], { echo: true });
        browserState = { ...browserState, image: entry.result === "pass" };
        saveState();
      })(),
    );
  await Promise.all(lanes);
};

const extraLane = async () => {
  if (runMigrations) await stage("migration matrix", "node", ["scripts/verify/migrations.mjs", "--run-id", `${runId}-migrations`], { echo: true });
  if (runLive) await stage("live draft-send", "node", ["scripts/verify/live-checks.mjs", "--run-id", `${runId}-live`], { echo: true });
};

await Promise.all([
  (async () => {
    await staticLane();
    await vitestLane();
  })(),
  browsers === "github" ? gitHubLane() : vmLanes(),
  extraLane(),
]);

const order = ["generated files", "typecheck", "lint", "i18n audit"];
results.sort((a, b) => (order.indexOf(a.stage) + 1 || 99) - (order.indexOf(b.stage) + 1 || 99));
console.log(`\nverify:${options.tier} summary (${formatDuration(seconds(startedAt))})`);
console.log(table(results, ["stage", "result", "time", "log"]));
if (!full && risks.length) console.log(`Risky areas touched (${risks.join(", ")}): yarn verify:full is required before merging.`);
if (full && browsers === "vm" && results.some((entry) => entry.result !== "pass" && entry.stage.startsWith("playwright")))
  console.log(`If a shard failed for a reason outside the code (load, memory) and no source changed since, yarn verify:full --browsers vm --resume ${runId} reruns only the shards without a pass.`);
writeFileSync(resolve(directory, "summary.json"), JSON.stringify({ tier: options.tier, browsers, seconds: seconds(startedAt), risks, results }, null, 2));
process.exit(results.every((entry) => entry.result === "pass") ? 0 : 1);
