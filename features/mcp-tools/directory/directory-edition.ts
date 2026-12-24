import type { McpTool } from "../mcp-tool";
import type { AppMode } from "@/core/config/environment";

import {
  MCP_ALWAYS_ON_TOOLS,
  MCP_TOOL_GROUPS,
  mcpAlwaysOnToolsForAppMode,
  mcpToolGroupsForAppMode,
} from "../tool-registry";
import {
  connectMessagingAccountTool,
  manageConversationRecordsTool,
  moveEmailThreadTool,
  saveMessageDraftTool,
  sendChatMessageTool,
  sendEmailTool,
  updateMessagingThreadTool,
} from "../messaging.mcp-tools";
import { manageConnectedAccountsTool, SHARING_PLAN_DESCRIPTION } from "../connected-account.mcp-tools";
import { FORM_PLAN_DESCRIPTION, manageFormsTool } from "../form.mcp-tools";
import { manageRecordDetailLayoutTool, resumeRecordOperationTool } from "../record-model.mcp-tools";
import { manageWebhooksTool } from "../webhook.mcp-tools";
import { manageDataViewsTool } from "../data-view.mcp-tools";
import { manageRoutinesTool } from "../routine.mcp-tools";
import { manageRulesTool } from "../rule.mcp-tools";
import { manageTrashTool } from "../trash.mcp-tools";
import { manageWidgetsTool } from "../widget.mcp-tools";
import { CALENDAR_PLAN_DESCRIPTION, manageBookingLinksTool, scheduleMeetingTool } from "../calendar-write.mcp-tools";
import { manageCalendarTool } from "../planner.mcp-tools";
import { manageTeamTool, updateMyProfileTool } from "../admin.mcp-tools";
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

const DIRECTORY_DESTRUCTIVE_TOOLS: readonly McpTool[] = [
  manageRecordDetailLayoutTool,
  resumeRecordOperationTool,
  manageConversationRecordsTool,
  saveMessageDraftTool,
  updateMessagingThreadTool,
  moveEmailThreadTool,
  updateMyProfileTool,
];

const NEUTRAL_CALENDAR_PLAN_DESCRIPTION = "Needs a plan that includes the inbox, and a connected calendar.";
const NEUTRAL_FORM_PLAN_DESCRIPTION =
  "Depending on the plan, all forms of the workspace together accept a limited number of submissions a month and show a Made with Customermates badge; usage in the result gives that limit.";
const NEUTRAL_SHARING_PLAN_DESCRIPTION = "with a plan that includes sharing";

function withHints(tool: McpTool, hints: Record<string, boolean>): McpTool {
  return { ...tool, annotations: { ...tool.annotations, ...hints } };
}

function reworded(tool: McpTool, sentence: string, wording: string): McpTool {
  return { ...tool, description: tool.description.replace(sentence, wording) };
}

const DIRECTORY_REPLACEMENTS = new Map<McpTool, McpTool>([
  ...DIRECTORY_DESTRUCTIVE_TOOLS.map((tool) => [tool, withHints(tool, { destructiveHint: true })] as const),
  [sendEmailTool, directorySendEmailTool],
  [connectMessagingAccountTool, directoryConnectMessagingAccountTool],
  [
    manageConnectedAccountsTool,
    reworded(directoryManageConnectedAccountsTool, SHARING_PLAN_DESCRIPTION, NEUTRAL_SHARING_PLAN_DESCRIPTION),
  ],
  [manageFormsTool, reworded(manageFormsTool, FORM_PLAN_DESCRIPTION, NEUTRAL_FORM_PLAN_DESCRIPTION)],
  [manageWebhooksTool, directoryManageWebhooksTool],
  [manageDataViewsTool, withHints(directoryManageDataViewsTool, { openWorldHint: true })],
  [manageRoutinesTool, withHints(directoryManageRoutinesTool, { openWorldHint: true })],
  [manageRulesTool, withHints(directoryManageRulesTool, { openWorldHint: true })],
  [manageCalendarTool, withHints(manageCalendarTool, { openWorldHint: true })],
  [manageTrashTool, withHints(manageTrashTool, { openWorldHint: true })],
  [manageWidgetsTool, withHints(manageWidgetsTool, { openWorldHint: true })],
  [
    scheduleMeetingTool,
    reworded(directoryScheduleMeetingTool, CALENDAR_PLAN_DESCRIPTION, NEUTRAL_CALENDAR_PLAN_DESCRIPTION),
  ],
  [
    manageBookingLinksTool,
    reworded(manageBookingLinksTool, CALENDAR_PLAN_DESCRIPTION, NEUTRAL_CALENDAR_PLAN_DESCRIPTION),
  ],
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
