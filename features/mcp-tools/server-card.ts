import { z } from "zod";

import type { McpTool } from "./mcp-tool";

import { mcpToolInputSchema } from "./mcp-workspace-argument";
import { MCP_GET_STARTED_PROMPT_INFO, MCP_SERVER_INFO, MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO } from "./server-metadata";

export function buildMcpServerCard(tools: readonly McpTool[], options: { description?: string } = {}) {
  return {
    serverInfo: MCP_SERVER_INFO,
    ...(options.description ? { description: options.description } : {}),
    authentication: { required: true, schemes: ["oauth2", "apiKey"] },
    tools: tools.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      execution: { taskSupport: "forbidden" },
      inputSchema: z.toJSONSchema(mcpToolInputSchema(tool), { target: "draft-07", io: "input" }),
      ...(tool.outputSchema
        ? { outputSchema: z.toJSONSchema(tool.outputSchema, { target: "draft-07", io: "output" }) }
        : {}),
      ...(tool.annotations ? { annotations: tool.annotations } : {}),
    })),
    resources: [],
    prompts: [MCP_GET_STARTED_PROMPT_INFO, MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO],
  };
}
