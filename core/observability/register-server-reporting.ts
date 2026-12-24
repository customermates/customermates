import type { Instrumentation } from "next";

import type { CaptureContext } from "./capture-context";

import { errorReportingEnabled } from "@/core/errors/reporting-provider";

import { currentErrorContext } from "./error-context";
import { installProcessErrorHandlers } from "./process-errors";
import * as reporter from "./server";

type FailedRequest = Parameters<Instrumentation.onRequestError>[1];

const REPORTS_FROM_BROWSERS = "/api/observability/errors";

export function registerProcessErrors(): void {
  if (errorReportingEnabled()) installProcessErrorHandlers(reporter, !process.env.VERCEL);
}

function headersOf(request: FailedRequest): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers))
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  return headers;
}

export async function reportRequestError(
  error: unknown,
  request: FailedRequest,
  resolveContext?: (headers: Headers, path: string) => Promise<CaptureContext>,
): Promise<void> {
  if (!errorReportingEnabled() || request.path.startsWith(REPORTS_FROM_BROWSERS)) return;

  const known = currentErrorContext(error);
  const context = known.user?.id || !resolveContext ? known : await resolveContext(headersOf(request), request.path);
  reporter.captureException(error, { ...context, path: request.path });
}
