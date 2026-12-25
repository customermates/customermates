import Decimal from "decimal.js";

import type { CalculatedValue, RecordScalar } from "./record-model.schema";

import { canonicalRecordJson } from "./record-json";

function comparableScalar(value: RecordScalar | null): unknown {
  if (value?.kind === "decimal") return { ...value, value: new Decimal(value.value).toFixed() };
  if (value?.kind === "richText") return { kind: value.kind, document: JSON.parse(value.documentJson) as unknown };
  return value;
}

export function sameRecordScalar(left: RecordScalar | null, right: RecordScalar | null): boolean {
  return canonicalRecordJson(comparableScalar(left)) === canonicalRecordJson(comparableScalar(right));
}

export function sameRecordResult(left: CalculatedValue, right: CalculatedValue): boolean {
  if (left.state === "value" && right.state === "value") return sameRecordScalar(left.value, right.value);
  return canonicalRecordJson(left) === canonicalRecordJson(right);
}
