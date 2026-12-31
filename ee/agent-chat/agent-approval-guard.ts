import type { AgentActivityDescriptor } from "./agent-activity";

import { jsonObjectOrEmpty } from "@/core/utils/json-object";

import { isConnectionRequest } from "./gated-tools";
import { internalToolIdentity } from "./tool-identity";

type ApprovalTargetRequest = { toolName: string; input: unknown };

function requiresResolvedApprovalTarget(request: ApprovalTargetRequest): boolean {
  const input = jsonObjectOrEmpty(request.input);
  if (request.toolName === "manage_data_views") return input.action === "delete";
  if (request.toolName === "manage_trash") return input.action === "delete_permanently" || input.action === "empty";
  if (request.toolName !== "mutate_crm_record") return false;
  return ["delete", "deleteMany"].includes(String(jsonObjectOrEmpty(input.mutation).action));
}

function destructiveApprovalTargetKey(request: ApprovalTargetRequest): string | null {
  if (!requiresResolvedApprovalTarget(request)) return null;
  const input = jsonObjectOrEmpty(request.input);
  if (request.toolName === "manage_trash") {
    const ids = Array.isArray(input.itemIds) ? input.itemIds.filter((id): id is string => typeof id === "string") : [];
    return `${request.toolName}:${String(input.action)}:${ids.sort().join(",")}`;
  }
  if (request.toolName === "manage_data_views")
    return `${request.toolName}:${String(input.surfaceKey)}:${String(input.viewKey)}`;
  const mutation = jsonObjectOrEmpty(input.mutation);
  const refs = mutation.action === "deleteMany" ? mutation.targets : [mutation.ref];
  return `${request.toolName}:${String(mutation.action)}:${JSON.stringify(refs)}`;
}

const CONTEXT_MARKUP = /<(?:page_context|selected_context)\b[^>]*\/>/gu;

function quotedTargetName(text: string | null): string | null {
  if (!text) return null;
  const matches = [...text.replace(CONTEXT_MARKUP, "").matchAll(/["“]([^"”]{1,200})["”]/gu)];
  return matches.length === 1 ? matches[0][1].trim() : null;
}

export function approvalTargetRefusal(
  request: ApprovalTargetRequest,
  activity: AgentActivityDescriptor | undefined,
  resolvedNames: readonly string[],
  seen: Set<string>,
  latestUserText: string | null,
): string | null {
  if (isConnectionRequest(internalToolIdentity(request.toolName), request.input)) {
    return activity?.consequence?.target && jsonObjectOrEmpty(request.input).targetLabel === undefined
      ? null
      : "The person this connection request would go to could not be read from the provider, so the request cannot be shown for confirmation. Nothing was sent. Look the person up again and use the person ID from that result as the identifier. If the request is refused again, tell the user to send it themselves on the provider's site.";
  }
  if (!requiresResolvedApprovalTarget(request)) return null;
  if (!activity?.context || resolvedNames.length === 0)
    return "The exact deletion target could not be found in the current records or Trash. Nothing was changed. Read the target again and use its exact name and ID.";
  const expectedName = quotedTargetName(latestUserText);
  if (expectedName && resolvedNames.length === 1 && resolvedNames[0] !== expectedName)
    return `The exact deletion target named "${expectedName}" was not found. Nothing was changed. Read the target again and use its current name and ID.`;
  const key = destructiveApprovalTargetKey(request);
  if (key && seen.has(key))
    return "This deletion target was already submitted for approval in this turn. Nothing was changed by this repeat call; check the previous result.";
  if (key) seen.add(key);
  return null;
}
