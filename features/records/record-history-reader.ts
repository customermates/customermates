import type { RecordRepo } from "./record.repo";
import type { RecordAccess } from "./record-access";
import type { RecordModel, RecordRef } from "./record-model.schema";
import type { RecordEventPayload, RecordHistoryValue } from "./record-event.schema";
import type { RecordHistoryChangesSchema } from "./record-event.schema";
import type { z } from "zod";

import { calculationDependencyHash } from "./calculation-dependency-hash";
import { recordReferenceKey } from "./record-reference-key";

export class RecordHistoryReader {
  constructor(private records: RecordRepo) {}

  async redact(
    payload: RecordEventPayload,
    model: RecordModel,
    policy: RecordAccess,
    mode: "history" | "delivery" = "history",
    trashed: RecordRef[] = [],
  ): Promise<RecordHistoryChanges> {
    if (!policy.actor || !model.types.some((type) => type.id === payload.ref.typeId && !type.archived)) return null;
    const owner = await this.records.getRecordCompanyWide(payload.ref, {
      includeTrash: trashed.some((ref) => recordReferenceKey(ref) === recordReferenceKey(payload.ref)),
    });
    const removedAssignedRecord =
      mode === "delivery" &&
      payload.afterVersion === null &&
      !model.types.find((type) => type.id === payload.ref.typeId)?.parentRelationshipId &&
      policy.allowed(payload.ref.typeId, "readOwn") &&
      payload.assignments?.before.includes(policy.actor.id);
    if (
      owner ? !(await policy.canRead(owner)) : !policy.allowed(payload.ref.typeId, "readAll") && !removedAssignedRecord
    )
      return null;
    const sources = new Map<string, RecordRef>();
    for (const field of payload.fields) {
      for (const value of [field.before, field.after])
        for (const source of value?.sources ?? []) sources.set(recordReferenceKey(source), source);
    }
    const readableSources = new Set(
      policy.isAdmin
        ? []
        : (await this.records.getReadableSources([...sources.values()], policy.savedValues)).map(recordReferenceKey),
    );
    const refs = new Map<string, RecordRef>();
    for (const link of payload.links)
      for (const ref of [link.source, link.target]) refs.set(recordReferenceKey(ref), ref);
    const accessible = new Set<string>();
    const pending = [...refs.values()];
    for (let index = 0; index < pending.length; index += 100) {
      const rows = await this.records.getRecordsCompanyWide(pending.slice(index, index + 100));
      for (const row of rows)
        if (await policy.canRead(row)) accessible.add(recordReferenceKey({ typeId: row.typeId, recordId: row.id }));
    }
    const publicationValid = (fieldId: string, dependencyHash: string) => {
      const definition = model.fields.find((field) => field.id === fieldId);
      return Boolean(definition?.publishedSummary && calculationDependencyHash(definition, model) === dependencyHash);
    };
    const read = (value: RecordHistoryValue | null) => {
      if (!value) return null;
      const readable =
        policy.isAdmin ||
        (value.publishedSummary && publicationValid(value.fieldId, value.dependencyHash)) ||
        (value.sources.every((ref) => readableSources.has(recordReferenceKey(ref))) &&
          value.publications.every((publication) => publicationValid(publication.fieldId, publication.dependencyHash)));
      return {
        fieldId: value.fieldId,
        label: value.label,
        valueType: value.valueType,
        format: value.format,
        options: value.options,
        value: readable ? value.value : { state: "restricted" as const },
        ...(readable && value.files ? { files: value.files } : {}),
      };
    };
    const imageFieldId = model.capabilities
      .find((capability) => capability.kind === "avatar" && capability.typeId === payload.ref.typeId)
      ?.fields.find((field) => field.role === "image")?.fieldId;
    return {
      ref: payload.ref,
      schemaRevision: payload.schemaRevision,
      beforeVersion: payload.beforeVersion,
      afterVersion: payload.afterVersion,
      fields: payload.fields
        .map((field) => ({
          fieldId: field.fieldId,
          ...(field.fieldId === imageFieldId ? { image: true } : {}),
          before: read(field.before),
          after: read(field.after),
          stored: field,
        }))
        .filter(
          ({ stored, before, after }) =>
            mode === "delivery" ||
            valueChanged(stored.before, stored.after) ||
            JSON.stringify(before?.value) !== JSON.stringify(after?.value),
        )
        .map(({ stored: _stored, ...field }) => field),
      assignments: payload.assignments,
      identities: payload.identities,
      links: payload.links.filter((link) =>
        [link.source, link.target].every((ref) => accessible.has(recordReferenceKey(ref))),
      ),
      ...(payload.confirmation ? { confirmation: payload.confirmation } : {}),
      related: [],
    };
  }
}

export type RecordHistoryChanges = z.infer<typeof RecordHistoryChangesSchema> | null;

function valueChanged(before: RecordHistoryValue | null, after: RecordHistoryValue | null): boolean {
  if (!before || !after) return true;
  return (
    JSON.stringify(before.value) !== JSON.stringify(after.value) ||
    JSON.stringify(before.files ?? []) !== JSON.stringify(after.files ?? [])
  );
}
