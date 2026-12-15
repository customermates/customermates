export const SCHEMA_MAPS = new Set(["properties", "definitions", "$defs", "patternProperties"]);
export const SCHEMA_LISTS = new Set(["anyOf", "oneOf", "allOf", "prefixItems"]);
export const SCHEMA_VALUES = new Set([
  "items",
  "additionalProperties",
  "not",
  "propertyNames",
  "contains",
  "if",
  "then",
  "else",
]);
export const VALUE_KEYWORDS = new Set(["enum", "const", "default", "examples"]);
export const DEFINITIONS = "definitions";

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
