import type { RecordRepo } from "./record.repo";

import { recordAccessForActor } from "./record-access";
import { TRASH_SYSTEM_ACTOR } from "./record-system-actor";

export async function systemRecordAccess(records: RecordRepo, companyId: string) {
  const [model, grants, deletedLists] = await Promise.all([
    records.getModel(),
    records.getGrants(),
    records.getDeletedLists(),
  ]);
  return recordAccessForActor({
    actor: {
      id: TRASH_SYSTEM_ACTOR,
      status: "active",
      role: { id: TRASH_SYSTEM_ACTOR, companyId, isSystemRole: true, permissions: [] },
    },
    grants,
    model,
    deletedLists,
    records,
    companyId,
    userId: TRASH_SYSTEM_ACTOR,
  });
}
