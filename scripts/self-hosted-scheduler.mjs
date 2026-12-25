// Calls the scheduled routes inside the self-hosted image, which the cloud calls from Vercel Cron:
// /api/cron/record-deliveries every five minutes (date automations, scheduled automations, retried deliveries) and
// /api/cron/lifecycle once a day from 03:00 UTC (notification digests, emptying expired Trash, pruning). Without a
// caller these never ran self-hosted. The Dockerfile starts it next to the app. It depends on nothing but Node.
// It is also the first to know that the app answers, so it writes the address to open into the log. With
// SELF_HOSTED_SCHEDULER=off, for operators who call the routes from their own scheduler, it does only that.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const DELIVERIES_EVERY_MS = 5 * 60 * 1000;
export const LIFECYCLE_FROM_UTC_HOUR = 3;
const READY_POLL_MS = 2 * 1000;
const CALL_TIMEOUT_MS = 6 * 60 * 1000;

/**
 * The end of the start log: Next prints only its address inside the container, which nobody can open from outside, and
 * a first try without a mail key has to know that the confirmation code stands in this log. The version is the one the
 * image build writes into package.json, the number a security advisory names. "XXX" is the placeholder that templates
 * before v1.7.1 shipped as the mail key.
 * @param {{ version: string, baseUrl?: string, mailKey?: string }} settings
 * @returns {string[]}
 */
export function readyLines({ version, baseUrl, mailKey }) {
  const address = (baseUrl?.trim() || "http://localhost:4000").replace(/\/+$/u, "");
  const lines = [
    `[customermates] ready: version ${version} at ${address}, new accounts register at ${address}/auth/signup`,
  ];
  if (["", "xxx"].includes((mailKey ?? "").trim().toLowerCase()))
    lines.push("[customermates] RESEND_API_KEY is not set: no email goes out, confirmation codes appear in this log");
  return lines;
}

/**
 * The routes one tick calls: record deliveries always, the lifecycle once per UTC day from its hour on.
 * @param {Date} now
 * @param {string} lifecycleDay the UTC day (YYYY-MM-DD) of the last lifecycle call, or ""
 * @returns {{ paths: string[], lifecycleDay: string }}
 */
export function dueCalls(now, lifecycleDay) {
  const day = now.toISOString().slice(0, 10);
  if (now.getUTCHours() >= LIFECYCLE_FROM_UTC_HOUR && day !== lifecycleDay) {
    return { paths: ["record-deliveries", "lifecycle"], lifecycleDay: day };
  }
  return { paths: ["record-deliveries"], lifecycleDay };
}

/**
 * @param {{ baseUrl: string, secret: string, fetch?: typeof fetch, log?: (line: string) => void }} options
 * @param {string} path
 * @returns {Promise<boolean>} whether the route answered with a success status
 */
export async function callRoute({ baseUrl, secret, fetch: request = fetch, log = console.log }, path) {
  try {
    const response = await request(`${baseUrl}/api/cron/${path}`, {
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (!response.ok || path === "lifecycle") log(`[scheduler] ${path} answered ${response.status}`);
    return response.ok;
  } catch (error) {
    log(`[scheduler] ${path} failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

async function waitUntilReady(baseUrl) {
  for (;;) {
    const ready = await fetch(`${baseUrl}/api/v1/openapi`, { signal: AbortSignal.timeout(5000) }).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
  }
}

async function main() {
  // The app always listens on 4000 in the image.
  const baseUrl = "http://127.0.0.1:4000";
  await waitUntilReady(baseUrl);
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const { BASE_URL: publicUrl, RESEND_API_KEY: mailKey } = process.env;
  for (const line of readyLines({ version, baseUrl: publicUrl, mailKey })) console.log(line);
  if (process.argv.includes("--ready-lines-only")) return;

  // Sent exactly as the app compares it (core/api/cron-authorization.ts).
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) {
    console.log("[scheduler] CRON_SECRET is not set, so scheduled jobs do not run.");
    return;
  }
  console.log("[scheduler] started: record deliveries every 5 minutes, lifecycle daily from 03:00 UTC");

  let lifecycleDay = "";
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const due = dueCalls(new Date(), lifecycleDay);
      lifecycleDay = due.lifecycleDay;
      for (const path of due.paths) await callRoute({ baseUrl, secret }, path);
    } finally {
      running = false;
    }
  };
  await tick();
  setInterval(tick, DELIVERIES_EVERY_MS);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => console.log(`[scheduler] stopped: ${error instanceof Error ? error.message : String(error)}`));
}
