import type { RecordValueType } from "./record-model.schema";

import { isJsonObject } from "@/core/utils/json-object";

const RETIRED_VALUE_TYPES = new Map<string, RecordValueType>([
  ["phone", "text"],
  ["email", "text"],
]);

function readableField(field: unknown): unknown {
  if (!isJsonObject(field) || typeof field.valueType !== "string") return field;
  const valueType = RETIRED_VALUE_TYPES.get(field.valueType);
  return valueType ? { ...field, valueType } : field;
}

export function historicalRecordModel(snapshot: unknown): unknown {
  return isJsonObject(snapshot) && Array.isArray(snapshot.fields)
    ? { ...snapshot, fields: snapshot.fields.map(readableField) }
    : snapshot;
}

export function historicalRevisionChange(change: unknown): unknown {
  if (!isJsonObject(change) || !isJsonObject(change.configuration) || !Array.isArray(change.configuration.operations))
    return change;
  return {
    ...change,
    configuration: {
      ...change.configuration,
      operations: change.configuration.operations.map((operation) =>
        isJsonObject(operation) && operation.operation === "putField"
          ? { ...operation, field: readableField(operation.field) }
          : operation,
      ),
    },
  };
}
