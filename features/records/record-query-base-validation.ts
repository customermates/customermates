import { recordChannelsEnabled } from "./record-channels";
import type { RecordField, RecordModel } from "./record-model.schema";
import type { RecordQueryBase } from "./record-query-base.schema";

import { scalarMatchesType } from "./record-model-validation";
import { MANUAL_ORDER_SORT_KEY, RecordSystemColumnSchema } from "./record-column.schema";
import { RecordQueryBaseSchema } from "./record-query-base.schema";
import { recordFilterOperators } from "./record-filter";
import { isTemporalRecordType, temporalFilterIsValid } from "./record-temporal-filter";
import { resolveRecordGrouping } from "./record-grouping";
import { isRecordSortField } from "./record-columns";
import { resolveRecordPath } from "./record-relationship-path";

export type RecordQueryBasePart =
  | "fields"
  | "filters"
  | "sort"
  | "relationships"
  | "includeRelationships"
  | "includePaths"
  | "includeIdentities"
  | "relatedFilters"
  | "grouping"
  | "groupSummaries";

export function recordFieldFilterIsValid(
  filter: RecordQueryBase["filters"][number],
  field: Pick<RecordField, "valueType" | "multiple" | "options">,
): boolean {
  if (!recordFilterOperators(field).includes(filter.operator)) return false;
  if (isTemporalRecordType(field.valueType)) return temporalFilterIsValid(filter, field.valueType);
  if (["contains", "startsWith"].includes(filter.operator)) {
    return (
      filter.value?.kind === "text" && ["text", "url", "richText", "address", "channels"].includes(field.valueType)
    );
  }
  const values = filter.values ?? (filter.value ? [filter.value] : []);
  if (
    field.valueType === "select" &&
    values.some((value) => value.kind !== "select" || !field.options.some((option) => option.id === value.value))
  )
    return false;
  if (["in", "notIn", "all"].includes(filter.operator))
    return filter.values !== undefined && filter.values.every((value) => scalarMatchesType(value, field.valueType));
  if (["empty", "notEmpty"].includes(filter.operator)) return true;
  return filter.value !== undefined && filter.value !== null && scalarMatchesType(filter.value, field.valueType);
}

