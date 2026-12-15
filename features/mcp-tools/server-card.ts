import type { McpTool } from "./mcp-tool";

import { MCP_GET_STARTED_PROMPT_INFO, MCP_SERVER_INFO, MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO } from "./server-metadata";
import { mcpToolDefinitions } from "./tool-definitions";

export function buildMcpServerCard(tools: readonly McpTool[], options: { description?: string } = {}) {
  return {
    serverInfo: MCP_SERVER_INFO,
    ...(options.description ? { description: options.description } : {}),
    authentication: { required: true, schemes: ["oauth2", "apiKey"] },
    tools: mcpToolDefinitions(tools),
    resources: [],
    prompts: [MCP_GET_STARTED_PROMPT_INFO, MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO],
  };
}
