import type { z } from "zod";
import type { $ZodRawIssue } from "zod/v4/core";

type Translate = (key: string, values?: Record<string, number>) => string;

const TYPED_KINDS = new Set<string>(["string", "number", "int", "bigint", "date"]);
const NUMBER_ORIGINS = new Set(["number", "int", "bigint"]);
const LIST_ORIGINS = new Set(["array", "set"]);

function isBlank(issue: $ZodRawIssue): boolean {
  const { input } = issue;
  if (issue.code === "invalid_type" && !TYPED_KINDS.has(issue.expected)) return false;
  if (input === "" || Number.isNaN(input)) return true;
  if (issue.code === "invalid_type") return input === undefined || input === null;
  return issue.code === "invalid_value" && input === null;
}

function limitText(issue: $ZodRawIssue, t: Translate): string | undefined {
  if (issue.code === "too_small") {
    const values = { minimum: Number(issue.minimum) };
    if (issue.origin === "string") return t("Common.limits.textTooShort", values);
    if (LIST_ORIGINS.has(issue.origin)) return t("Common.limits.listTooShort", values);
    if (!NUMBER_ORIGINS.has(issue.origin)) return undefined;
    return issue.inclusive ? t("Common.limits.numberTooSmall", values) : t("Common.limits.numberNotAbove", values);
  }
  if (issue.code === "too_big") {
    const values = { maximum: Number(issue.maximum) };
    if (issue.origin === "string") return t("Common.limits.textTooLong", values);
    if (LIST_ORIGINS.has(issue.origin)) return t("Common.limits.listTooLong", values);
    if (!NUMBER_ORIGINS.has(issue.origin)) return undefined;
    return issue.inclusive ? t("Common.limits.numberTooLarge", values) : t("Common.limits.numberNotBelow", values);
  }
  return undefined;
}

export function issueText(issue: $ZodRawIssue, t: Translate): string | undefined {
  if (issue.code === "invalid_format" && issue.format === "email") return t("Common.errors.invalidEmail");
  if (issue.code === "invalid_format" && issue.format === "url") return t("Common.errors.invalidUrl");
  if (isBlank(issue)) return t("Common.errors.mustNotBeBlank");
  if (issue.code === "invalid_type" && issue.expected === "int") return t("Common.limits.wholeNumber");
  return limitText(issue, t);
}

export function parseInWords<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  t: Translate,
): z.ZodSafeParseResult<z.output<Schema>> {
  return schema.safeParse(input, {
    error: (issue) => issueText(issue, t) ?? t("Common.errors.recordValueTypeMismatch"),
  });
}
