import type { AgentToolIdentity } from "./tool-identity";
import type { AgentSurface } from "./agent-surface-policy";

import { jsonObjectOrEmpty } from "@/core/utils/json-object";

import { LOAD_TOOLSET_TOOL_NAME } from "./agent-toolset-routing";
import { agentToolIdentityKey, internalToolIdentity, isInternalToolIdentity } from "./tool-identity";
import { recordToolRisk } from "./record-tool-risk";
import { isWikiProposalWrite } from "./agent-wiki-proposal-policy";

export function isReadOnlyTool(tool: { annotations?: Record<string, boolean> }) {
  return tool.annotations?.readOnlyHint === true;
}

type AgentApprovalPolicy =
  | { approvalFree: true }
  | { inputRisk: (input: unknown) => "read" | "write" | "sensitive" | null }
  | {
      approvalFreeActions: readonly string[];
      readOnlyActions?: readonly string[];
      gatedFields?: Readonly<Record<string, readonly string[]>>;
    };

const INTERNAL_APPROVAL_POLICY: Record<string, AgentApprovalPolicy> = {
  configure_record_model: { inputRisk: (input) => recordToolRisk("configure_record_model", input) },
  mutate_crm_record: { inputRisk: (input) => recordToolRisk("mutate_crm_record", input) },
  cancel_crm_operation: { approvalFree: true },
  resume_crm_operation: { approvalFree: true },
  connect_messaging_account: { approvalFree: true },
  import_website: { approvalFree: true },
  discard_message_draft: { approvalFree: true },
  manage_social_relations: {
    approvalFreeActions: ["list", "invite", "accept", "cancel"],
    readOnlyActions: ["list"],
  },
  manage_roles: { approvalFreeActions: ["read"], readOnlyActions: ["read"] },
  manage_team: { approvalFreeActions: ["update_member"], gatedFields: { update_member: ["roleId", "status"] } },
  manage_connected_accounts: {
    approvalFreeActions: ["list", "set_folders", "set_signature", "resync"],
    readOnlyActions: ["list"],
  },
  manage_webhooks: {
    approvalFreeActions: ["list", "get", "list_deliveries", "create", "update"],
    readOnlyActions: ["list", "get", "list_deliveries"],
  },
  manage_trash: { approvalFreeActions: ["restore", "preview"], readOnlyActions: ["preview"] },
  manage_widgets: { approvalFreeActions: ["list", "get", "create", "update"], readOnlyActions: ["list", "get"] },
  manage_data_views: {
    approvalFreeActions: ["surfaces", "list", "read", "config", "create", "update", "select", "reset"],
    readOnlyActions: ["surfaces", "list", "read", "config"],
  },
  manage_record_detail_layout: {
    approvalFreeActions: ["read", "save", "reset"],
    readOnlyActions: ["read"],
  },
  manage_calendar: {
    approvalFreeActions: ["options", "read", "update", "reset", "subscriptions"],
    readOnlyActions: ["options", "read", "subscriptions"],
  },
  manage_conversation_records: {
    approvalFreeActions: ["read", "link", "unlink"],
    readOnlyActions: ["read"],
  },
  manage_routines: {
    approvalFreeActions: ["list", "runs", "create", "update", "pause", "run_now"],
    readOnlyActions: ["list", "runs"],
  },
  manage_rules: {
    approvalFreeActions: ["list", "get", "runs", "preview"],
    readOnlyActions: ["list", "get", "runs", "preview"],
  },
  manage_forms: {
    approvalFreeActions: ["list", "get", "fields", "brand"],
    readOnlyActions: ["list", "get", "fields", "brand"],
  },
  manage_incoming_webhooks: {
    approvalFreeActions: ["list", "get", "fields", "test", "deliveries"],
    readOnlyActions: ["list", "get", "fields", "test", "deliveries"],
  },
  schedule_meeting: {
    approvalFreeActions: ["options", "slots"],
    readOnlyActions: ["options", "slots"],
  },
  manage_booking_links: {
    approvalFreeActions: ["list", "get", "upcoming", "slots"],
    readOnlyActions: ["list", "get", "upcoming", "slots"],
  },
  manage_wiki_pages: {
    approvalFreeActions: ["list", "search", "get", "links", "gaps", "create", "update"],
    readOnlyActions: ["list", "search", "get", "links", "gaps"],
  },
  manage_record_files: { inputRisk: (input) => recordToolRisk("manage_record_files", input) },
  move_email_thread: { approvalFree: true },
  linkedin_manage_sales_lists: {
    approvalFreeActions: ["list", "browse", "save"],
    readOnlyActions: ["list", "browse"],
  },
  save_message_draft: { approvalFree: true },
  send_chat_message: { approvalFree: true },
  send_email: { approvalFree: true },
  update_messaging_thread: { approvalFree: true },
  update_my_profile: { approvalFree: true },
};

