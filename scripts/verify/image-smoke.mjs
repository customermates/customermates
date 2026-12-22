#!/usr/bin/env node
/**
 * Starts the self-hosted Docker image the way docker-compose.yml runs it and probes it, so an image is never published
 * without having started once. It runs PostgreSQL 16 and the app in their own Docker network, waits for the image's own
 * health check, probes the API description, the start page and the session endpoint, checks that every migration of
 * prisma/migrations was applied, restarts the app once on the migrated database and probes again. The containers and
 * the network are always removed; an image this script built is removed too unless --keep-image is given.
 *
 *   node scripts/verify/image-smoke.mjs                       build the image from this worktree, then start and probe it
 *   node scripts/verify/image-smoke.mjs --image <reference>   start and probe an image that is already built or loaded
 *
 * Options: --run-id <id> (reports in .runs/verify/<id>/), --timeout <seconds> until healthy (default 420), --keep-image.
 * Exits 0 when every probe passed and 1 otherwise; the app's log is kept in the run directory.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { capture, formatDuration, parseArguments, REPO_ROOT, run, seconds } from "./lib/process.mjs";
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n/, "").replace(/^\/\*\*?|^ \* ?/gm, ""));
  process.exit(0);
}

const options = parseArguments(process.argv.slice(2), { image: "", runId: "", timeout: "420", keepImage: false });
const startedAt = Date.now();
const runId = options.runId || `image-${new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14)}`;
const directory = resolve(REPO_ROOT, ".runs/verify", runId);
mkdirSync(directory, { recursive: true });
const key = randomBytes(4).toString("hex");
const network = `cm-image-smoke-${key}`;
const database = `cm-image-smoke-db-${key}`;
const app = `cm-image-smoke-app-${key}`;
const built = !options.image;
const image = options.image || `customermates-image-smoke:${key}`;
const password = randomBytes(24).toString("hex");
const timeoutSeconds = Number(options.timeout) || 420;
const checks = [];

function log(message) {
  console.log(`[image ${formatDuration(seconds(startedAt))}] ${message}`);
}

function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  log(`${ok ? "pass" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
  return ok;
}

async function docker(args) {
  return capture("docker", args);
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

/** The migrations the image must have applied: every directory under prisma/migrations. */
function migrationCount() {
  const root = resolve(REPO_ROOT, "prisma/migrations");
  return readdirSync(root).filter((name) => statSync(resolve(root, name)).isDirectory()).length;
}

/** Waits until the image's own HEALTHCHECK reports healthy; why it did not, or null. */
async function waitHealthy() {
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    const state = JSON.parse(await docker(["inspect", "--format", "{{json .State}}", app]));
    if (!state.Running) return `the container stopped (exit ${state.ExitCode})`;
    if (state.Health?.Status === "healthy") return null;
    await sleep(5000);
  }
  return `not healthy within ${timeoutSeconds} s`;
}

async function probe(baseUrl, label) {
  const openapi = await fetch(`${baseUrl}/api/v1/openapi`).catch((error) => ({ ok: false, status: error.message }));
  let description = null;
  if (openapi.ok) description = await openapi.json().catch(() => null);
  check(`${label}: GET /api/v1/openapi`, Boolean(openapi.ok && description?.openapi), `status ${openapi.status}`);
  const start = await fetch(`${baseUrl}/`, { redirect: "follow" }).catch((error) => ({ ok: false, status: error.message, headers: new Headers() }));
  const html = start.ok ? await start.text() : "";
  check(`${label}: GET / renders a page`, start.ok && /text\/html/.test(start.headers.get("content-type") ?? "") && /<html/i.test(html), `status ${start.status}${start.url ? `, ${new URL(start.url).pathname}` : ""}`);
  const session = await fetch(`${baseUrl}/api/auth/get-session`).catch((error) => ({ ok: false, status: error.message }));
  check(`${label}: GET /api/auth/get-session`, session.ok, `status ${session.status}`);
}

