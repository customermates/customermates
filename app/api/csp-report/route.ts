import { requestAddress } from "@/core/network/request-address";
import {
  CSP_REPORT_CONTENT_TYPES,
  CSP_REPORT_MAX_BYTES,
  cspViolationKey,
  cspViolations,
} from "@/core/observability/csp-violation-report";
import { logRuntimeEvent } from "@/core/utils/audit-log";
import { HOUR_MS, MINUTE_MS } from "@/core/utils/date";

export const runtime = "nodejs";

const ADMISSION_WINDOW_MS = MINUTE_MS;
const ADMISSIONS_PER_WINDOW = 30;
const REPEAT_WINDOW_MS = HOUR_MS;
const TRACKED_ENTRIES = 1_000;
const UNKNOWN_ADDRESS = "unknown";

const admissions = new Map<string, { until: number; count: number }>();
const logged = new Map<string, number>();

function noContent(): Response {
  return new Response(null, { status: 204 });
}

function admitted(address: string, now: number): boolean {
  for (const [key, admission] of admissions) if (admission.until <= now) admissions.delete(key);
  const admission = admissions.get(address);
  if (!admission) {
    if (admissions.size >= TRACKED_ENTRIES) return false;
    admissions.set(address, { until: now + ADMISSION_WINDOW_MS, count: 1 });
    return true;
  }
  if (admission.count >= ADMISSIONS_PER_WINDOW) return false;
  admission.count++;
  return true;
}

function firstSighting(key: string, now: number): boolean {
  for (const [entry, until] of logged) if (until <= now) logged.delete(entry);
  if (logged.has(key) || logged.size >= TRACKED_ENTRIES) return false;
  logged.set(key, now + REPEAT_WINDOW_MS);
  return true;
}

async function boundedBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? "0") > CSP_REPORT_MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > CSP_REPORT_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(chunk.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function POST(request: Request): Promise<Response> {
  const mediaType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!CSP_REPORT_CONTENT_TYPES.includes(mediaType)) return new Response(null, { status: 415 });

  const now = Date.now();
  if (!admitted(requestAddress(request) ?? UNKNOWN_ADDRESS, now)) return noContent();

  const body = await boundedBody(request);
  if (body === null) return noContent();

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return noContent();
  }

  for (const violation of cspViolations(payload)) {
    if (!firstSighting(cspViolationKey(violation), now)) continue;
    logRuntimeEvent({ level: "info", kind: "csp-report", at: new Date(now).toISOString(), ...violation });
  }
  return noContent();
}
