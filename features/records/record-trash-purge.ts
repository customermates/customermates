import type { RecordRepo } from "./record.repo";
import type { PreparedConfiguration } from "./record-configuration.service";
import type { RecordModel, RecordRef } from "./record-model.schema";
import type { RecordEventPayload, RecordOperationCause } from "./record-event.schema";

import { splitRecordCause } from "./record-event-cause";
import { recordInvariant } from "./record-invariant";

export function subLists(model: RecordModel): Array<{ typeId: string; relationId: string }> {
  return model.types.flatMap((type) =>
    type.parentRelationshipId ? [{ typeId: type.id, relationId: type.parentRelationshipId }] : [],
  );
}

export function parentRelationIds(model: RecordModel): string[] {
  return subLists(model).map((entry) => entry.relationId);
}

function deletedPermanentlyPayload(
  ref: RecordRef,
  model: RecordModel,
  cause: RecordEventPayload["cause"],
): RecordEventPayload {
  return {
    ref,
    schemaRevision: model.revision,
    cause,
    beforeVersion: null,
    afterVersion: null,
    changedFieldIds: [],
    fields: [],
    assignments: null,
    identities: null,
    links: [],
  };
}

export async function purgeRecordTrashItems(
  records: RecordRepo,
  itemIds: string[],
  model: RecordModel,
  actorId: string | null,
  causeId: string,
  operationCause: RecordOperationCause,
): Promise<RecordRef[]> {
  const { cause, via } = splitRecordCause(operationCause);
  const along = await records.getTrashPurgedAlongCompanyWide(itemIds, parentRelationIds(model));
  if (along.refs.length) await records.reassignTrashedRecordsCompanyWide(along.refs, recordInvariant(itemIds[0]));
  const refs = await records.purgeTrashItems([...itemIds, ...along.itemIds]);
  for (const ref of refs) {
    await records.appendEvent(
      ref,
      actorId,
      causeId,
      "record.deletedPermanently",
      deletedPermanentlyPayload(ref, model, cause),
      false,
      true,
      via,
    );
  }
  return refs;
}

export async function purgeTrashOfDeletedLists(
  records: RecordRepo,
  prepared: PreparedConfiguration,
  userId: string | null,
) {
  if (!prepared.deletion?.typeIds.length) return;
  await records.keepReadersOfDeletedRecords(prepared.deletion.typeIds);
  const items = await records.getRecordTrashItemsCompanyWide({ typeIds: prepared.deletion.typeIds });
  await purgeRecordTrashItems(
    records,
    items.map((item) => item.id),
    prepared.model,
    userId,
    prepared.change.causeId,
    { kind: "configuration" },
  );
}
