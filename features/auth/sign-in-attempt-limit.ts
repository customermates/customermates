export const SIGN_IN_FAILURES_PER_WINDOW = 10;

export const SIGN_IN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

export const SIGN_IN_EMAIL_PATH = "/sign-in/email";

export const SIGN_IN_RATE_LIMITED_CODE = "SIGN_IN_RATE_LIMITED";

export const SIGN_IN_FAILED_CODE = "INVALID_EMAIL_OR_PASSWORD";

export const PASSWORD_RESET_REQUESTS_PER_HOUR = 5;

export const PASSWORD_RESET_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export const PASSWORD_RESET_REQUEST_PATH = "/request-password-reset";

export const PASSWORD_RESET_RATE_LIMITED_CODE = "PASSWORD_RESET_RATE_LIMITED";

export function signInFailureIdentifier(email: string): string {
  return `sign-in-failed:${email.trim().toLowerCase()}`;
}

export function passwordResetRequestedIdentifier(email: string): string {
  return `password-reset-requested:${email.trim().toLowerCase()}`;
}

export function signInEmailFromBody(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const { email } = body as { email?: unknown };
  return typeof email === "string" && email.trim() ? email : null;
}

export function failureCodeOf(returned: unknown): string | null {
  if (!returned || typeof returned !== "object") return null;
  const { body } = returned as { body?: { code?: unknown } };
  return typeof body?.code === "string" ? body.code : null;
}
