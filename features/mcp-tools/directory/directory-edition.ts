import type { McpTool } from "../mcp-tool";
import type { AppMode } from "@/core/config/environment";

import {
  MCP_ALWAYS_ON_TOOLS,
  MCP_TOOL_GROUPS,
  mcpAlwaysOnToolsForAppMode,
  mcpToolGroupsForAppMode,
} from "../tool-registry";
import { connectMessagingAccountTool, sendChatMessageTool, sendEmailTool } from "../messaging.mcp-tools";
import { manageConnectedAccountsTool } from "../connected-account.mcp-tools";
import { manageWebhooksTool } from "../webhook.mcp-tools";
import { manageDataViewsTool } from "../data-view.mcp-tools";
import { manageRoutinesTool } from "../routine.mcp-tools";
import { manageRulesTool } from "../rule.mcp-tools";
import { scheduleMeetingTool } from "../calendar-write.mcp-tools";
import { manageTeamTool } from "../admin.mcp-tools";
import {
  createWorkspaceTool,
  directoryCreateWorkspaceTool,
  directoryListWorkspacesTool,
  listWorkspacesTool,
} from "../account-workspace.mcp-tools";
import { directoryWorkspaceContextTool, getWorkspaceContextTool } from "../workspace.mcp-tools";
import {
  directoryConnectMessagingAccountTool,
  directoryManageConnectedAccountsTool,
  directoryManageDataViewsTool,
  directoryManageRoutinesTool,
  directoryManageRulesTool,
  directoryManageTeamTool,
  directoryManageWebhooksTool,
  directoryScheduleMeetingTool,
  directorySendEmailTool,
} from "./directory-tools";

export const DIRECTORY_EXCLUDED_TOOL_GROUPS = ["social"] as const;

export const DIRECTORY_EXCLUDED_TOOLS: readonly McpTool[] = [sendChatMessageTool];

const DIRECTORY_REPLACEMENTS = new Map<McpTool, McpTool>([
  [sendEmailTool, directorySendEmailTool],
  [connectMessagingAccountTool, directoryConnectMessagingAccountTool],
  [manageConnectedAccountsTool, directoryManageConnectedAccountsTool],
  [manageWebhooksTool, directoryManageWebhooksTool],
  [manageDataViewsTool, directoryManageDataViewsTool],
  [manageRoutinesTool, directoryManageRoutinesTool],
  [manageRulesTool, directoryManageRulesTool],
  [scheduleMeetingTool, directoryScheduleMeetingTool],
  [manageTeamTool, directoryManageTeamTool],
  [listWorkspacesTool, directoryListWorkspacesTool],
  [createWorkspaceTool, directoryCreateWorkspaceTool],
  [getWorkspaceContextTool, directoryWorkspaceContextTool],
]);

function directoryTool(tool: McpTool): McpTool {
  return DIRECTORY_REPLACEMENTS.get(tool) ?? tool;
}

function directoryGroups(groups: Record<string, McpTool[]>): Record<string, McpTool[]> {
  return Object.fromEntries(
    Object.entries(groups)
      .filter(([key]) => !(DIRECTORY_EXCLUDED_TOOL_GROUPS as readonly string[]).includes(key))
      .map(([key, tools]) => [
        key,
        tools.filter((tool) => !DIRECTORY_EXCLUDED_TOOLS.includes(tool)).map(directoryTool),
      ]),
  );
}

export const DIRECTORY_MCP_TOOL_GROUPS: Record<string, McpTool[]> = directoryGroups(MCP_TOOL_GROUPS);

export function directoryMcpToolGroupsForAppMode(appMode: AppMode): Record<string, McpTool[]> {
  return directoryGroups(mcpToolGroupsForAppMode(appMode));
}

export function directoryMcpAlwaysOnToolsForAppMode(appMode: AppMode): McpTool[] {
  return mcpAlwaysOnToolsForAppMode(appMode).map(directoryTool);
}

export const DIRECTORY_MCP_TOOLSET_KEYS = Object.keys(DIRECTORY_MCP_TOOL_GROUPS);

export const ALL_DIRECTORY_MCP_TOOLS: McpTool[] = [
  ...Object.values(DIRECTORY_MCP_TOOL_GROUPS).flat(),
  ...MCP_ALWAYS_ON_TOOLS.map(directoryTool),
];
