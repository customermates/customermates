import { hasBrand } from "./error-brand";

const APP_ERROR_BRAND = Symbol.for("customermates.appError");

export enum AppErrorCode {
  unauthenticated = "unauthenticated",
  inactiveUser = "inactiveUser",
  permissionDenied = "permissionDenied",
  demoMode = "demoMode",
  invalidJsonBody = "invalidJsonBody",
}

const APP_ERROR_STATUS: Record<AppErrorCode, 400 | 401 | 403> = {
  [AppErrorCode.unauthenticated]: 401,
  [AppErrorCode.inactiveUser]: 403,
  [AppErrorCode.permissionDenied]: 403,
  [AppErrorCode.demoMode]: 403,
  [AppErrorCode.invalidJsonBody]: 400,
};

export const DEMO_MODE_MESSAGE = "This action is not available in demo mode. Please sign in to access all features.";

export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: AppErrorCode,
  ) {
    super(message);
    this.name = this.constructor.name;
    (this as Record<symbol, unknown>)[APP_ERROR_BRAND] = true;
  }

  static [Symbol.hasInstance](value: unknown): value is AppError {
    return hasBrand(value, APP_ERROR_BRAND);
  }
}

function legacyAppErrorCode(err: { name?: unknown; message?: unknown; statusCode?: unknown }): AppErrorCode | null {
  if (err.name === "AuthError" || err.statusCode === 401) return AppErrorCode.unauthenticated;
  if (err.name === "DemoModeError" || err.message === DEMO_MODE_MESSAGE) return AppErrorCode.demoMode;
  if (err.name === "ForbiddenError" || err.statusCode === 403) return AppErrorCode.permissionDenied;
  return null;
}

export function appErrorDetails(err: unknown): { code: AppErrorCode; message: string; statusCode: number } | null {
  if (!(err instanceof AppError)) return null;

  const { code, message, statusCode } = err as {
    code?: unknown;
    message?: unknown;
    statusCode?: unknown;
  };
  if (typeof message !== "string" || typeof statusCode !== "number") return null;

  const stableCode = Object.values(AppErrorCode).includes(code as AppErrorCode)
    ? (code as AppErrorCode)
    : legacyAppErrorCode(err as { name?: unknown; message?: unknown; statusCode?: unknown });
  if (!stableCode) return null;

  const expectedStatus = APP_ERROR_STATUS[stableCode];
  if (statusCode !== expectedStatus) return null;

  return { code: stableCode, message, statusCode };
}
