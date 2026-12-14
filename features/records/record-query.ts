import { unwindFailure } from "@/core/validation/failure-unwind";
import { z } from "zod";
import { recordChannelsEnabled, recordChannelsField } from "./record-channels";
import { Prisma } from "@/generated/prisma";
import { CustomErrorCode } from "@/core/validation/validation.types";

import type { CalculationExpression, RecordField, RecordModel, RecordScalar } from "./record-model.schema";
import type { RecordAccessMap, RecordQuery, RecordReadScope } from "./record-query.schema";
import { RecordSystemColumnSchema } from "./record-column.schema";
import { RecordQuerySchema } from "./record-query.schema";
import { isTemporalRecordType } from "./record-temporal-filter";
import { recordCollation } from "./record-collation";
import { MANUAL_ORDER_SORT_KEY } from "./record-column.schema";
import { recordManualOrderKey } from "./record-rank";
import { recordFileContentMatch } from "@/features/record-file-index/record-file-content-query";
import { compileRecordMeasure } from "./record-measure";

function alias(index: number): Prisma.Sql {
  return Prisma.raw(`"record_${index}"`);
}

export function recordReadPredicate(
  companyId: string,
  scope: RecordReadScope,
  record: Prisma.Sql,
  depth = 0,
): Prisma.Sql {
  if (scope.parent) {
    const parent = Prisma.raw(`"access_parent_${depth}"`);
    const link = Prisma.raw(`"access_link_${depth}"`);
    return Prisma.sql`EXISTS (SELECT 1 FROM "RecordLink" ${link}
      JOIN LATERAL (SELECT ${parent}.id FROM "CrmRecord" ${parent}
        WHERE ${parent}."companyId" = ${companyId} AND ${parent}."typeId" = ${scope.parent.typeId}
        AND ${parent}.id = ${link}."targetId" AND ${parent}."deletedAt" IS NULL
        AND ${recordReadPredicate(companyId, scope.parent.scope, parent, depth + 1)} OFFSET 0) ${parent} ON TRUE
      WHERE ${link}."companyId" = ${companyId} AND ${link}."relationId" = ${scope.parent.relationId} AND ${link}."deletedAt" IS NULL
      AND ${link}."sourceTypeId" = ${record}."typeId" AND ${link}."targetTypeId" = ${scope.parent.typeId}
      AND ${link}."sourceId" = ${record}.id OFFSET 0)`;
  }
  if (scope.access === "all") return Prisma.sql`TRUE`;
  if (scope.access === "none") return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (SELECT 1 FROM "RecordAssignment" assignment WHERE assignment."companyId" = ${companyId} AND assignment."typeId" = ${record}."typeId" AND assignment."recordId" = ${record}."id" AND assignment."userId" = ${scope.userId})`;
}

export function fieldReadPredicate(
  companyId: string,
  field: RecordField,
  model: RecordModel,
  access: RecordAccessMap,
  root = alias(0),
): Prisma.Sql {
  const fullyReadable = (scope: RecordReadScope | undefined, depth = 0): boolean =>
    Boolean(
      scope && depth <= 12 && scope.access === "all" && (!scope.parent || fullyReadable(scope.parent.scope, depth + 1)),
    );
  if (model.types.every((type) => fullyReadable(access.get(type.id)))) return Prisma.sql`TRUE`;
  const fields = new Map(model.fields.map((definition) => [definition.id, definition]));
  const relations = new Map(model.relationships.map((definition) => [definition.id, definition]));
  let sequence = 0;
  const visited = new Map<Prisma.Sql, Set<string>>();
  let cost = 0;
  const capturedPredicate = (definition: RecordField, record: Prisma.Sql): Prisma.Sql => {
    const source = alias(++sequence);
    const dependency = Prisma.raw(`"dependency_${sequence}"`);
    const permitted = [...access]
      .filter(([, scope]) => scope.access !== "none")
      .map(
        ([typeId, scope]) =>
          Prisma.sql`(${source}."typeId" = ${typeId} AND ${recordReadPredicate(companyId, scope, source)})`,
      );
    return Prisma.sql`NOT EXISTS (SELECT 1 FROM "RecordValueDependency" ${dependency}
      WHERE ${dependency}."companyId" = ${companyId} AND ${dependency}."typeId" = ${record}."typeId" AND ${dependency}."recordId" = ${record}."id" AND ${dependency}."fieldId" = ${definition.id}
      AND NOT EXISTS (SELECT 1 FROM "CrmRecord" ${source} WHERE ${source}."companyId" = ${companyId} AND ${source}."typeId" = ${dependency}."sourceTypeId" AND ${source}."id" = ${dependency}."sourceId" AND (${permitted.length ? Prisma.join(permitted, " OR ") : Prisma.sql`FALSE`})))`;
  };
  const readableField = (definition: RecordField, record: Prisma.Sql): Prisma.Sql => {
    if (++cost > 2048) throw unwindFailure(CustomErrorCode.recordCalculationBudget);
    if (definition.publishedSummary) return Prisma.sql`TRUE`;
    const fields = visited.get(record) ?? new Set<string>();
    if (fields.has(definition.id)) return Prisma.sql`TRUE`;
    fields.add(definition.id);
    visited.set(record, fields);
    const captured = capturedPredicate(definition, record);
    if (definition.behavior.kind === "input" || definition.behavior.kind === "snapshot") return captured;
    return Prisma.sql`(${captured} AND ${expressionPredicate(definition.behavior.expression, definition.typeId, record)})`;
  };
  const expressionPredicate = (expression: CalculationExpression, typeId: string, record: Prisma.Sql): Prisma.Sql => {
    if (expression.kind === "literal") return Prisma.sql`TRUE`;
    if (expression.kind === "field" || expression.kind === "optionAttribute") {
      const dependency = fields.get(expression.fieldId);
      if (!dependency || dependency.typeId !== typeId) return Prisma.sql`FALSE`;
      return readableField(dependency, record);
    }
    if (expression.kind === "operation") {
      return Prisma.sql`(${Prisma.join(
        expression.arguments.map((argument) => expressionPredicate(argument, typeId, record)),
        " AND ",
      )})`;
    }
    const relation = relations.get(expression.relationId);
    if (!relation) return Prisma.sql`FALSE`;
    const outgoing = expression.direction === "outgoing";
    const targetTypeId = outgoing ? relation.targetTypeId : relation.sourceTypeId;
    const scope = access.get(targetTypeId);
    if (!scope || scope.access === "none") return Prisma.sql`FALSE`;
    const target = alias(++sequence);
    const link = Prisma.raw(`"link_${sequence}"`);
    const sourceId = outgoing ? Prisma.sql`${link}."sourceId"` : Prisma.sql`${link}."targetId"`;
    const targetId = outgoing ? Prisma.sql`${link}."targetId"` : Prisma.sql`${link}."sourceId"`;
    const accessPredicate = recordReadPredicate(companyId, scope, target);
    const dependencyPredicate = expressionPredicate(expression.expression, targetTypeId, target);
    return Prisma.sql`NOT EXISTS (
      SELECT 1 FROM "RecordLink" ${link}
      JOIN "CrmRecord" ${target} ON ${target}."companyId" = ${companyId} AND ${target}."typeId" = ${targetTypeId} AND ${target}."id" = ${targetId}
      WHERE ${link}."companyId" = ${companyId} AND ${link}."relationId" = ${relation.id} AND ${link}."deletedAt" IS NULL
      AND ${sourceId} = ${record}."id" AND NOT (${accessPredicate} AND ${dependencyPredicate})
    )`;
  };
  return readableField(field, root);
}

const RICH_TEXT_NODES = Prisma.sql`jsonb_path_query(value."jsonValue", 'strict $.**.text') node(text)`;

function storageColumn(field: RecordField): Prisma.Sql {
  if (field.multiple || field.valueType === "file") return Prisma.sql`array_to_string(value."textListValue", ',')`;
  if (["number", "currency"].includes(field.valueType)) return Prisma.sql`value."decimalValue"`;
  if (["date", "dateTime"].includes(field.valueType)) return Prisma.sql`value."instantValue"`;
  if (field.valueType === "boolean") return Prisma.sql`value."booleanValue"`;
  return Prisma.sql`value."textValue"`;
}

function scalarParameter(value: RecordScalar): Prisma.Sql {
  switch (value.kind) {
    case "decimal":
      return Prisma.sql`${value.value}::numeric`;
    case "boolean":
      return Prisma.sql`${value.value}::boolean`;
    case "date":
    case "dateTime":
      return Prisma.sql`(${value.value}::timestamptz AT TIME ZONE 'UTC')`;
    case "textList":
      throw new Error("Collection filters must use an element value");
    case "range":
    case "richText":
    case "file":
    case "address":
      throw new Error("Range, document, file and address query values must be rejected before compilation");
    default:
      return Prisma.sql`${value.value}`;
  }
}

type TemporalZone = { timeZone: string; calendarDate: boolean };

const UTC_INSTANTS: TemporalZone = { timeZone: "UTC", calendarDate: false };

function relativeCutoff(days: string, { timeZone, calendarDate }: TemporalZone): Prisma.Sql {
  const zone = Prisma.sql`${timeZone}::text`;
  const localMidnight = Prisma.sql`(date_trunc('day', transaction_timestamp() AT TIME ZONE ${zone}) - ${days}::integer * INTERVAL '1 day')`;
  return calendarDate ? localMidnight : Prisma.sql`((${localMidnight} AT TIME ZONE ${zone}) AT TIME ZONE 'UTC')`;
}

function temporalFilter(
  filter: RecordQuery["filters"][number],
  start: Prisma.Sql,
  end = start,
  zone: TemporalZone = UTC_INSTANTS,
): Prisma.Sql {
  if (filter.operator === "inLastDays" || filter.operator === "notInLastDays") {
    if (filter.value?.kind !== "decimal") throw new Error("Relative date filter requires a day count");
    const cutoff = relativeCutoff(filter.value.value, zone);
    return filter.operator === "inLastDays" ? Prisma.sql`${end} >= ${cutoff}` : Prisma.sql`${end} < ${cutoff}`;
  }
  if (filter.operator === "between" || filter.operator === "overlaps") {
    const [from, until] = filter.values ?? [];
    if (!from || !until) throw new Error("Date window requires two endpoints");
    return filter.operator === "between"
      ? Prisma.sql`(${start} >= ${scalarParameter(from)} AND ${end} <= ${scalarParameter(until)})`
      : Prisma.sql`(COALESCE(${start}, ${end}) <= ${scalarParameter(until)} AND COALESCE(${end}, ${start}) >= ${scalarParameter(from)})`;
  }
  if (filter.operator === "in" || filter.operator === "notIn") {
    const choices = filter.values ?? [];
    const matches = choices.length
      ? Prisma.sql`${start} IN (${Prisma.join(choices.map(scalarParameter))})`
      : Prisma.sql`FALSE`;
    return filter.operator === "notIn" ? Prisma.sql`NOT COALESCE(${matches}, FALSE)` : matches;
  }
  if (!filter.value) throw new Error("Date comparison requires a point");
  if (filter.operator === "contains")
    return Prisma.sql`(${start} <= ${scalarParameter(filter.value)} AND ${end} >= ${scalarParameter(filter.value)})`;
  if (filter.operator === "ne") return Prisma.sql`NOT COALESCE(${start} = ${scalarParameter(filter.value)}, FALSE)`;
  const operators = { eq: "=", gt: ">", gte: ">=", lt: "<", lte: "<=" } as const;
  if (!(filter.operator in operators)) throw new Error("Date filter must be validated before compilation");
  const expression = ["lt", "lte"].includes(filter.operator) ? end : start;
  return Prisma.sql`${expression} ${Prisma.raw(operators[filter.operator as keyof typeof operators])} ${scalarParameter(filter.value)}`;
}

function systemFilter(
  companyId: string,
  filter: RecordQuery["filters"][number],
  record: Prisma.Sql,
  timeZone = "UTC",
): Prisma.Sql {
  const assigned = filter.fieldId === "system:assignedTo";
  const empty = filter.operator === "empty" || filter.operator === "notEmpty";
  if (assigned) {
    const values = ["in", "notIn"].includes(filter.operator)
      ? (filter.values ?? [])
      : filter.value
        ? [filter.value]
        : [];
    const selection = empty
      ? Prisma.sql`TRUE`
      : values.length
        ? Prisma.sql`assignment."userId" IN (${Prisma.join(values.map(scalarParameter))})`
        : Prisma.sql`FALSE`;
    const exists = Prisma.sql`EXISTS (SELECT 1 FROM "RecordAssignment" assignment WHERE assignment."companyId" = ${companyId} AND assignment."typeId" = ${record}."typeId" AND assignment."recordId" = ${record}.id AND ${selection})`;
    return ["ne", "notIn", "empty"].includes(filter.operator) ? Prisma.sql`NOT (${exists})` : exists;
  }
  const expression =
    filter.fieldId === "system:createdAt" ? Prisma.sql`${record}."createdAt"` : Prisma.sql`${record}."updatedAt"`;
  if (empty) return filter.operator === "empty" ? Prisma.sql`FALSE` : Prisma.sql`TRUE`;
  return temporalFilter(filter, expression, expression, { timeZone, calendarDate: false });
}

export function compileRecordQuery(
  companyId: string,
  query: RecordQuery,
  model: RecordModel,
  access: RecordAccessMap,
  memberScope: RecordReadScope = { userId: "", access: "none" },
): { ids: Prisma.Sql; count: Prisma.Sql; matching: Prisma.Sql; ordered: Prisma.Sql } {
  const record = alias(0);
  const fields = new Map(
    model.fields.filter((field) => field.typeId === query.typeId && !field.archived).map((field) => [field.id, field]),
  );
  const scope = access.get(query.typeId) ?? {
    userId: "",
    access: "none" as const,
  };
  const scalar = (field: RecordField) =>
    Prisma.sql`(SELECT ${storageColumn(field)} FROM "RecordValue" value WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}."id" AND value."fieldId" = ${field.id} AND value."state" = 'value')`;
  const conditions: Prisma.Sql[] = [
    Prisma.sql`${record}."companyId" = ${companyId}`,
    Prisma.sql`${record}."typeId" = ${query.typeId}`,
    Prisma.sql`${record}."deletedAt" IS NULL`,
    recordReadPredicate(companyId, scope, record),
  ];
  let searchSource = Prisma.empty;
  if (query.search) {
    const inSearch = (field: { id: string }) => !query.searchFields || query.searchFields.includes(field.id);
    const searchable = [...fields.values()].filter(
      (field) => ["text", "url", "address"].includes(field.valueType) && inSearch(field),
    );
    const search = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
    const matches: Prisma.Sql[] = [];
    const searchRecord = Prisma.sql`search_record`;
    const searchRecordSource = Prisma.sql`JOIN LATERAL (
      SELECT id, "typeId" FROM "CrmRecord"
      WHERE "companyId" = ${companyId} AND "typeId" = ${query.typeId} AND id = value."recordId"
      OFFSET 0
    ) ${searchRecord} ON TRUE`;
    const scalarFields = searchable.filter((field) => !field.multiple);
    if (scalarFields.length) {
      const permitted = scalarFields.map(
        (field) =>
          Prisma.sql`(value."fieldId" = ${field.id} AND ${fieldReadPredicate(companyId, field, model, access, searchRecord)})`,
      );
      matches.push(Prisma.sql`WITH scalar_matches AS MATERIALIZED (
        SELECT "recordId", "fieldId" FROM "RecordValue"
        WHERE "companyId" = ${companyId} AND "typeId" = ${query.typeId}
          AND state = 'value' AND "textValue" ILIKE ${search}
      )
        SELECT value."recordId" AS id FROM scalar_matches value
        ${searchRecordSource}
        WHERE (${Prisma.join(permitted, " OR ")})`);
    }
    const collectionFields = searchable.filter((field) => field.multiple);
    if (collectionFields.length) {
      const permitted = collectionFields.map(
        (field) =>
          Prisma.sql`(value."fieldId" = ${field.id} AND ${fieldReadPredicate(companyId, field, model, access, searchRecord)})`,
      );
      matches.push(Prisma.sql`SELECT value."recordId" AS id FROM "RecordValue" value
        ${searchRecordSource}
        CROSS JOIN LATERAL UNNEST(value."textListValue") element
        WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId}
          AND value.state = 'value'
          AND element ILIKE ${search} AND (${Prisma.join(permitted, " OR ")})`);
    }
    if (z.uuid().safeParse(query.search).success) {
      matches.push(Prisma.sql`SELECT id FROM "CrmRecord"
        WHERE "companyId" = ${companyId} AND "typeId" = ${query.typeId} AND id = ${query.search}`);
    }
    const fileFields = [...fields.values()].filter((field) => field.valueType === "file" && inSearch(field));
    if (fileFields.length) {
      const permitted = fileFields.map(
        (field) =>
          Prisma.sql`(value."fieldId" = ${field.id} AND ${fieldReadPredicate(companyId, field, model, access, searchRecord)})`,
      );
      const listed = Prisma.sql`EXISTS (SELECT 1 FROM "RecordValue" listed WHERE listed."companyId" = ${companyId}
        AND listed."typeId" = ${query.typeId} AND listed."recordId" = value."recordId"
        AND listed."fieldId" = value."fieldId" AND listed.state = 'value' AND value.id = ANY(listed."textListValue"))`;
      matches.push(Prisma.sql`SELECT value."recordId" AS id FROM "RecordFile" value
        ${searchRecordSource}
        WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value.status = 'ready'
          AND value.name ILIKE ${search} AND ${listed} AND (${Prisma.join(permitted, " OR ")})`);
      const content = recordFileContentMatch(query.search, Prisma.sql`chunk`);
      if (content) {
        matches.push(Prisma.sql`SELECT value."recordId" AS id FROM "RecordFile" value
          ${searchRecordSource}
          WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value.status = 'ready'
            AND EXISTS (SELECT 1 FROM "RecordFileChunk" chunk
              WHERE chunk."companyId" = ${companyId} AND chunk."fileId" = value.id AND ${content})
            AND ${listed} AND (${Prisma.join(permitted, " OR ")})`);
      }
    }
    const richTextFields = [...fields.values()].filter((field) => field.valueType === "richText" && inSearch(field));
    if (richTextFields.length) {
      const permitted = richTextFields.map(
        (field) =>
          Prisma.sql`(value."fieldId" = ${field.id} AND ${fieldReadPredicate(companyId, field, model, access, searchRecord)})`,
      );
      matches.push(Prisma.sql`SELECT value."recordId" AS id FROM "RecordValue" value
        ${searchRecordSource}
        WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId}
          AND value."fieldId" IN (${Prisma.join(richTextFields.map((field) => field.id))})
          AND value.state = 'value'
          AND EXISTS (SELECT 1 FROM ${RICH_TEXT_NODES} WHERE node.text #>> '{}' ILIKE ${search})
          AND (${Prisma.join(permitted, " OR ")})`);
    }
    const channels = recordChannelsField(model, query.typeId);
    if (recordChannelsEnabled(model, query.typeId) && channels && inSearch(channels)) {
      matches.push(Prisma.sql`SELECT association."recordId" AS id FROM "RecordIdentityLink" association
        JOIN "RecordIdentity" identity ON identity."companyId" = ${companyId} AND identity.id = association."identityId"
        WHERE association."companyId" = ${companyId} AND association."typeId" = ${query.typeId}
        AND (identity.value ILIKE ${search} OR identity."messagingId" ILIKE ${search})`);
    }
    if (matches.length) {
      searchSource = Prisma.sql`WITH search_candidates AS MATERIALIZED (${Prisma.join(matches, " UNION ")})`;
      conditions.push(Prisma.sql`${record}.id IN (SELECT id FROM search_candidates)`);
    } else conditions.push(Prisma.sql`FALSE`);
  }
  for (const filter of query.filters) {
    if (RecordSystemColumnSchema.safeParse(filter.fieldId).success) {
      conditions.push(systemFilter(companyId, filter, record, query.timeZone));
      continue;
    }
    const field = fields.get(filter.fieldId);
    if (!field) throw new Error("Query field must be validated before compilation");
    conditions.push(fieldReadPredicate(companyId, field, model, access, record));
    const expression = scalar(field);
    if (field.valueType === "channels") {
      const linked = (match: Prisma.Sql) =>
        Prisma.sql`EXISTS (SELECT 1 FROM "RecordIdentityLink" association JOIN "RecordIdentity" identity ON identity."companyId" = ${companyId} AND identity.id = association."identityId" WHERE association."companyId" = ${companyId} AND association."typeId" = ${query.typeId} AND association."recordId" = ${record}.id ${match})`;
      if (filter.operator === "empty") conditions.push(Prisma.sql`NOT ${linked(Prisma.empty)}`);
      else if (filter.operator === "notEmpty") conditions.push(linked(Prisma.empty));
      else if ((filter.operator === "contains" || filter.operator === "startsWith") && filter.value?.kind === "text") {
        const pattern = `${filter.operator === "contains" ? "%" : ""}${filter.value.value.replace(/[\\%_]/g, "\\$&")}%`;
        conditions.push(linked(Prisma.sql`AND identity.value ILIKE ${pattern}`));
      } else throw new Error("Contact details query must be validated before compilation");
      continue;
    }
    if (filter.operator === "empty" || filter.operator === "notEmpty") {
      const valueState = Prisma.sql`(SELECT value.state FROM "RecordValue" value WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}.id AND value."fieldId" = ${field.id})`;
      conditions.push(
        filter.operator === "empty"
          ? Prisma.sql`COALESCE(${valueState}, 'missing') = 'missing'`
          : Prisma.sql`${valueState} = 'value'`,
      );
      continue;
    }
    if (isTemporalRecordType(field.valueType)) {
      const endpoint = (column: "rangeStart" | "rangeEnd") =>
        Prisma.sql`(SELECT value.${Prisma.raw(`"${column}"`)} FROM "RecordValue" value WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}.id AND value."fieldId" = ${field.id} AND value.state = 'value')`;
      const range = field.valueType === "dateRange" || field.valueType === "dateTimeRange";
      conditions.push(
        temporalFilter(filter, range ? endpoint("rangeStart") : expression, range ? endpoint("rangeEnd") : expression, {
          timeZone: query.timeZone ?? "UTC",
          calendarDate: field.valueType === "date" || field.valueType === "dateRange",
        }),
      );
      continue;
    }
    if (
      filter.operator === "between" ||
      filter.operator === "overlaps" ||
      filter.operator === "inLastDays" ||
      filter.operator === "notInLastDays"
    )
      throw new Error("Temporal operator requires a date field");
    if (field.valueType === "select" && field.multiple) {
      if (filter.operator !== "in" && filter.operator !== "notIn" && filter.operator !== "all")
        throw new Error("Multiple choice query must be validated before compilation");
      const ids = (filter.values ?? []).flatMap((value) => (value.kind === "select" ? [value.value] : []));
      const chosen = ids.length ? Prisma.sql`ARRAY[${Prisma.join(ids)}]::text[]` : Prisma.sql`ARRAY[]::text[]`;
      const holds = Prisma.sql`EXISTS (SELECT 1 FROM "RecordValue" value WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}.id AND value."fieldId" = ${field.id} AND value.state = 'value' AND value."textListValue" ${Prisma.raw(filter.operator === "all" ? "@>" : "&&")} ${chosen})`;
      conditions.push(filter.operator === "notIn" ? Prisma.sql`NOT (${holds})` : holds);
      continue;
    }
    if (filter.operator === "in" || filter.operator === "notIn") {
      const choices = (filter.values ?? []).map((value) => {
        const currency =
          value.kind === "decimal" && value.currency
            ? Prisma.sql`AND EXISTS (SELECT 1 FROM "RecordValue" amount WHERE amount."companyId" = ${companyId} AND amount."typeId" = ${query.typeId} AND amount."recordId" = ${record}.id AND amount."fieldId" = ${field.id} AND amount.currency = ${value.currency})`
            : Prisma.empty;
        return Prisma.sql`(${expression} = ${scalarParameter(value)} ${currency})`;
      });
      const matches = choices.length ? Prisma.sql`(${Prisma.join(choices, " OR ")})` : Prisma.sql`FALSE`;
      conditions.push(filter.operator === "in" ? matches : Prisma.sql`NOT COALESCE(${matches}, FALSE)`);
      continue;
    }
    if (!filter.value) throw new Error("Query comparison requires a value");
    if (field.multiple) {
      if (filter.value.kind !== "text") throw new Error("Collection query requires a text element");
      const operand = filter.value.value;
      const exact = Prisma.sql`EXISTS (SELECT 1 FROM "RecordValue" value WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}.id AND value."fieldId" = ${field.id} AND value."textListValue" @> ARRAY[${operand}]::text[])`;
      if (filter.operator === "eq" || filter.operator === "ne") {
        conditions.push(filter.operator === "ne" ? Prisma.sql`NOT (${exact})` : exact);
        continue;
      }
      if (filter.operator === "contains" || filter.operator === "startsWith") {
        const pattern = `${filter.operator === "contains" ? "%" : ""}${operand.replace(/[\\%_]/g, "\\$&")}%`;
        conditions.push(
          Prisma.sql`EXISTS (SELECT 1 FROM "RecordValue" value CROSS JOIN LATERAL unnest(value."textListValue") element(text) WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}.id AND value."fieldId" = ${field.id} AND value.state = 'value' AND element.text ILIKE ${pattern})`,
        );
        continue;
      }
    }
    if (field.valueType === "richText") {
      if (filter.operator !== "contains" || filter.value.kind !== "text")
        throw new Error("Formatted text query must be validated before compilation");
      const pattern = `%${filter.value.value.replace(/[\\%_]/g, "\\$&")}%`;
      conditions.push(
        Prisma.sql`EXISTS (SELECT 1 FROM "RecordValue" value CROSS JOIN LATERAL ${RICH_TEXT_NODES} WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}.id AND value."fieldId" = ${field.id} AND value.state = 'value' AND node.text #>> '{}' ILIKE ${pattern})`,
      );
      continue;
    }
    if (filter.operator === "contains" || filter.operator === "startsWith") {
      if (filter.value.kind !== "text") throw new Error("Text query must be validated before compilation");
      const pattern = `${filter.operator === "contains" ? "%" : ""}${filter.value.value.replace(/[\\%_]/g, "\\$&")}%`;
      conditions.push(Prisma.sql`${expression} ILIKE ${pattern}`);
      continue;
    }
    const operators = {
      eq: "=",
      ne: "=",
      gt: ">",
      gte: ">=",
      lt: "<",
      lte: "<=",
    } as const;
    const currency =
      filter.value.kind === "decimal" && filter.value.currency
        ? Prisma.sql`AND EXISTS (SELECT 1 FROM "RecordValue" value WHERE value."companyId" = ${companyId} AND value."typeId" = ${query.typeId} AND value."recordId" = ${record}."id" AND value."fieldId" = ${field.id} AND value."currency" = ${filter.value.currency})`
        : Prisma.empty;
    if (filter.operator === "all") throw new Error("Only multiple choice fields support the all operator");
    const comparison = Prisma.sql`(${expression} ${Prisma.raw(operators[filter.operator])} ${scalarParameter(filter.value)} ${currency})`;
    conditions.push(filter.operator === "ne" ? Prisma.sql`NOT COALESCE(${comparison}, FALSE)` : comparison);
  }
  for (const [index, filter] of query.relationships.entries()) {
    const relation = model.relationships.find((relation) => relation.id === filter.relationId && !relation.archived);
    if (!relation) throw new Error("Relationship query must be validated before compilation");
    const outgoing = filter.direction === "outgoing";
    const typeId = outgoing ? relation.targetTypeId : relation.sourceTypeId;
    const target = Prisma.raw(`"filter_target_${index}"`);
    const link = Prisma.raw(`"filter_link_${index}"`);
    const sourceId = outgoing ? Prisma.sql`${link}."sourceId"` : Prisma.sql`${link}."targetId"`;
    const targetId = outgoing ? Prisma.sql`${link}."targetId"` : Prisma.sql`${link}."sourceId"`;
    const scope = access.get(typeId) ?? { userId: "", access: "none" as const };
    const selected =
      filter.recordIds === null
        ? Prisma.sql`TRUE`
        : filter.recordIds.length
          ? Prisma.sql`${target}.id IN (${Prisma.join(filter.recordIds)})`
          : Prisma.sql`FALSE`;
    const linked = Prisma.sql`FROM "RecordLink" ${link} JOIN "CrmRecord" ${target} ON ${target}."companyId" = ${companyId} AND ${target}."typeId" = ${typeId} AND ${target}.id = ${targetId} AND ${target}."deletedAt" IS NULL WHERE ${link}."companyId" = ${companyId} AND ${link}."relationId" = ${relation.id} AND ${link}."deletedAt" IS NULL AND ${recordReadPredicate(companyId, scope, target)} AND ${selected}`;
    const matching =
      filter.operator === "any" && filter.recordIds?.length
        ? Prisma.sql`${record}.id = ANY(ARRAY(SELECT ${sourceId} ${linked}))`
        : Prisma.sql`EXISTS (SELECT 1 ${linked} AND ${sourceId} = ${record}.id)`;
    conditions.push(filter.operator === "none" ? Prisma.sql`NOT (${matching})` : matching);
  }
  for (const [index, filter] of (query.relatedFilters ?? []).entries()) {
    const steps = filter.path.map((step) => {
      const relation = model.relationships.find((relation) => relation.id === step.relationId && !relation.archived);
      if (!relation) throw new Error("Related filters must be validated before compilation");
      return {
        ...step,
        relation,
        typeId: step.direction === "outgoing" ? relation.targetTypeId : relation.sourceTypeId,
      };
    });
    const last = steps.at(-1);
    if (!last) throw new Error("Related filters require a relationship path");
    const matching =
      filter.filters.length || filter.relationships?.length || filter.search
        ? compileRecordQuery(
            companyId,
            RecordQuerySchema.parse({
              typeId: last.typeId,
              filters: filter.filters,
              relationships: filter.relationships,
              search: filter.search,
              timeZone: query.timeZone,
            }),
            model,
            access,
          ).matching
        : null;
    const joins: Prisma.Sql[] = [];
    const predicates: Prisma.Sql[] = [];
    let parent = record;
    for (const [level, step] of steps.entries()) {
      const target = Prisma.raw(`"related_${index}_${level}"`);
      const link = Prisma.raw(`"related_link_${index}_${level}"`);
      const sourceId = step.direction === "outgoing" ? Prisma.sql`${link}."sourceId"` : Prisma.sql`${link}."targetId"`;
      const targetId = step.direction === "outgoing" ? Prisma.sql`${link}."targetId"` : Prisma.sql`${link}."sourceId"`;
      const scope = access.get(step.typeId) ?? { userId: "", access: "none" as const };
      const endpoint = Prisma.sql`${link}."companyId" = ${companyId} AND ${link}."relationId" = ${step.relation.id} AND ${link}."deletedAt" IS NULL
        AND ${link}."sourceTypeId" = ${step.relation.sourceTypeId} AND ${link}."targetTypeId" = ${step.relation.targetTypeId}
        AND ${sourceId} = ${parent}.id`;
      joins.push(
        level === 0
          ? Prisma.sql`LATERAL (SELECT * FROM "RecordLink" ${link} WHERE ${endpoint} OFFSET 0) ${link}`
          : Prisma.sql`JOIN LATERAL (SELECT * FROM "RecordLink" ${link} WHERE ${endpoint} OFFSET 0) ${link} ON TRUE`,
        Prisma.sql`JOIN LATERAL (SELECT * FROM "CrmRecord" ${target} WHERE ${target}."companyId" = ${companyId}
          AND ${target}."typeId" = ${step.typeId} AND ${target}.id = ${targetId} AND ${target}."deletedAt" IS NULL LIMIT 1) ${target} ON TRUE`,
      );
      predicates.push(recordReadPredicate(companyId, scope, target));
      parent = target;
    }
    if (matching) predicates.push(Prisma.sql`${parent}.id IN (${matching})`);
    if (filter.recordIds !== undefined) {
      predicates.push(
        filter.recordIds.length ? Prisma.sql`${parent}.id IN (${Prisma.join(filter.recordIds)})` : Prisma.sql`FALSE`,
      );
    }
    const related = Prisma.sql`EXISTS (SELECT 1 FROM ${Prisma.join(joins, " ")} WHERE ${Prisma.join(predicates, " AND ")})`;
    conditions.push(filter.operator === "none" ? Prisma.sql`NOT (${related})` : related);
  }
  if (query.contribution) {
    const { measure, group } = query.contribution;
    conditions.push(
      Prisma.sql`${record}.id IN (${compileRecordMeasure(
        companyId,
        group ? measure : { ...measure, groupBy: null },
        model,
        access,
        group,
      )})`,
    );
  }
  const ordering = query.sort.map((sort) => {
    if (sort.fieldId === MANUAL_ORDER_SORT_KEY) return Prisma.sql`${recordManualOrderKey(record)} ASC`;
    if (sort.fieldId === "system:createdAt" || sort.fieldId === "system:updatedAt") {
      const column =
        sort.fieldId === "system:createdAt" ? Prisma.sql`${record}."createdAt"` : Prisma.sql`${record}."updatedAt"`;
      return Prisma.sql`${column} ${Prisma.raw(sort.direction === "asc" ? "ASC" : "DESC")}`;
    }
    const field = fields.get(sort.fieldId);
    if (!field) throw new Error("Sort field must be validated before compilation");
    const collation = ["text", "url", "select", "member", "address"].includes(field.valueType)
      ? Prisma.sql`COLLATE ${recordCollation(query.locale)}`
      : Prisma.empty;
    const visibleMember =
      memberScope.access === "all"
        ? Prisma.sql`TRUE`
        : memberScope.access === "own"
          ? Prisma.sql`member.id = ${memberScope.userId}`
          : Prisma.sql`FALSE`;
    const expression =
      field.valueType === "select"
        ? Prisma.sql`array_position(ARRAY[${field.options.length ? Prisma.join(field.options.map((option) => option.id)) : Prisma.empty}]::text[], ${scalar(field)})`
        : field.valueType === "member"
          ? Prisma.sql`(SELECT NULLIF(TRIM(CONCAT_WS(' ', member."firstName", member."lastName")), '') FROM "User" member
            WHERE member."companyId" = ${companyId} AND member.id = ${scalar(field)} AND ${visibleMember})`
          : scalar(field);
    return Prisma.sql`CASE WHEN ${fieldReadPredicate(companyId, field, model, access, record)} THEN ${expression} ELSE NULL END ${field.valueType === "select" ? Prisma.empty : collation} ${Prisma.raw(sort.direction === "asc" ? "ASC" : "DESC")} NULLS LAST`;
  });
  ordering.push(Prisma.sql`${record}."createdAt" DESC`, Prisma.sql`${record}."id" ASC`);
  const source = Prisma.sql`FROM "CrmRecord" ${record} WHERE ${Prisma.join(conditions, " AND ")}`;
  return {
    matching: Prisma.sql`${searchSource} SELECT ${record}."id" ${source}`,
    ordered: Prisma.sql`${searchSource} SELECT ${record}.*, ROW_NUMBER() OVER (ORDER BY ${Prisma.join(ordering, ", ")}) AS ordinal ${source}`,
    ids: Prisma.sql`${searchSource} SELECT ${record}."id" ${source} ORDER BY ${Prisma.join(ordering, ", ")} LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
    count: Prisma.sql`${searchSource} SELECT COUNT(*)::integer AS count ${source}`,
  };
}
