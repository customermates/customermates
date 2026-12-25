import { isJsonObject } from "@/core/utils/json-object";

const TOOL_ERROR_OUTPUT_TYPES: ReadonlySet<unknown> = new Set(["error-text", "error-json"]);

export function isAgentToolErrorOutput(output: unknown): boolean {
  return isJsonObject(output) && TOOL_ERROR_OUTPUT_TYPES.has(output.type);
}

export function unwrapToolOutput(output: unknown): unknown {
  return isJsonObject(output) && "value" in output && !isAgentToolErrorOutput(output) ? output.value : output;
}
