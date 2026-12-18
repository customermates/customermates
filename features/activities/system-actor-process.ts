import type { SystemActorProcess } from "./activities.schema";

import { PROVIDER_AVATAR_ACTOR, TRASH_SYSTEM_ACTOR } from "@/features/records/record-system-actor";

export function systemActorProcess(actorId: string | null): SystemActorProcess {
  if (actorId === PROVIDER_AVATAR_ACTOR) return "messaging";
  if (actorId === TRASH_SYSTEM_ACTOR) return "trash";
  return "other";
}
