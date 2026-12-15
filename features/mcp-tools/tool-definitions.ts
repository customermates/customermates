import { z } from "zod";

import type { McpTool } from "./mcp-tool";

import { mcpToolInputSchema } from "./mcp-workspace-argument";
import { advertisedInputSchema, advertisedOutputSchema } from "./advertised-schema";

export type JsonSchema = Record<string, unknown>;

export type McpToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: Record<string, boolean>;
  execution: { taskSupport: "forbidden" };
  outputSchema?: JsonSchema;
};

export function mcpToolInputJsonSchema(tool: McpTool): JsonSchema {
  return z.toJSONSchema(mcpToolInputSchema(tool), { target: "draft-07", io: "input" }) as JsonSchema;
}

export function mcpToolOutputJsonSchema(tool: McpTool): JsonSchema | undefined {
  return tool.outputSchema
    ? (z.toJSONSchema(tool.outputSchema, { target: "draft-07", io: "output" }) as JsonSchema)
    : undefined;
}

const definitions = new WeakMap<McpTool, McpToolDefinition>();

export function mcpToolDefinition(tool: McpTool): McpToolDefinition {
  const cached = definitions.get(tool);
  if (cached) return cached;
  const rawOutputSchema = mcpToolOutputJsonSchema(tool);
  const outputSchema = rawOutputSchema ? advertisedOutputSchema(rawOutputSchema) : undefined;
  const definition: McpToolDefinition = {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: advertisedInputSchema(mcpToolInputJsonSchema(tool)),
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
    execution: { taskSupport: "forbidden" },
    ...(outputSchema ? { outputSchema } : {}),
  };
  definitions.set(tool, definition);
  return definition;
}

export function mcpToolDefinitions(tools: readonly McpTool[]): McpToolDefinition[] {
  return tools.map(mcpToolDefinition);
}