const AGENT_APPROVAL_POLICY: Record<string, AgentApprovalPolicy> = Object.fromEntries(
  Object.entries(INTERNAL_APPROVAL_POLICY).map(([name, policy]) => [
    agentToolIdentityKey(internalToolIdentity(name)),
    policy,
  ]),
);

export const AGENT_APPROVAL_POLICY_TOOL_NAMES = Object.keys(INTERNAL_APPROVAL_POLICY);

export const AGENT_DESTRUCTIVE_APPROVAL_FREE_TOOL_NAMES = [
  "cancel_crm_operation",
  "discard_message_draft",
  "send_chat_message",
  "send_email",
] as const;

function policyFor(identity: AgentToolIdentity): AgentApprovalPolicy | undefined {
  if (!isInternalToolIdentity(identity)) return undefined;
  return AGENT_APPROVAL_POLICY[agentToolIdentityKey(identity)];
}

export function approvalFreeActionsForTool(identity: AgentToolIdentity): readonly string[] | null {
  const policy = policyFor(identity);
  return policy && "approvalFreeActions" in policy ? policy.approvalFreeActions : null;
}

export function readOnlyActionsForTool(identity: AgentToolIdentity): readonly string[] | null {
  const policy = policyFor(identity);
  return policy && "readOnlyActions" in policy ? (policy.readOnlyActions ?? null) : null;
}

export function isApprovalFreeActionCall(identity: AgentToolIdentity, input: unknown): boolean {
  const policy = policyFor(identity);
  if (!policy || !("approvalFreeActions" in policy)) return false;
  const fields = jsonObjectOrEmpty(input);
  const action = fields.action;
  if (typeof action !== "string" || !policy.approvalFreeActions.includes(action)) return false;
  return !(policy.gatedFields?.[action] ?? []).some((field) => fields[field] !== undefined);
}

export function isReadOnlyAgentToolCall(name: string, tool: { annotations?: Record<string, boolean> }, input: unknown) {
  if (isReadOnlyTool(tool) || name === "web_search" || name === "list_ui_targets" || name === LOAD_TOOLSET_TOOL_NAME)
    return true;
  const policy = policyFor(internalToolIdentity(name));
  if (policy && "inputRisk" in policy) return policy.inputRisk(input) === "read";
  const { action } = jsonObjectOrEmpty(input);
  return typeof action === "string" && Boolean(readOnlyActionsForTool(internalToolIdentity(name))?.includes(action));
}

export function requiresApproval(
  identity: AgentToolIdentity,
  tool: { annotations?: Record<string, boolean> },
  input: unknown,
) {
  if (!isInternalToolIdentity(identity)) return true;
  if (isReadOnlyTool(tool)) return false;

  const policy = policyFor(identity);
  if (!policy) return true;
  if ("approvalFree" in policy) return false;
  if ("inputRisk" in policy) return !["read", "write"].includes(policy.inputRisk(input) ?? "sensitive");

  return !isApprovalFreeActionCall(identity, input);
}

