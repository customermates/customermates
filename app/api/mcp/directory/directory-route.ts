import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpTool } from "@/features/mcp-tools/mcp-tool";

import {
  directoryMcpAlwaysOnToolsForAppMode,
  directoryMcpToolGroupsForAppMode,
} from "@/features/mcp-tools/directory/directory-edition";
import { MCP_DIRECTORY_ENDPOINT_PATH, mcpDirectoryProtectedResourceMetadataUrl } from "@/features/auth/mcp-resource";
import { registerTemplateMcpFeatures } from "@/features/mcp-tools/templates.mcp-resources";
import { registerWikiMcpResources } from "@/features/mcp-tools/wiki.mcp-resources";
import { env } from "@/env";

import { createMcpRoute } from "@/app/api/v1/mcp/mcp-route-utils";

function registerFeatures(server: McpServer, tools: McpTool[], signedIn: boolean) {
  registerWikiMcpResources(server);
  registerTemplateMcpFeatures(server, tools, signedIn);
}

export const directoryMcpRoute = createMcpRoute(
  directoryMcpToolGroupsForAppMode(env.APP_MODE),
  directoryMcpAlwaysOnToolsForAppMode(env.APP_MODE),
  MCP_DIRECTORY_ENDPOINT_PATH,
  registerFeatures,
  [],
  { edition: "directory", resourceMetadataUrl: mcpDirectoryProtectedResourceMetadataUrl },
);
