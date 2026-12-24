import type { $ZodErrorMap, $ZodIssue, $ZodRawIssue, ParseContext } from "zod/v4/core";

import { fillPlaceholders } from "./fill-placeholders";
import { issueText } from "./issue-text";
import { CustomErrorCode } from "./validation.types";

export type MessageReader = {
  (key: string, values?: Record<string, number>): string;
  raw: (key: string) => unknown;
};

const KNOWN_CODES = new Set<unknown>(Object.values(CustomErrorCode));

function codeText({ params }: Extract<$ZodRawIssue, { code: "custom" }>, t: MessageReader): string {
  const { error: code, ...values } = params ?? {};
  if (!KNOWN_CODES.has(code)) throw new Error(`A custom issue names no CustomErrorCode in params.error: ${code}`);

  const text = t.raw(`Common.errors.${code}`);
  if (typeof text !== "string" || !text) throw new Error(`The error code ${code} has no text in Common.errors`);

  return fillPlaceholders(text, values);
}

export function zodParseContext(t: MessageReader, otherText?: $ZodErrorMap): ParseContext<$ZodIssue> {
  return {
    error: (issue) => (issue.code === "custom" ? codeText(issue, t) : (issueText(issue, t) ?? otherText?.(issue))),
  };
}
