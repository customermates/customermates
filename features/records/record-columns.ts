import type {
  RecordField,
  RecordModel,
  RecordRelationship,
  RecordModelView,
  RecordFieldView,
} from "./record-model.schema";

import type { RecordSystemColumnSchema } from "./record-column.schema";
import { relationshipColumnKey, relationshipPathColumnKey } from "./record-column.schema";
import { resolveRecordPath } from "./record-relationship-path";
import type { RecordRelationshipPath } from "./record-relationship-path.schema";

export type RecordColumn<F extends RecordFieldView = RecordField> =
  | { kind: "field"; id: string; label: string; sortable: boolean; field: F }
  | {
      kind: "relationship";
      id: string;
      label: string;
      sortable: false;
      relation: RecordRelationship;
      direction: "outgoing" | "incoming";
    }
  | {
      kind: "relationshipPath";
      id: string;
      label: string;
      sortable: false;
      definition: RecordRelationshipPath;
      targetTypeId: string;
    }
  | {
      kind: "system";
      id: (typeof RecordSystemColumnSchema.options)[number];
      label: string;
      sortable: boolean;
    };

export function isRecordSortField(field: Pick<RecordField, "multiple" | "valueType">): boolean {
  return (
    !["richText", "dateRange", "dateTimeRange", "channels", "file"].includes(field.valueType) &&
    !(field.valueType === "select" && field.multiple)
  );
}

export function defaultHiddenColumns(
  typeId: string,
  fields: Pick<RecordFieldView, "id" | "typeId" | "archived" | "valueType">[],
  capabilities: RecordModel["capabilities"] = [],
): string[] {
  const images = new Set(
    capabilities
      .filter((capability) => capability.kind === "avatar" && capability.typeId === typeId)
      .flatMap((capability) =>
        capability.fields.filter((field) => field.role === "image").map((field) => field.fieldId),
      ),
  );
  return fields
    .filter(
      (field) => field.typeId === typeId && !field.archived && (field.valueType === "richText" || images.has(field.id)),
    )
    .map((field) => field.id);
}

export function recordColumns<F extends RecordFieldView = RecordField>(
  typeId: string,
  model: Omit<RecordModelView, "fields"> & { fields: F[] },
): RecordColumn<F>[] {
  const columns: RecordColumn<F>[] = model.fields
    .filter((field) => field.typeId === typeId && !field.archived)
    .map((field) => ({
      kind: "field",
      id: field.id,
      label: field.label,
      sortable: isRecordSortField(field),
      field,
    }));
  for (const relation of model.relationships) {
    if (relation.archived) continue;
    for (const direction of ["outgoing", "incoming"] as const) {
      if ((direction === "outgoing" ? relation.sourceTypeId : relation.targetTypeId) !== typeId) continue;
      columns.push({
        kind: "relationship",
        id: relationshipColumnKey(relation.id, direction),
        label: direction === "outgoing" ? relation.sourceLabel : relation.targetLabel,
        sortable: false,
        relation,
        direction,
      });
    }
  }
  for (const definition of model.types.find((type) => type.id === typeId)?.relationshipPaths ?? []) {
    if (definition.archived) continue;
    const steps = resolveRecordPath(typeId, definition.path, model);
    const targetTypeId = steps?.at(-1)?.typeId;
    if (targetTypeId) {
      columns.push({
        kind: "relationshipPath",
        id: relationshipPathColumnKey(definition.id),
        label: definition.label,
        sortable: false,
        definition,
        targetTypeId,
      });
    }
  }
  columns.push(
    { kind: "system", id: "system:assignedTo", label: "assignedTo", sortable: false },
    { kind: "system", id: "system:createdAt", label: "createdAt", sortable: true },
    { kind: "system", id: "system:updatedAt", label: "updatedAt", sortable: true },
  );
  return columns;
}
