import { omit } from "lodash";

import type {
  CalculationExpression,
  RecordField,
  RecordRelationship,
  RecordFieldView,
  RecordModelView,
  RecordType,
} from "@/features/records/record-model.schema";
import type { ConfigurationChange } from "@/features/records/configuration.schema";
import type { DiscoveredRecordTypes } from "@/features/records/discover-record-types.interactor";
import { compareRecordKey } from "@/features/records/record-json";

type ConfigureFieldSource =
  | { kind: "input" | "formula" | "snapshot" }
  | { kind: "lookup" | "rollup"; list: string | null };

const byPosition = (left: RecordType, right: RecordType) =>
  left.position - right.position || compareRecordKey(left.id, right.id);

export function configureParentId(model: RecordModelView, type: RecordType): string | null {
  if (!type.parentRelationshipId) return null;
  const relation = model.relationships.find((candidate) => candidate.id === type.parentRelationshipId);
  if (!relation || relation.sourceTypeId !== type.id || relation.targetTypeId === type.id) return null;
  return model.types.some((candidate) => candidate.id === relation.targetTypeId) ? relation.targetTypeId : null;
}

export function configureLists(model: RecordModelView): RecordType[] {
  const children = new Map<string, RecordType[]>();
  const roots: RecordType[] = [];
  for (const type of [...model.types].sort(byPosition)) {
    const parentId = configureParentId(model, type);
    if (parentId) children.set(parentId, [...(children.get(parentId) ?? []), type]);
    else roots.push(type);
  }
  const lists: RecordType[] = [];
  const visited = new Set<string>();
  const visit = (type: RecordType) => {
    if (visited.has(type.id)) return;
    visited.add(type.id);
    lists.push(type);
    for (const child of children.get(type.id) ?? []) visit(child);
  };
  for (const root of roots) visit(root);
  for (const type of [...model.types].sort(byPosition)) visit(type);
  return lists;
}

export function canTrashConfigureList(
  model: RecordModelView,
  catalog: ReadonlyArray<Pick<DiscoveredRecordTypes["types"][number], "id" | "permittedActions">>,
  typeId: string,
): boolean {
  const trashed = new Set([typeId]);
  for (const id of trashed)
    for (const type of model.types) if (type.embedded && configureParentId(model, type) === id) trashed.add(type.id);
  return catalog
    .filter((type) => trashed.has(type.id))
    .every((type) => type.permittedActions.includes("readAll") && type.permittedActions.includes("delete"));
}

export function configureCounts(model: RecordModelView, typeId: string) {
  const type = model.types.find((candidate) => candidate.id === typeId);
  return {
    fields: model.fields.filter((field) => field.typeId === typeId).length,
    relationships:
      model.relationships.filter((relation) => relation.sourceTypeId === typeId || relation.targetTypeId === typeId)
        .length + (type?.relationshipPaths ?? []).length,
  };
}

export function configureConnectedLists(model: RecordModelView, typeId: string): RecordType[] {
  const connected = new Set(
    model.relationships.flatMap(({ sourceTypeId, targetTypeId }) =>
      sourceTypeId === typeId ? [targetTypeId] : targetTypeId === typeId ? [sourceTypeId] : [],
    ),
  );
  return configureLists(model).filter((type) => type.id !== typeId && connected.has(type.id));
}

export function configureFieldOrder(model: RecordModelView, typeId: string): string[] {
  return model.fields.filter((field) => field.typeId === typeId).map((field) => field.id);
}

export function moveConfigureField(order: readonly string[], activeId: string, overId: string): string[] {
  const from = order.indexOf(activeId);
  const to = order.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return [...order];
  const next = [...order];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function isResolvedField(field: RecordFieldView): field is RecordField {
  return field.behavior.kind === "input" || field.behavior.expression !== undefined;
}

export function reorderFieldOperations(
  model: RecordModelView,
  typeId: string,
  order: readonly string[],
): ConfigurationChange["operations"] {
  const current = configureFieldOrder(model, typeId);
  if (current.length !== order.length || current.every((id, index) => order[index] === id)) return [];
  const fields = order.flatMap((fieldId) =>
    model.fields.filter((field) => field.id === fieldId && field.typeId === typeId).filter(isResolvedField),
  );
  if (fields.length !== order.length) return [];
  const offset = fields.some((field, index) => field.position !== index) ? 0 : fields.length;
  return fields.flatMap((field, index) =>
    field.position === index + offset
      ? []
      : [{ operation: "putField" as const, field: { ...fieldDefinition(field), position: index + offset } }],
  );
}

export function typeDefinition(type: RecordType) {
  return {
    ...omit(type, "archived", "relationshipPaths"),
    relationshipPaths: type.relationshipPaths?.map((path) => omit(path, "archived")),
  };
}

function fieldDefinition(field: RecordField) {
  return omit(field, "archived", "publishedSummary");
}

export function relationshipDefinition(relation: RecordRelationship) {
  return omit(relation, "archived");
}

function relatedExpression(
  expression: CalculationExpression,
): Extract<CalculationExpression, { kind: "related" }> | null {
  if (expression.kind === "related") return expression;
  if (expression.kind !== "operation") return null;
  for (const argument of expression.arguments) {
    const related = relatedExpression(argument);
    if (related) return related;
  }
  return null;
}

export function configureFieldSource(model: RecordModelView, field: RecordFieldView): ConfigureFieldSource {
  const behavior = field.behavior;
  if (behavior.kind !== "lookup" && behavior.kind !== "rollup") return { kind: behavior.kind };
  const related = behavior.expression && relatedExpression(behavior.expression);
  const relation = related && model.relationships.find((candidate) => candidate.id === related.relationId);
  const listId = relation ? (related.direction === "outgoing" ? relation.targetTypeId : relation.sourceTypeId) : null;
  return {
    kind: behavior.kind,
    list: model.types.find((type) => type.id === listId)?.pluralLabel ?? null,
  };
}

export function configurePathLists(
  model: {
    types: ReadonlyArray<Pick<RecordModelView["types"][number], "id" | "pluralLabel">>;
    relationships: ReadonlyArray<
      Pick<RecordModelView["relationships"][number], "id" | "sourceTypeId" | "targetTypeId">
    >;
  },
  typeId: string,
  path: ReadonlyArray<{ relationId: string; direction: "incoming" | "outgoing" }>,
): string[] {
  const lists: string[] = [];
  for (const step of path) {
    const relation = model.relationships.find((candidate) => candidate.id === step.relationId);
    if (!relation) return [];
    const next = step.direction === "outgoing" ? relation.targetTypeId : relation.sourceTypeId;
    const label = model.types.find((type) => type.id === next)?.pluralLabel;
    if (!label) return [];
    lists.push(label);
  }
  return lists;
}