async function main() {
  if (built) {
    log(`building ${image} from ${REPO_ROOT}`);
    const result = await run("docker", ["build", "--tag", image, "."], { log: resolve(directory, "build.log") });
    if (!check("docker build", result.code === 0, `${formatDuration(result.seconds)}, log .runs/verify/${runId}/build.log`)) return;
  }
  await docker(["network", "create", network]);
  await docker([
    "run", "--detach", "--name", database, "--network", network,
    "--env", "POSTGRES_USER=postgres", "--env", `POSTGRES_PASSWORD=${password}`, "--env", "POSTGRES_DB=customermates",
    "postgres:16-alpine",
  ]);
  for (let attempt = 0; attempt < 60; attempt++) {
    if ((await run("docker", ["exec", database, "pg_isready", "-U", "postgres", "-d", "customermates"])).code === 0) break;
    await sleep(1000);
  }
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const databaseUrl = `postgresql://postgres:${password}@${database}:5432/customermates`;
  // The environment docker-compose.yml gives the app, with synthetic secrets and the documented placeholder mail key.
  const environment = {
    APP_MODE: "self-hosted",
    NODE_ENV: "production",
    DATABASE_URL: databaseUrl,
    BASE_URL: baseUrl,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    CRON_SECRET: randomBytes(32).toString("hex"),
    RESEND_API_KEY: "XXX",
    RESEND_OPERATOR_EMAIL: "mail@example.com",
    WORKFLOW_TARGET_WORLD: "@workflow/world-postgres",
    WORKFLOW_POSTGRES_URL: databaseUrl,
    WORKFLOW_POSTGRES_WORKER_CONCURRENCY: "8",
    WORKFLOW_POSTGRES_MAX_POOL_SIZE: "10",
  };
  log(`starting ${image} on ${baseUrl}`);
  await docker([
    "run", "--detach", "--name", app, "--network", network, "--publish", `127.0.0.1:${port}:4000`,
    // A memory limit exercises the image's heap sizing from the container limit, as a compose file with mem_limit does.
    "--memory", "3g",
    ...Object.entries(environment).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    image,
  ]);
  const problem = await waitHealthy();
  if (!check("first start: the image's health check reports healthy", problem === null, problem ?? "")) return;
  await probe(baseUrl, "first start");
  const applied = await docker(["exec", database, "psql", "-U", "postgres", "-d", "customermates", "-tAc", "select count(*) from _prisma_migrations where finished_at is not null and rolled_back_at is null"]).catch((error) => error.message);
  check("every migration applied", Number(applied) === migrationCount(), `${applied} of ${migrationCount()}`);
  const user = await docker(["exec", app, "id", "-un"]).catch((error) => error.message);
  check("the app runs as the node user", user === "node", user);

  log("restarting the app on the migrated database");
  await docker(["restart", app]);
  const again = await waitHealthy();
  if (!check("restart: the image's health check reports healthy", again === null, again ?? "")) return;
  await probe(baseUrl, "restart");
}

let crashed = null;
try {
  await main();
} catch (error) {
  crashed = error;
  check("smoke test ran to the end", false, error.message.split("\n")[0]);
} finally {
  await run("docker", ["logs", app], { log: resolve(directory, "app.log") });
  await run("docker", ["rm", "--force", "--volumes", app, database]);
  await run("docker", ["network", "rm", network]);
  if (built && !options.keepImage) await run("docker", ["image", "rm", "--force", image]);
}

const ok = checks.length > 0 && checks.every((entry) => entry.ok) && !crashed;
writeFileSync(resolve(directory, "summary.json"), JSON.stringify({ runId, image, seconds: seconds(startedAt), ok, checks }, null, 2));
console.log(`\nImage smoke test ${ok ? "passed" : "FAILED"} in ${formatDuration(seconds(startedAt))} (${checks.filter((entry) => entry.ok).length} of ${checks.length} checks). App log: .runs/verify/${runId}/app.log`);
process.exit(ok ? 0 : 1);
