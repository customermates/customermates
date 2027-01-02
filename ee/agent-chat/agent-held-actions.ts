import type { AgentSurface } from "./agent-surface-policy";
import type { AgentToolIdentity } from "./tool-identity";

import { getQueryTrashInteractor } from "@/core/di";
import { jsonObjectOrEmpty } from "@/core/utils/json-object";

import { heldOutboundAction, isTrashRestore, ROUTINE_RESTORE_HELD } from "./gated-tools";

const TRASHED_ROUTINES_PAGE_SIZE = 100;
const TRASHED_ROUTINES_MAX_PAGES = 5;

async function restoresRoutine(input: unknown): Promise<boolean> {
  const selection = jsonObjectOrEmpty(input);
  const batchId = typeof selection.batchId === "string" ? selection.batchId : null;
  const itemIds = Array.isArray(selection.itemIds)
    ? selection.itemIds.filter((id): id is string => typeof id === "string")
    : [];
  if (!batchId && !itemIds.length) return false;

  for (let page = 1; page <= TRASHED_ROUTINES_MAX_PAGES; page += 1) {
    const routines = await getQueryTrashInteractor().invoke({
      kinds: ["routine"],
      ...(batchId ? {} : { itemIds }),
      page,
      pageSize: TRASHED_ROUTINES_PAGE_SIZE,
    });
    if (!routines.ok) return true;
    if (!batchId) return routines.data.total > 0;
    if (routines.data.items.some((item) => item.batchId === batchId)) return true;
    if (page * TRASHED_ROUTINES_PAGE_SIZE >= routines.data.total) return false;
  }
  return true;
}

export async function heldAgentAction(
  identity: AgentToolIdentity,
  input: unknown,
  surface: AgentSurface | undefined,
  options: { holdOutbound?: boolean } = {},
): Promise<string | null> {
  const held = heldOutboundAction(identity, input, surface, options);
  if (held) return held;
  if (!options.holdOutbound || surface !== "chat" || !isTrashRestore(identity, input)) return null;
  return (await restoresRoutine(input)) ? ROUTINE_RESTORE_HELD : null;
}
