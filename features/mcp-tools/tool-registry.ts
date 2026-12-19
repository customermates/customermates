import { manageRolesTool } from "@/features/mcp-tools/role.mcp-tools";
import { manageDataViewsTool } from "@/features/mcp-tools/data-view.mcp-tools";
import { manageCalendarTool } from "@/features/mcp-tools/planner.mcp-tools";
import { manageTrashTool, readTrashTool } from "@/features/mcp-tools/trash.mcp-tools";
import {
  discoverRecordTypesTool,
  getRecordModelTool,
  configureRecordModelTool,
  queryRecordsTool,
  searchRecordsTool,
  resolveRecordIdentifiersTool,
  readRecordTool,
  mutateRecordTool,
  previewRecordDeletionTool,
  queryRecordMeasureTool,
  readRecordOperationTool,
  cancelRecordOperationTool,
  resumeRecordOperationTool,
  manageRecordDetailLayoutTool,
} from "@/features/mcp-tools/record-model.mcp-tools";
import { getDocsPageTool, searchDocsTool } from "@/features/mcp-tools/docs.mcp-tools";
import { getWorkspaceContextTool, listUsersTool } from "@/features/mcp-tools/workspace.mcp-tools";
import {
  createWorkspaceTool,
  getWorkspaceSetupStatusTool,
  listWorkspacesTool,
} from "@/features/mcp-tools/account-workspace.mcp-tools";
import { fetchTool, searchTool } from "@/features/mcp-tools/deep-research.mcp-tools";
import { checkAddressTool, lookupAddressTool } from "@/features/mcp-tools/address.mcp-tools";
import { manageTeamTool, updateMyProfileTool } from "@/features/mcp-tools/admin.mcp-tools";
import { manageWebhooksTool } from "@/features/mcp-tools/webhook.mcp-tools";
import { manageFormsTool } from "@/features/mcp-tools/form.mcp-tools";
import { manageIncomingWebhooksTool } from "@/features/mcp-tools/incoming-webhook.mcp-tools";
import { manageWidgetsTool } from "@/features/mcp-tools/widget.mcp-tools";
import { manageRoutinesTool } from "@/features/mcp-tools/routine.mcp-tools";
import { manageRulesTool } from "@/features/mcp-tools/rule.mcp-tools";
import { requestSupportTool } from "@/features/mcp-tools/support.mcp-tools";
import { getOperatorUsageTool } from "@/features/mcp-tools/operator.mcp-tools";
import { manageWikiPagesTool } from "@/features/mcp-tools/wiki.mcp-tools";
import { exportCrmRecordsTool, importCrmRecordsTool } from "@/features/mcp-tools/data-transfer.mcp-tools";
import { manageRecordFilesTool } from "@/features/mcp-tools/record-file.mcp-tools";
import { manageConnectedAccountsTool } from "@/features/mcp-tools/connected-account.mcp-tools";
import { manageBookingLinksTool, scheduleMeetingTool } from "@/features/mcp-tools/calendar-write.mcp-tools";
import {
  connectMessagingAccountTool,
  discardMessageDraftTool,
  getActivitiesTool,
  getCalendarsTool,
  getMessagingThreadsTool,
  saveMessageDraftTool,
  sendChatMessageTool,
  sendEmailTool,
  updateMessagingThreadTool,
  moveEmailThreadTool,
  manageConversationRecordsTool,
} from "@/features/mcp-tools/messaging.mcp-tools";
import {
  getSocialPostEngagementTool,
  getSocialPostsTool,
  getSocialProfileTool,
  manageSocialRelationsTool,
  publishSocialPostTool,
  commentOnSocialPostTool,
} from "@/features/mcp-tools/social-posts.mcp-tools";
import {
  getSalesSearchParametersTool,
  manageSalesListsTool,
  searchSalesCompaniesTool,
  searchSalesLeadsTool,
} from "@/features/mcp-tools/sales-navigator.mcp-tools";

import type { McpTool } from "@/features/mcp-tools/mcp-tool";
import type { AppMode } from "@/core/config/environment";

import { env } from "@/env";

