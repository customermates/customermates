import type { JsonSchema } from "../tool-definitions";

import { isJsonObject } from "@/core/utils/json-object";

import { DEFINITIONS } from "./schema-keywords";

const MAX_REFERENCE_DEPTH = 20;

const jsonTypeOfValue = (value: unknown): string =>
  value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "object" ? "object" : typeof value;

function jsonTypes(node: unknown, root: Record<string, unknown>, depth = 0): string[] | undefined {
  if (!isJsonObject(node) || depth > MAX_REFERENCE_DEPTH) return undefined;
  if (typeof node.$ref === "string") {
    const prefix = `#/${DEFINITIONS}/`;
    const definitions = isJsonObject(root[DEFINITIONS]) ? root[DEFINITIONS] : {};
    const target = node.$ref.startsWith(prefix) ? definitions[node.$ref.slice(prefix.length)] : undefined;
    return jsonTypes(target, root, depth + 1);
  }
  if (typeof node.type === "string") return [node.type];
  if (Array.isArray(node.type)) return node.type.filter((type): type is string => typeof type === "string");
  if ("const" in node) return [jsonTypeOfValue(node.const)];
  if (Array.isArray(node.enum)) return [...new Set(node.enum.map(jsonTypeOfValue))];
  const branches = Array.isArray(node.anyOf) ? node.anyOf : Array.isArray(node.oneOf) ? node.oneOf : undefined;
  if (!branches) return undefined;
  const types = branches.map((branch) => jsonTypes(branch, root, depth + 1));
  if (types.some((branchTypes) => !branchTypes)) return undefined;
  return [...new Set(types.flatMap((branchTypes) => branchTypes ?? []))];
}

function shallowProperty(property: unknown, root: Record<string, unknown>): Record<string, unknown> {
  const types = jsonTypes(property, root);
  const description = isJsonObject(property) && typeof property.description === "string" ? property.description : "";
  return {
    ...(types?.length === 1 ? { type: types[0] } : {}),
    ...(types && types.length > 1 ? { anyOf: types.map((type) => ({ type })) } : {}),
    ...(description ? { description } : {}),
  };
}

export function shallowOutputSchema(schema: JsonSchema): JsonSchema {
  const properties = isJsonObject(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((name): name is string => typeof name === "string" && name in properties)
    : [];
  return {
    ...(typeof schema.$schema === "string" ? { $schema: schema.$schema } : {}),
    ...(typeof schema.description === "string" ? { description: schema.description } : {}),
    type: "object",
    properties: Object.fromEntries(
      Object.entries(properties).map(([name, property]) => [name, shallowProperty(property, schema)]),
    ),
    ...(required.length ? { required } : {}),
  };
}
