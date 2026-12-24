import { dataViewNavigationHref } from "@/core/data-view/data-view-links";
import { dataViewPath } from "@/core/data-view/data-view-paths";
import { ALL_VIEW_KEY } from "@/core/data-view/data-view-keys";
import { AiManageableDataViewSurfaceKeySchema } from "@/core/data-view/ai-manageable-surfaces";
import { ViewKeySchema } from "@/core/data-view/data-view-identity.schema";
import { isJsonObject, jsonObject } from "@/core/utils/json-object";

function unwrapToolOutput(output: unknown) {
  return isJsonObject(output) && "value" in output ? output.value : output;
}

export function agentToolSavedViewHref(toolName: string | undefined, output: unknown) {
  if (toolName !== "manage_data_views") return null;
  const record = jsonObject(unwrapToolOutput(output));
  if (record?.ok !== true || !record.navigation || typeof record.navigation !== "object") return null;
  const navigation = record.navigation as { kind?: unknown; href?: unknown };
  if (navigation.kind !== "saved-view") return null;
  return dataViewNavigationHref(navigation.href);
}

export function agentToolViewProposal(toolName: string | undefined, output: unknown) {
  if (toolName !== "manage_data_views") return null;
  const record = jsonObject(unwrapToolOutput(output));
  if (record?.ok !== true) return null;
  return jsonObject(record.viewProposal);
}

export function agentToolProposalHref(toolName: string | undefined, output: unknown): string | null {
  const proposal = agentToolViewProposal(toolName, output);
  const surfaceKey = AiManageableDataViewSurfaceKeySchema.safeParse(proposal?.surfaceKey);
  if (!surfaceKey.success) return null;
  const viewKey = proposal?.viewKey === undefined ? ALL_VIEW_KEY : ViewKeySchema.safeParse(proposal.viewKey).data;
  if (!viewKey) return null;
  const path = dataViewPath(surfaceKey.data);
  return path ? dataViewNavigationHref(`${path}?view=${viewKey}`) : null;
}
