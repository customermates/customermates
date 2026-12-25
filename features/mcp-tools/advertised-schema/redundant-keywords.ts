import type { JsonSchema } from "../tool-definitions";

import { isJsonObject } from "@/core/utils/json-object";

import { SCHEMA_MAPS, VALUE_KEYWORDS } from "./schema-keywords";

const NO_NUL_PATTERN = "^[^\\u0000]*$";
const LENGTH_LIMIT_WORTH_ADVERTISING = 100_000;

function isRedundant(key: string, value: unknown, node: Record<string, unknown>): boolean {
  if (key === "pattern") return value === NO_NUL_PATTERN || typeof node.format === "string";
  if (key === "maxLength") return typeof value === "number" && value >= LENGTH_LIMIT_WORTH_ADVERTISING;
  if (key === "maximum") return value === Number.MAX_SAFE_INTEGER;
  if (key === "minimum") return value === Number.MIN_SAFE_INTEGER;
  return false;
}

function slimNode(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(slimNode);
  if (!isJsonObject(node)) return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key, value]) => !isRedundant(key, value, node))
      .map(([key, value]) => [
        key,
        VALUE_KEYWORDS.has(key) ? value : SCHEMA_MAPS.has(key) ? slimMap(value) : slimNode(value),
      ]),
  );
}

function slimMap(map: unknown): unknown {
  if (!isJsonObject(map)) return map;
  return Object.fromEntries(Object.entries(map).map(([name, schema]) => [name, slimNode(schema)]));
}

export function withoutRedundantKeywords(schema: JsonSchema): JsonSchema {
  return slimNode(schema) as JsonSchema;
}
