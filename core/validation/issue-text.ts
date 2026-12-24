import type { $ZodRawIssue } from "zod/v4/core";

export type Translate = (key: string, values?: Record<string, number>) => string;

type Issue<Code extends $ZodRawIssue["code"]> = Extract<$ZodRawIssue, { code: Code }>;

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

function tooSmallText({ origin, minimum, inclusive, exact }: Issue<"too_small">, t: Translate): string | undefined {
  const min = Number(minimum);
  if (origin === "string")
    return exact ? t("Validation.textLength", { length: min }) : t("Validation.textTooShort", { min });
  if (LIST_ORIGINS.has(origin)) return t("Validation.tooFewEntries", { min });
  if (!NUMBER_ORIGINS.has(origin)) return undefined;
  return inclusive ? t("Validation.numberTooSmall", { min }) : t("Validation.numberNotAbove", { min });
}

function tooBigText({ origin, maximum, inclusive, exact }: Issue<"too_big">, t: Translate): string | undefined {
  const max = Number(maximum);
  if (origin === "string")
    return exact ? t("Validation.textLength", { length: max }) : t("Validation.textTooLong", { max });
  if (LIST_ORIGINS.has(origin)) return t("Validation.tooManyEntries", { max });
  if (!NUMBER_ORIGINS.has(origin)) return undefined;
  return inclusive ? t("Validation.numberTooLarge", { max }) : t("Validation.numberNotBelow", { max });
}

export function issueText(issue: $ZodRawIssue, t: Translate): string | undefined {
  if (issue.code === "invalid_format" && issue.format === "email") return t("Common.errors.invalidEmail");
  if (issue.code === "invalid_format" && issue.format === "url") return t("Common.errors.invalidUrl");
  if (isBlank(issue)) return t("Common.errors.mustNotBeBlank");
  if (issue.code === "invalid_type" && issue.expected === "int") return t("Validation.wholeNumberExpected");
  if (issue.code === "too_small") return tooSmallText(issue, t);
  if (issue.code === "too_big") return tooBigText(issue, t);
  return undefined;
}
