import type { JsonSchema } from "../tool-definitions";

export function withoutRedundantKeywords(schema: JsonSchema): JsonSchema {
  return schema;
}