const OUTBOUND_MESSAGE_TOOL_KEYS: ReadonlySet<string> = new Set(
  ["send_chat_message", "send_email"].map((name) => agentToolIdentityKey(internalToolIdentity(name))),
);

const SOCIAL_RELATIONS_TOOL_KEY = agentToolIdentityKey(internalToolIdentity("manage_social_relations"));

const ROUTINES_TOOL_KEY = agentToolIdentityKey(internalToolIdentity("manage_routines"));

const TRASH_TOOL_KEY = agentToolIdentityKey(internalToolIdentity("manage_trash"));

export const ROUTINE_FIELDS_THAT_KEEP_ITS_WORK: ReadonlySet<string> = new Set([
  "action",
  "id",
  "name",
  "enabled",
  "expectedSchemaRevision",
  "cursor",
  "page",
  "pageSize",
  "searchTerm",
  "owner",
  "includePrompts",
]);

export const OUTBOUND_SEND_HELD =
  "Sending is not available in this answer. Nothing was sent. Save the message with save_message_draft instead and tell the user that the draft waits in their inbox, where they send it themselves.";

export const ROUTINE_START_HELD =
  "Running a routine, switching one on and changing the work or the schedule of a routine that is switched on are not available in this answer. Nothing was started or changed. Save a new routine, or one that is already off, with enabled false. Leave a routine that is on as it is, and tell the user what to change or run on the Automations page.";

export const ROUTINE_RESTORE_HELD =
  "Restoring a routine from Trash is not available in this answer, because a routine that was on comes back on. Nothing was restored. Restore the other items without the routine, and tell the user that they restore the routine themselves in Trash.";

export function isOutboundSend(identity: AgentToolIdentity) {
  return isInternalToolIdentity(identity) && OUTBOUND_MESSAGE_TOOL_KEYS.has(agentToolIdentityKey(identity));
}

export function isConnectionRequest(identity: AgentToolIdentity, input: unknown) {
  if (!isInternalToolIdentity(identity)) return false;
  return agentToolIdentityKey(identity) === SOCIAL_RELATIONS_TOOL_KEY && jsonObjectOrEmpty(input).action === "invite";
}

export function isTrashRestore(identity: AgentToolIdentity, input: unknown) {
  if (!isInternalToolIdentity(identity)) return false;
  return agentToolIdentityKey(identity) === TRASH_TOOL_KEY && jsonObjectOrEmpty(input).action === "restore";
}

export function startsRoutineWork(identity: AgentToolIdentity, input: unknown) {
  if (!isInternalToolIdentity(identity) || agentToolIdentityKey(identity) !== ROUTINES_TOOL_KEY) return false;
  const fields = jsonObjectOrEmpty(input);
  if (fields.action === "run_now") return true;
  if (fields.action === "create") return fields.enabled === true;
  if (fields.action !== "update" || fields.enabled === false) return false;
  return (
    fields.enabled === true ||
    Object.keys(fields).some((key) => fields[key] !== undefined && !ROUTINE_FIELDS_THAT_KEEP_ITS_WORK.has(key))
  );
}

export function heldOutboundAction(
  identity: AgentToolIdentity,
  input: unknown,
  surface: AgentSurface | undefined,
  options: { holdOutbound?: boolean } = {},
): string | null {
  if (!options.holdOutbound || surface !== "chat") return null;
  if (isOutboundSend(identity)) return OUTBOUND_SEND_HELD;
  return startsRoutineWork(identity, input) ? ROUTINE_START_HELD : null;
}

export function requiresApprovalOnSurface(
  identity: AgentToolIdentity,
  tool: { annotations?: Record<string, boolean> },
  input: unknown,
  surface: AgentSurface | undefined,
  options: { holdOutbound?: boolean } = {},
) {
  if (options.holdOutbound && surface === "chat" && isConnectionRequest(identity, input)) return true;
  if (isWikiProposalWrite(identity, input, surface)) return false;
  return requiresApproval(identity, tool, input);
}