export const MCP_TOOL_GROUPS: Record<string, McpTool[]> = {
  records: [
    discoverRecordTypesTool,
    getRecordModelTool,
    queryRecordsTool,
    searchRecordsTool,
    resolveRecordIdentifiersTool,
    lookupAddressTool,
    checkAddressTool,
    readRecordTool,
    mutateRecordTool,
    previewRecordDeletionTool,
    queryRecordMeasureTool,
    readRecordOperationTool,
    cancelRecordOperationTool,
    resumeRecordOperationTool,
    readTrashTool,
    manageTrashTool,
    exportCrmRecordsTool,
    importCrmRecordsTool,
    manageRecordFilesTool,
  ],
  "record-model": [configureRecordModelTool],
  workspace: [getWorkspaceContextTool, listUsersTool],
  views: [manageDataViewsTool, manageRecordDetailLayoutTool, manageCalendarTool, manageFormsTool],
  wiki: [manageWikiPagesTool],
  messaging: [
    getMessagingThreadsTool,
    getActivitiesTool,
    getCalendarsTool,
    sendChatMessageTool,
    sendEmailTool,
    saveMessageDraftTool,
    discardMessageDraftTool,
    updateMessagingThreadTool,
    moveEmailThreadTool,
    manageConversationRecordsTool,
    connectMessagingAccountTool,
    manageConnectedAccountsTool,
    scheduleMeetingTool,
    manageBookingLinksTool,
  ],
  social: [
    getSocialPostsTool,
    getSocialPostEngagementTool,
    getSocialProfileTool,
    manageSocialRelationsTool,
    publishSocialPostTool,
    commentOnSocialPostTool,
    searchSalesLeadsTool,
    searchSalesCompaniesTool,
    getSalesSearchParametersTool,
    manageSalesListsTool,
  ],
  docs: [searchDocsTool, getDocsPageTool],
  widgets: [manageWidgetsTool],
  routines: [manageRoutinesTool, manageRulesTool],
  webhooks: [manageWebhooksTool, manageIncomingWebhooksTool],
  admin: [updateMyProfileTool, manageTeamTool, manageRolesTool],
  support: [requestSupportTool],
};

export const MCP_ALWAYS_ON_TOOLS: McpTool[] = [
  searchTool,
  fetchTool,
  listWorkspacesTool,
  createWorkspaceTool,
  getWorkspaceSetupStatusTool,
];

export const MCP_WORKSPACE_LIFECYCLE_TOOLS: McpTool[] = [
  listWorkspacesTool,
  createWorkspaceTool,
  getWorkspaceSetupStatusTool,
];

export const MCP_OPERATOR_TOOLS: McpTool[] = [getOperatorUsageTool];

const CLOUD_ONLY_MCP_TOOLS: ReadonlySet<McpTool> = new Set([
  ...MCP_TOOL_GROUPS.messaging.filter((tool) => tool !== getActivitiesTool),
  ...MCP_TOOL_GROUPS.social,
  ...MCP_TOOL_GROUPS.routines.filter((tool) => tool !== manageRulesTool),
  createWorkspaceTool,
  getWorkspaceSetupStatusTool,
]);

// Listed only when the server has an address lookup service (ADDRESS_LOOKUP_URL). Customermates Cloud has none,
// so the public Cloud tool count (derived token mcp.tools.cloud) leaves these out.
export const MCP_ADDRESS_LOOKUP_TOOLS: McpTool[] = [lookupAddressTool];

function isMcpToolOffered(tool: McpTool, appMode: AppMode): boolean {
  if (appMode === "self-hosted" && CLOUD_ONLY_MCP_TOOLS.has(tool)) return false;
  return !MCP_ADDRESS_LOOKUP_TOOLS.includes(tool) || Boolean(env.ADDRESS_LOOKUP_URL);
}

export function mcpToolGroupsForAppMode(appMode: AppMode): Record<string, McpTool[]> {
  return Object.fromEntries(
    Object.entries(MCP_TOOL_GROUPS).map(([key, tools]) => [
      key,
      tools.filter((tool) => isMcpToolOffered(tool, appMode)),
    ]),
  );
}

export function mcpAlwaysOnToolsForAppMode(appMode: AppMode): McpTool[] {
  return MCP_ALWAYS_ON_TOOLS.filter((tool) => isMcpToolOffered(tool, appMode));
}

export const ALL_MCP_TOOLS = [...Object.values(MCP_TOOL_GROUPS).flat(), ...MCP_ALWAYS_ON_TOOLS];

export const ALL_MCP_TOOLS_WITH_OPERATOR = [...ALL_MCP_TOOLS, ...MCP_OPERATOR_TOOLS];

export function countMcpTools(tools: readonly Pick<McpTool, "name">[] = ALL_MCP_TOOLS): number {
  const names = tools.map((tool) => tool.name);
  const duplicateNames = names.filter((name, index) => names.indexOf(name) !== index);

  if (duplicateNames.length > 0)
    throw new Error(`Duplicate MCP tool names: ${[...new Set(duplicateNames)].join(", ")}`);

  return names.length;
}

export const MCP_TOOL_COUNT = countMcpTools();

export function offeredMcpToolCount(appMode: AppMode): number {
  return countMcpTools([
    ...Object.values(mcpToolGroupsForAppMode(appMode)).flat(),
    ...mcpAlwaysOnToolsForAppMode(appMode),
  ]);
}
export const MCP_GROUPED_TOOL_COUNT = Object.values(MCP_TOOL_GROUPS).flat().length;
export const MCP_TOOLSET_COUNT = Object.keys(MCP_TOOL_GROUPS).length;
