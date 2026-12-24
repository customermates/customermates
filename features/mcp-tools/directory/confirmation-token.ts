import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { MINUTE_MS } from "@/core/utils/date";

export const CONFIRMATION_TOKEN_TTL_MS = 15 * MINUTE_MS;

export type ConfirmationSubject = {
  tool: string;
  userId: string;
  companyId: string;
  args: Record<string, unknown>;
};

export type ConfirmationCheck = "valid" | "expired" | "mismatch" | "malformed";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]) => [key, canonical(entry)]),
  );
}

function signature(secret: string, subject: ConfirmationSubject, expiresAt: number): string {
  const payload = JSON.stringify(
    canonical({
      v: 1,
      tool: subject.tool,
      userId: subject.userId,
      companyId: subject.companyId,
      args: subject.args,
      expiresAt,
    }),
  );
  return createHmac("sha256", `mcp-directory-confirmation:${secret}`).update(payload).digest("base64url");
}

export function issueConfirmationToken(
  secret: string,
  subject: ConfirmationSubject,
  now: number = Date.now(),
): { token: string; expiresAt: Date } {
  const expiresAt = now + CONFIRMATION_TOKEN_TTL_MS;
  return {
    token: `${expiresAt.toString(36)}.${signature(secret, subject, expiresAt)}`,
    expiresAt: new Date(expiresAt),
  };
}

export function confirmationTokenExpiresAt(token: string): Date | null {
  const expiresAt = Number.parseInt(token.split(".")[0] ?? "", 36);
  return Number.isSafeInteger(expiresAt) ? new Date(expiresAt) : null;
}

export function confirmationTokenId(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

export function checkConfirmationToken(
  secret: string,
  subject: ConfirmationSubject,
  token: string,
  now: number = Date.now(),
): ConfirmationCheck {
  const [encodedExpiry, provided, ...rest] = token.split(".");
  if (!encodedExpiry || !provided || rest.length > 0) return "malformed";
  const expiresAt = Number.parseInt(encodedExpiry, 36);
  if (!Number.isSafeInteger(expiresAt) || expiresAt.toString(36) !== encodedExpiry) return "malformed";
  const expected = new TextEncoder().encode(signature(secret, subject, expiresAt));
  const actual = new TextEncoder().encode(provided);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return "mismatch";
  return expiresAt < now ? "expired" : "valid";
}
