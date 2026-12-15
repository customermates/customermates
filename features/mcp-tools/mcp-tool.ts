import { z } from "zod";
import * as ErrorReporter from "@/core/observability/server";
import { getTranslations } from "next-intl/server";

import { AppErrorCode, appErrorDetailsInCauseChain } from "@/core/errors/app-errors";
import { prismaClientError } from "@/core/errors/prisma-client-error";
import {
  createZodError,
  interactorFailureKind,
  serializeInteractorFailure,
  type InteractorFailureKind,
  type SerializedInteractorFailure,
} from "@/core/validation/validation.utils";
import { CustomErrorCode } from "@/core/validation/validation.types";

import {
  MARKER_IN_INPUT_MESSAGE,
  markerTokenPath,
  neutraliseForgedMarkers,
  withoutForgedMarkers,
} from "@/core/validation/untrusted-markers";

export const VALIDATION_ERROR_PREFIX = "Validation error:";

export function validationError(error: z.ZodError): string {
  return `${VALIDATION_ERROR_PREFIX} ${z.prettifyError(error)}`;
}

export function mcpFailureText(error: z.ZodError, kind: InteractorFailureKind = interactorFailureKind(error)): string {
  return kind === "validation" ? validationError(error) : z.prettifyError(error);
}

export type McpToolFailureResult = {
  text: string;
  failure: SerializedInteractorFailure;
};

export type McpToolResult =
  | string
  | McpToolFailureResult
  | { text: string; structuredContent: Record<string, unknown> };

export function mcpToolResultText(result: McpToolResult): string {
  return typeof result === "string" ? result : result.text;
}

export type McpTool = {
  name: string;
  title: string;
  description: string;
  annotations?: Record<string, boolean>;
  scope?: "account";
  acceptsMarkedRecordText?: true;
  inputSchema: z.ZodType;
  outputSchema?: z.ZodType;
  execute: (...args: never[]) => Promise<McpToolResult> | McpToolResult;
};

export const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const DESTRUCTIVE = { ...WRITE, destructiveHint: true };
export const OUTWARD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

export type McpToolExecutionResult =
  | {
      ok: true;
      result: string;
      structuredContent?: Record<string, unknown>;
    }
  | {
      ok: false;
      result: string;
      failure: SerializedInteractorFailure;
    };

export function mcpInteractorFailure(
  error: z.ZodError,
  kind: InteractorFailureKind = interactorFailureKind(error),
  text = mcpFailureText(error, kind),
): McpToolFailureResult {
  return {
    text,
    failure: serializeInteractorFailure(error, kind),
  };
}

export function mcpValidationFailure(error: z.ZodError): McpToolFailureResult {
  return mcpInteractorFailure(error, "validation");
}

function legacyValidationFailure(text: string): McpToolExecutionResult {
  return {
    ok: false,
    result: text,
    failure: {
      kind: "validation",
      issues: [
        {
          code: "custom",
          path: [],
          message: text.slice(VALIDATION_ERROR_PREFIX.length).trim() || "The input is invalid.",
        },
      ],
    },
  };
}

const APP_ERROR_CUSTOM_CODES: Record<AppErrorCode, CustomErrorCode> = {
  [AppErrorCode.unauthenticated]: CustomErrorCode.notAuthenticated,
  [AppErrorCode.inactiveUser]: CustomErrorCode.userInactive,
  [AppErrorCode.permissionDenied]: CustomErrorCode.permissionDenied,
  [AppErrorCode.demoMode]: CustomErrorCode.demoMode,
  [AppErrorCode.invalidJsonBody]: CustomErrorCode.invalidJsonBody,
};

const APP_ERROR_KINDS: Record<AppErrorCode, InteractorFailureKind> = {
  [AppErrorCode.unauthenticated]: "authentication",
  [AppErrorCode.inactiveUser]: "authorization",
  [AppErrorCode.permissionDenied]: "authorization",
  [AppErrorCode.demoMode]: "authorization",
  [AppErrorCode.invalidJsonBody]: "validation",
};

export async function expectedMcpToolFailure(error: unknown): Promise<McpToolExecutionResult | null> {
  const appError = appErrorDetailsInCauseChain(error);
  if (appError) {
    const customCode = APP_ERROR_CUSTOM_CODES[appError.code];
    const t = await getTranslations("Common.errors");
    const message = t.raw(customCode) as string;
    const failure = mcpInteractorFailure(
      createZodError(message, [], { error: customCode }),
      APP_ERROR_KINDS[appError.code],
      message,
    );
    return { ok: false, result: failure.text, failure: failure.failure };
  }

  const prismaError = prismaClientError(error);
  if (!prismaError) return null;
  const failure = mcpInteractorFailure(createZodError(prismaError.message), prismaError.kind, prismaError.message);
  return { ok: false, result: failure.text, failure: failure.failure };
}

function conformingStructuredContent(
  tool: McpTool,
  structuredContent: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!structuredContent || !tool.outputSchema) return structuredContent;
  const parsed = tool.outputSchema.safeParse(structuredContent);
  if (!parsed.success) {
    ErrorReporter.captureException(
      new Error(`The ${tool.name} structured content does not match its declared output schema.`, {
        cause: parsed.error,
      }),
      { tags: { kind: "mcp-output-schema-mismatch", tool: tool.name } },
    );
  }
  return structuredContent;
}

function markerInputRefusal(tool: McpTool, args: unknown[]): McpToolExecutionResult | null {
  if (tool.annotations?.readOnlyHint === true || tool.acceptsMarkedRecordText) return null;
  const path = markerTokenPath(args);
  if (!path) return null;
  const { failure } = mcpValidationFailure(
    createZodError(MARKER_IN_INPUT_MESSAGE, path.slice(1), { error: CustomErrorCode.untrustedMarkerInInput }),
  );
  return { ok: false, result: `${VALIDATION_ERROR_PREFIX} ${MARKER_IN_INPUT_MESSAGE}`, failure };
}

export async function executeMcpTool(tool: McpTool, args: unknown[]): Promise<McpToolExecutionResult> {
  const refusal = markerInputRefusal(tool, args);
  if (refusal) return refusal;
  try {
    const raw = await (tool.execute as (...values: unknown[]) => Promise<McpToolResult> | McpToolResult)(...args);
    if (typeof raw === "string") {
      const text = neutraliseForgedMarkers(raw);
      return text.startsWith(VALIDATION_ERROR_PREFIX) ? legacyValidationFailure(text) : { ok: true, result: text };
    }

    if ("failure" in raw) return { ok: false, result: neutraliseForgedMarkers(raw.text), failure: raw.failure };
    return {
      ok: true,
      result: neutraliseForgedMarkers(raw.text),
      structuredContent: conformingStructuredContent(tool, withoutForgedMarkers(raw.structuredContent)),
    };
  } catch (error) {
    const expected = await expectedMcpToolFailure(error);
    if (expected) return expected;
    throw error;
  }
}
