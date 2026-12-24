import type { $ZodErrorMap, $ZodIssue, $ZodRawIssue, ParseContext } from "zod/v4/core";

import { issueText } from "./issue-text";
import { CustomErrorCode } from "./validation.types";

export type MessageReader = {
  (key: string, values?: Record<string, number>): string;
  raw: (key: string) => unknown;
};

export function createErrorHandler(errors: Record<string, string>): (issue: $ZodRawIssue) => string | undefined {
  return (issue: $ZodRawIssue) => {
    if (issue.code !== "custom") return undefined;

    const error = issue.params?.error as CustomErrorCode;

    if (!error || typeof error !== "string")
      throw new Error(`Custom validation error must define 'error' param with a CustomErrorCode`);

    if (!Object.values(CustomErrorCode).includes(error))
      throw new Error(`Unknown validation error code: ${error}. Add it to CustomErrorCode enum in validation.types.ts`);

    if (!errors[error]) throw new Error("Custom error translations are missing from the request parse context.");

    let message = errors[error];

    if (issue.params) {
      for (const [key, value] of Object.entries(issue.params)) {
        if (key === "error") continue;

        let param: string;
        if (Array.isArray(value)) param = value.length > 0 ? value.join(", ") : "";
        else if (value != null) param = String(value);
        else param = "";

        message = message.replaceAll(`{${key}}`, param);
      }
    }

    return message;
  };
}

function lazyErrorMessages(t: MessageReader): Record<string, string> {
  const resolved = new Map<string, string>();

  return new Proxy<Record<string, string>>(
    {},
    {
      get: (_, code) => {
        if (typeof code !== "string") return undefined;
        if (!resolved.has(code)) resolved.set(code, t.raw(`Common.errors.${code}`) as string);
        return resolved.get(code);
      },
    },
  );
}

export function zodParseContext(t: MessageReader, otherText?: $ZodErrorMap): ParseContext<$ZodIssue> {
  const customError = createErrorHandler(lazyErrorMessages(t));

  return { error: (issue) => customError(issue) ?? issueText(issue, t) ?? otherText?.(issue) };
}
