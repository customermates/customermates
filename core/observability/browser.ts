import { errorDigest } from "@/core/errors/error-digest";
import { errorReportingEnabled } from "@/core/errors/reporting-provider";
import { isReportableError } from "@/core/errors/reportable-error";
import { MINUTE_MS } from "@/core/utils/date";

import { errorReport } from "./error-report";
import { createErrorQueue } from "./error-queue";
import type { CaptureContext } from "./capture-context";
import type { ErrorReport } from "./error-report";

const reported = new WeakSet<object>();
const queue = createErrorQueue(publishBrowserError, MINUTE_MS);

export async function publishBrowserError(report: ErrorReport): Promise<void> {
  const response = await fetch("/api/observability/errors", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(report),
    credentials: "same-origin",
    keepalive: true,
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Error report was not accepted");
}

export function captureException(error: unknown, context: CaptureContext = {}): void {
  if (!errorReportingEnabled() || !isReportableError(error) || errorDigest(error)) return;
  if (process.env.NODE_ENV !== "production") return;
  if (error && typeof error === "object") {
    if (reported.has(error)) return;
    reported.add(error);
  }
  const report = errorReport(error, "browser", {
    ...context,
    path: typeof window !== "undefined" ? window.location.pathname : undefined,
  });
  if (report) void queue.send(report).catch(() => undefined);
}

export const flush = (timeout?: number) => queue.flush(timeout);
