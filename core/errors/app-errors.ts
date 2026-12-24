import type { AppErrorCode } from "./app-error";

import { appErrorDetails, DEMO_MODE_MESSAGE } from "./app-error";

export { AppErrorCode, appErrorDetails, DEMO_MODE_MESSAGE } from "./app-error";
export { AuthError } from "./auth-error";
export { DemoModeError } from "./demo-mode-error";
export { ForbiddenError } from "./forbidden-error";
export { InvalidJsonBodyError } from "./invalid-json-body-error";

export function isExpectedError(err: unknown): boolean {
  if (appErrorDetails(err)) return true;

  const message = (err as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && message.startsWith(DEMO_MODE_MESSAGE);
}

const ERROR_CAUSE_DEPTH_LIMIT = 8;

function errorCause(error: unknown): unknown {
  if ((typeof error !== "object" && typeof error !== "function") || error === null) return undefined;

  try {
    return (error as { cause?: unknown }).cause;
  } catch {
    return undefined;
  }
}

function findInErrorCauseChain<T>(error: unknown, find: (candidate: unknown) => T | null): T | null {
  const seen = new Set<unknown>();
  let candidate = error;

  for (let depth = 0; depth <= ERROR_CAUSE_DEPTH_LIMIT; depth += 1) {
    if (seen.has(candidate)) return null;
    seen.add(candidate);

    const found = find(candidate);
    if (found !== null) return found;

    candidate = errorCause(candidate);
    if (candidate === undefined) return null;
  }

  return null;
}

export function appErrorDetailsInCauseChain(
  error: unknown,
): { code: AppErrorCode; message: string; statusCode: number } | null {
  return findInErrorCauseChain(error, appErrorDetails);
}

export function appErrorResponse(err: unknown): { message: string; statusCode: number } | null {
  const details = appErrorDetails(err);
  if (!details) return null;

  return { message: details.message, statusCode: details.statusCode };
}
