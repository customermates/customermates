import Decimal from "decimal.js";

import type { CalculatedValue, RecordField, RecordScalar } from "./record-model.schema";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { unwindFailure } from "@/core/validation/failure-unwind";
import { validateRichTextDocument } from "@/core/validation/rich-text-document";
import { recordValueIssue, recordValueIssueValues } from "./record-model-validation";
import { canonicalRecordJson } from "./record-json";

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/u;
const UTC_MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.0+)?)?Z$/u;

function calendarDay(value: string): string | null {
  if (CALENDAR_DAY.test(value)) return value;
  return UTC_MIDNIGHT.exec(value)?.[1] ?? null;
}

export function normalizeRecordScalar(
  input: RecordScalar | null,
  field: RecordField,
  path: Array<string | number> = [],
): RecordScalar | null {
  const required = () => {
    throw unwindFailure(CustomErrorCode.recordValueRequired, "validation", path, {
      field: field.label,
    });
  };
  if (!input) {
    if (field.required) required();
    return null;
  }
  const issue = recordValueIssue(input, field);
  if (issue) throw unwindFailure(issue, "validation", path, recordValueIssueValues(issue, input, field));
  if (field.required && input.kind === "text" && !input.value.trim()) required();
  if (input.kind === "date" && field.valueType === "date") {
    const day = calendarDay(input.value);
    if (!day) throw unwindFailure(CustomErrorCode.recordDateInvalid, "validation", path);
    return { kind: "date", value: day };
  }
  if (input.kind === "richText") {
    const document = validateRichTextDocument(input.documentJson);
    if (!document) throw unwindFailure(CustomErrorCode.notesInvalidFormat, "validation", path);
    return { kind: "richText", documentJson: JSON.stringify(document) };
  }
  return input;
}

function comparableResult(result: CalculatedValue): unknown {
  if (result.state !== "value") return result;
  const value = result.value;
  if (value.kind === "decimal") return { ...value, value: new Decimal(value.value).toFixed() };
  if (value.kind === "richText") {
    return {
      kind: value.kind,
      document: JSON.parse(value.documentJson) as unknown,
    };
  }
  return value;
}

export function sameRecordResult(left: CalculatedValue, right: CalculatedValue): boolean {
  return canonicalRecordJson(comparableResult(left)) === canonicalRecordJson(comparableResult(right));
}