export function invalidRecordQueryBasePart(query: RecordQueryBase, model: RecordModel): RecordQueryBasePart | null {
  if (query.includeIdentities && !recordChannelsEnabled(model, query.typeId)) return "includeIdentities";
  if ((query.groupPage || query.groupSummaries) && !query.grouping) return "grouping";
  if (query.grouping && !resolveRecordGrouping(query.typeId, query.grouping, model)) return "grouping";
  const fields = new Map(
    model.fields.filter((field) => field.typeId === query.typeId && !field.archived).map((field) => [field.id, field]),
  );
  if (query.fields?.some((fieldId) => !fields.has(fieldId))) return "fields";
  const summaries = new Set<string>();
  for (const summary of query.groupSummaries ?? []) {
    const field = fields.get(summary.fieldId);
    const key = `${summary.fieldId}:${summary.aggregation}`;
    if (!field || !["number", "currency"].includes(field.valueType) || summaries.has(key)) return "groupSummaries";
    summaries.add(key);
  }
  for (const filter of query.filters) {
    if (RecordSystemColumnSchema.safeParse(filter.fieldId).success) {
      const member = filter.fieldId === "system:assignedTo";
      const allowed = member
        ? ["eq", "ne", "in", "notIn", "empty", "notEmpty"]
        : recordFilterOperators({ valueType: "dateTime", multiple: false });
      if (!allowed.includes(filter.operator)) return "filters";
      if (!member) {
        if (!temporalFilterIsValid(filter, "dateTime")) return "filters";
        continue;
      }
      if (["empty", "notEmpty"].includes(filter.operator)) continue;
      const values = ["in", "notIn"].includes(filter.operator)
        ? filter.values
        : filter.value
          ? [filter.value]
          : undefined;
      if (!values || values.some((value) => !scalarMatchesType(value, member ? "member" : "dateTime")))
        return "filters";
      continue;
    }
    const field = fields.get(filter.fieldId);
    if (!field || !recordFieldFilterIsValid(filter, field)) return "filters";
  }
  for (const sort of query.sort) {
    if (sort.fieldId === "system:createdAt" || sort.fieldId === "system:updatedAt") continue;
    if (sort.fieldId === MANUAL_ORDER_SORT_KEY) {
      if (sort.direction !== "asc") return "sort";
      continue;
    }
    const field = fields.get(sort.fieldId);
    if (!field || !isRecordSortField(field)) return "sort";
  }
  for (const filter of query.relationships) {
    const relation = model.relationships.find((relation) => relation.id === filter.relationId && !relation.archived);
    if (!relation || (filter.direction === "outgoing" ? relation.sourceTypeId : relation.targetTypeId) !== query.typeId)
      return "relationships";
  }
  for (const filter of query.relatedFilters ?? []) {
    let typeId = query.typeId;
    for (const step of filter.path) {
      const relation = model.relationships.find((relation) => relation.id === step.relationId && !relation.archived);
      if (!relation || (step.direction === "outgoing" ? relation.sourceTypeId : relation.targetTypeId) !== typeId)
        return "relatedFilters";
      typeId = step.direction === "outgoing" ? relation.targetTypeId : relation.sourceTypeId;
      if (!model.types.some((type) => type.id === typeId && !type.archived)) return "relatedFilters";
    }
    if (
      invalidRecordQueryBasePart(
        RecordQueryBaseSchema.parse({
          typeId,
          filters: filter.filters,
          relationships: filter.relationships,
          search: filter.search,
        }),
        model,
      )
    )
      return "relatedFilters";
  }
  const selections = new Set<string>();
  const paths = model.types.find((type) => type.id === query.typeId)?.relationshipPaths ?? [];
  const selectedPaths = new Set<string>();
  if ((query.includePaths?.length ?? 0) + (query.includeRelationships?.length ?? 0) > 32) return "includePaths";
  for (const selection of query.includePaths ?? []) {
    const definition = paths.find((path) => path.id === selection.pathId && !path.archived);
    const steps = definition && resolveRecordPath(query.typeId, definition.path, model);
    if (
      selectedPaths.has(selection.pathId) ||
      !steps ||
      steps.some((step) => !model.types.some((type) => type.id === step.typeId && !type.archived))
    )
      return "includePaths";
    selectedPaths.add(selection.pathId);
  }
  for (const selection of query.includeRelationships ?? []) {
    const key = `${selection.relationId}:${selection.direction}`;
    if (selections.has(key)) return "includeRelationships";
    selections.add(key);
    const relation = model.relationships.find((relation) => relation.id === selection.relationId && !relation.archived);
    if (
      !relation ||
      (selection.direction === "outgoing" ? relation.sourceTypeId : relation.targetTypeId) !== query.typeId
    )
      return "includeRelationships";
  }
  return null;
}

type QueryParts = Pick<RecordQueryBase, "filters" | "relationships" | "relatedFilters">;

export function keepValidQueryParts<T extends Partial<QueryParts> & { typeId: string; contribution?: never }>(
  query: T,
  model: RecordModel,
): T {
  const parsed = RecordQueryBaseSchema.parse(query);
  const empty = { ...parsed, filters: [], relationships: [], relatedFilters: [] };
  const keeps = <K extends keyof QueryParts>(key: K) =>
    (query[key] as unknown[] | undefined)?.filter(
      (item) => !invalidRecordQueryBasePart({ ...empty, [key]: [item] }, model),
    );
  return {
    ...query,
    filters: keeps("filters") ?? [],
    relationships: keeps("relationships") ?? [],
    ...(query.relatedFilters ? { relatedFilters: keeps("relatedFilters") } : {}),
  };
}
