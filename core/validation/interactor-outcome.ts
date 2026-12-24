import type { $ZodIssue } from "zod/v4/core";

import { z } from "zod";

import { FAILURE_KIND_BY_CODE, RETRYABLE_FAILURE_CODES, SerializedIssueParamsSchema } from "./failure-kinds";
import { CustomErrorCode } from "./validation.types";

export type InteractorFailure = { ok: false; error: z.ZodError };

export type InteractorOutcome<T> = { ok: true; data: T } | InteractorFailure;

export type InteractorResult<T> = Promise<InteractorOutcome<T>>;

export type Validated<T> = InteractorResult<T>;

export function isInteractorFailure(value: unknown): value is InteractorFailure {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      (value as { ok?: unknown }).ok === false &&
      (value as { error?: unknown }).error instanceof z.ZodError,
  );
}

export async function unwrapValidated<T>(result: Validated<T>): Promise<T> {
  const resolved = await result;
  if (!resolved.ok) throw resolved.error;
  return resolved.data;
}

export function createZodError<T = unknown>(
  message: string,
  path: (string | number)[] = [],
  params?: Record<string, unknown>,
): z.ZodError<T> {
  return new z.ZodError([{ code: "custom", path, message, params }]) as z.ZodError<T>;
}

export const InteractorFailureKindSchema = z.enum([
  "validation",
  "authentication",
  "authorization",
  "not_found",
  "conflict",
  "rate_limit",
  "unavailable",
]);

export type InteractorFailureKind = z.infer<typeof InteractorFailureKindSchema>;

const KIND_PRECEDENCE: readonly InteractorFailureKind[] = [
  "authentication",
  "authorization",
  "not_found",
  "conflict",
  "rate_limit",
  "unavailable",
];

const STATUS_BY_KIND: Record<InteractorFailureKind, number> = {
  validation: 400,
  authentication: 401,
  authorization: 403,
  not_found: 404,
  conflict: 409,
  rate_limit: 429,
  unavailable: 422,
};

function issueCustomCode(issue: $ZodIssue): CustomErrorCode | null {
  const candidate = issue.code === "custom" ? issue.params?.error : undefined;
  return typeof candidate === "string" && Object.values(CustomErrorCode).includes(candidate as CustomErrorCode)
    ? (candidate as CustomErrorCode)
    : null;
}

function issueStampedKind(issue: $ZodIssue): InteractorFailureKind | null {
  const candidate = issue.code === "custom" ? issue.params?.kind : undefined;
  const parsed = InteractorFailureKindSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function interactorFailureCodes(error: z.ZodError): CustomErrorCode[] {
  return error.issues.map(issueCustomCode).filter((code): code is CustomErrorCode => Boolean(code));
}

export function isRetryableFailure(error: z.ZodError): boolean {
  const codes = interactorFailureCodes(error);
  return codes.length > 0 && codes.every((code) => RETRYABLE_FAILURE_CODES.has(code));
}

export function interactorFailureKind(error: z.ZodError): InteractorFailureKind {
  for (const issue of error.issues) {
    const stamped = issueStampedKind(issue);
    if (stamped) return stamped;
  }

  const kinds = new Set(interactorFailureCodes(error).map((code) => FAILURE_KIND_BY_CODE[code]));
  return KIND_PRECEDENCE.find((kind) => kinds.has(kind)) ?? "validation";
}

export function interactorFailureStatus(error: z.ZodError): number {
  return STATUS_BY_KIND[interactorFailureKind(error)];
}

const SerializedInteractorIssueSchema = z.object({
  code: z.string(),
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
  customCode: z.enum(CustomErrorCode).optional(),
  ...SerializedIssueParamsSchema.shape,
});

export const SerializedInteractorFailureSchema = z.object({
  kind: InteractorFailureKindSchema,
  issues: z.array(SerializedInteractorIssueSchema).min(1),
  retryable: z.boolean().optional(),
});

export type SerializedInteractorFailure = z.infer<typeof SerializedInteractorFailureSchema>;

function serializableIssuePath(path: PropertyKey[]): Array<string | number> {
  return path.map((part) => (typeof part === "symbol" ? (part.description ?? "symbol") : part));
}

export function serializeInteractorFailure(
  error: z.ZodError,
  kind: InteractorFailureKind = interactorFailureKind(error),
): SerializedInteractorFailure {
  return {
    kind,
    ...(isRetryableFailure(error) ? { retryable: true } : {}),
    issues: error.issues.map((issue) => {
      const customCode = issueCustomCode(issue);
      const params = SerializedIssueParamsSchema.safeParse(issue.code === "custom" ? issue.params : undefined);

      return {
        code: issue.code,
        path: serializableIssuePath(issue.path),
        message: issue.message,
        ...(customCode ? { customCode } : {}),
        ...(params.success ? params.data : {}),
      };
    }),
  };
}
