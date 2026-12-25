import { unwindFailure } from "@/core/validation/failure-unwind";
import { recordInvariant } from "./record-invariant";
import { Prisma } from "@/generated/prisma";

import type { RecordModel, RecordField } from "./record-model.schema";
import type { RecordMeasure } from "./record-measure.schema";
import type { RecordAccessMap } from "./record-query.schema";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { compileRecordQueryBase } from "./record-query-base";
import { RecordQueryBaseSchema } from "./record-query-base.schema";
import { recordPathJoins } from "./record-path-query";
import { hasRecordMeasureGroupFilter } from "./record-measure.schema";
import { fieldReadPredicate } from "./record-read-predicate";
import type { RecordContributionGroup } from "./record-contribution.schema";

export type MeasureRow = {
  groupRecordId: string | null;
  groupTypeId: string | null;
  groupFieldId: string | null;
  groupState: string;
  groupValue: Prisma.JsonValue;
  resultState: string;
  resultValue: string | null;
  resultCurrency: string | null;
  count: number;
  total?: boolean;
};

function scalarJson(field: RecordField, value: Prisma.Sql): Prisma.Sql {
  if (field.valueType === "file" || field.valueType === "address")
    throw unwindFailure(CustomErrorCode.recordValueInvalid);
  if (field.multiple)
    return Prisma.sql`jsonb_build_object('kind', 'textList', 'value', to_jsonb(${value}."textListValue"))`;
  if (field.valueType === "currency" || field.valueType === "number")
    return Prisma.sql`jsonb_build_object('kind', 'decimal', 'value', ${value}."decimalValue"::text, 'currency', ${value}.currency)`;
  if (field.valueType === "boolean")
    return Prisma.sql`jsonb_build_object('kind', 'boolean', 'value', ${value}."booleanValue")`;
  if (field.valueType === "date")
    return Prisma.sql`jsonb_build_object('kind', 'date', 'value', to_char(${value}."instantValue", 'YYYY-MM-DD'))`;
  if (field.valueType === "dateTime")
    return Prisma.sql`jsonb_build_object('kind', 'dateTime', 'value', to_char(${value}."instantValue", 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))`;
  if (["richText", "dateRange", "dateTimeRange"].includes(field.valueType))
    throw unwindFailure(CustomErrorCode.recordValueInvalid);
  return Prisma.sql`jsonb_build_object('kind', ${field.valueType === "select" || field.valueType === "member" ? field.valueType : "text"}::text, 'value', ${value}."textValue")`;
}

function eligibleRecords(companyId: string, measure: RecordMeasure, model: RecordModel, access: RecordAccessMap) {
  return compileRecordQueryBase(companyId, RecordQueryBaseSchema.parse(measure.source), model, access).matching;
}

function measureParts(companyId: string, measure: RecordMeasure, model: RecordModel, access: RecordAccessMap) {
  const field = model.fields.find(
    (candidate) =>
      candidate.id === measure.valueFieldId && candidate.typeId === measure.source.typeId && !candidate.archived,
  );
  if (measure.aggregation !== "count" && (!field || !["currency", "number"].includes(field.valueType)))
    throw unwindFailure(CustomErrorCode.recordValueInvalid);
  const joins: Prisma.Sql[] = [];
  let pathReadable = Prisma.sql`TRUE`;
  let group = Prisma.sql`grain`;
  let typeId = measure.source.typeId;
  if (measure.groupBy?.path.length) {
    const path = recordPathJoins(companyId, typeId, measure.groupBy.path, model, access, group, true);
    group = Prisma.sql`group_target`;
    typeId = path.typeId;
    joins.push(Prisma.sql`LEFT JOIN LATERAL (
      SELECT * FROM (
        SELECT reached.*, COUNT(id) OVER () AS "endpointCount", BOOL_OR(blocked) OVER () AS "hasRestricted"
        FROM (
          SELECT DISTINCT ${path.target}.id, ${path.target}."typeId", ${path.restricted} AS blocked
          FROM (SELECT 1) seed ${path.joins}
        ) reached
      ) checked WHERE id IS NOT NULL OR blocked OR ("endpointCount" = 0 AND NOT "hasRestricted")
    ) ${group} ON TRUE`);
    pathReadable = Prisma.sql`NOT COALESCE(${group}.blocked, FALSE)`;
  }
  const groupType = model.types.find((type) => type.id === typeId && !type.archived);
  const systemField = measure.groupBy?.fieldId?.startsWith("system:") ? measure.groupBy.fieldId : null;
  const groupField =
    measure.groupBy && !systemField
      ? model.fields.find(
          (candidate) =>
            candidate.typeId === typeId &&
            candidate.id === (measure.groupBy?.fieldId ?? groupType?.primaryFieldId) &&
            !candidate.archived,
        )
      : undefined;
  if (measure.groupBy && !groupField && !systemField) throw unwindFailure(CustomErrorCode.recordValueInvalid);
  const interval = measure.groupBy?.dateInterval;
  if (
    interval &&
    !(systemField
      ? systemField !== "system:assignedTo"
      : groupField && measure.groupBy?.fieldId && ["date", "dateTime"].includes(groupField.valueType))
  )
    throw unwindFailure(CustomErrorCode.recordMeasureDateIntervalInvalid);
  const groupByRecord = measure.groupBy?.fieldId === null;
  const groupFilter = measure.groupBy?.filter;
  const groupSelection = hasRecordMeasureGroupFilter(measure)
    ? Prisma.sql`${group}.id IN (${compileRecordQueryBase(companyId, RecordQueryBaseSchema.parse({ ...groupFilter, typeId, locale: measure.source.locale, timeZone: measure.source.timeZone }), model, access).matching})`
    : Prisma.sql`TRUE`;
  const groupReadable = groupField
    ? Prisma.sql`(${pathReadable} AND ${fieldReadPredicate(companyId, groupField, model, access, group)})`
    : systemField
      ? Prisma.sql`(${pathReadable})`
      : Prisma.sql`TRUE`;
  const groupFailed = groupField ? Prisma.sql`COALESCE(group_value.state = 'error', FALSE)` : Prisma.sql`FALSE`;
  const bucket = (instant: Prisma.Sql) =>
    Prisma.sql`jsonb_build_object('kind', 'date', 'value', to_char(date_trunc(${interval}::text, ${instant}), 'YYYY-MM-DD'))`;
  const zoned = (instant: Prisma.Sql) =>
    Prisma.sql`((${instant} AT TIME ZONE 'UTC') AT TIME ZONE ${measure.groupBy?.timeZone ?? "UTC"}::text)`;
  let groupValue = Prisma.sql`NULL::jsonb`;
  let groupState = Prisma.sql`'missing'`;
  let groupSort = Prisma.sql`NULL::text`;
  const optionPosition = (option: Prisma.Sql) =>
    groupField?.options.length
      ? Prisma.sql`array_position(ARRAY[${Prisma.join(groupField.options.map((candidate) => candidate.id))}]::text[], ${option})`
      : Prisma.sql`NULL::integer`;
  if (groupField?.valueType === "select" && groupField.multiple) {
    groupValue = Prisma.sql`CASE WHEN ${groupReadable} AND group_option.id IS NOT NULL THEN jsonb_build_object('kind', 'select', 'value', group_option.id) ELSE NULL END`;
    groupState = Prisma.sql`CASE WHEN NOT (${groupReadable}) THEN 'restricted' WHEN group_value.state = 'error' THEN 'error' WHEN group_option.id IS NULL THEN 'missing' ELSE 'value' END`;
    groupSort = optionPosition(Prisma.sql`group_option.id`);
    joins.push(
      Prisma.sql`LEFT JOIN "RecordValue" group_value ON group_value."companyId" = ${companyId} AND group_value."typeId" = ${typeId} AND group_value."recordId" = ${group}.id AND group_value."fieldId" = ${groupField.id}`,
      Prisma.sql`LEFT JOIN LATERAL unnest(CASE WHEN group_value.state = 'value' THEN group_value."textListValue" ELSE ARRAY[]::text[] END) group_option(id) ON TRUE`,
    );
  } else if (groupField) {
    const scalar =
      interval && groupField.valueType === "date"
        ? bucket(Prisma.sql`group_value."instantValue"`)
        : interval
          ? bucket(zoned(Prisma.sql`group_value."instantValue"`))
          : scalarJson(groupField, Prisma.sql`group_value`);
    groupValue = Prisma.sql`CASE WHEN ${groupReadable} AND group_value.state = 'value' THEN ${scalar} ELSE NULL END`;
    groupState = Prisma.sql`CASE WHEN NOT (${groupReadable}) THEN 'restricted' ELSE COALESCE(group_value.state, 'missing') END`;
    if (!interval) {
      if (groupField.valueType === "select") groupSort = optionPosition(Prisma.sql`group_value."textValue"`);
      else if (["number", "currency"].includes(groupField.valueType))
        groupSort = Prisma.sql`group_value."decimalValue"`;
      else if (["date", "dateTime"].includes(groupField.valueType)) groupSort = Prisma.sql`group_value."instantValue"`;
      else if (groupField.valueType === "boolean") groupSort = Prisma.sql`group_value."booleanValue"::integer`;
    }
    joins.push(
      Prisma.sql`LEFT JOIN "RecordValue" group_value ON group_value."companyId" = ${companyId} AND group_value."typeId" = ${typeId} AND group_value."recordId" = ${group}.id AND group_value."fieldId" = ${groupField.id}`,
    );
  } else if (systemField === "system:assignedTo") {
    groupValue = Prisma.sql`CASE WHEN ${groupReadable} AND group_assignment."userId" IS NOT NULL THEN jsonb_build_object('kind', 'member', 'value', group_assignment."userId") ELSE NULL END`;
    groupState = Prisma.sql`CASE WHEN NOT (${groupReadable}) THEN 'restricted' WHEN group_assignment."userId" IS NULL THEN 'missing' ELSE 'value' END`;
    joins.push(
      Prisma.sql`LEFT JOIN "RecordAssignment" group_assignment ON group_assignment."companyId" = ${companyId} AND group_assignment."typeId" = ${typeId} AND group_assignment."recordId" = ${group}.id`,
    );
  } else if (systemField) {
    const instant = Prisma.sql`group_record.${Prisma.raw(systemField === "system:createdAt" ? '"createdAt"' : '"updatedAt"')}`;
    const scalar = interval
      ? bucket(zoned(instant))
      : Prisma.sql`jsonb_build_object('kind', 'dateTime', 'value', to_char(${instant}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))`;
    groupValue = Prisma.sql`CASE WHEN ${groupReadable} AND ${instant} IS NOT NULL THEN ${scalar} ELSE NULL END`;
    groupState = Prisma.sql`CASE WHEN NOT (${groupReadable}) THEN 'restricted' WHEN ${instant} IS NULL THEN 'missing' ELSE 'value' END`;
    joins.push(
      Prisma.sql`LEFT JOIN "CrmRecord" group_record ON group_record."companyId" = ${companyId} AND group_record."typeId" = ${typeId} AND group_record.id = ${group}.id AND group_record."deletedAt" IS NULL`,
    );
  }
  if (field) {
    joins.push(
      Prisma.sql`LEFT JOIN "RecordValue" amount ON amount."companyId" = ${companyId} AND amount."typeId" = ${field.typeId} AND amount."recordId" = grain.id AND amount."fieldId" = ${field.id}`,
    );
  }
  const amountReadable = field
    ? fieldReadPredicate(companyId, field, model, access, Prisma.sql`grain`)
    : Prisma.sql`TRUE`;
  const amountState = Prisma.sql`CASE WHEN NOT (${groupReadable}) THEN 'restricted' WHEN ${groupFailed} THEN 'error' ELSE ${measure.aggregation === "count" ? Prisma.sql`'value'` : Prisma.sql`CASE WHEN NOT (${amountReadable}) THEN 'restricted' ELSE COALESCE(amount.state, 'missing') END`} END`;
  const amountValue = Prisma.sql`CASE WHEN ${groupReadable} AND NOT (${groupFailed}) THEN ${measure.aggregation === "count" ? Prisma.sql`1::numeric` : Prisma.sql`CASE WHEN ${amountReadable} AND amount.state = 'value' THEN amount."decimalValue" ELSE NULL END`} ELSE NULL END`;
  const amountCurrency =
    measure.aggregation === "count"
      ? Prisma.sql`NULL::text`
      : Prisma.sql`CASE WHEN ${amountReadable} AND amount.state = 'value' THEN amount.currency ELSE NULL END`;
  const operators = {
    count: "SUM",
    sum: "SUM",
    average: "AVG",
    min: "MIN",
    max: "MAX",
  } as const;
  const aggregate = Prisma.sql`${Prisma.raw(operators[measure.aggregation])}(value)`;
  const contributions = Prisma.sql`
    SELECT DISTINCT grain.id, ${groupByRecord ? Prisma.sql`${group}.id` : Prisma.sql`NULL::text`} AS "groupRecordId", ${groupByRecord ? Prisma.sql`${group}."typeId"` : Prisma.sql`NULL::text`} AS "groupTypeId", ${groupField ? Prisma.sql`${groupField.id}::text` : systemField ? Prisma.sql`${systemField}::text` : Prisma.sql`NULL::text`} AS "groupFieldId",
      ${groupState} AS "groupState", ${groupValue} AS "groupValue", ${groupSort} AS "groupSort", ${amountState} AS state, ${amountValue} AS value, ${amountCurrency} AS currency
    FROM eligible JOIN "CrmRecord" grain ON grain."companyId" = ${companyId} AND grain."typeId" = ${measure.source.typeId} AND grain.id = eligible.id ${joins.length ? Prisma.join(joins, " ") : Prisma.empty}
    WHERE ${groupSelection}`;
  const order = Prisma.sql`CASE WHEN "groupState" = 'value' THEN MIN("groupSort") END NULLS LAST, "groupValue"::text NULLS LAST, "groupRecordId" NULLS LAST`;
  const summary = (source: Prisma.Sql, positioned = false) =>
    Prisma.sql`SELECT "groupRecordId", "groupTypeId", "groupFieldId", "groupState", "groupValue", COUNT(*)::integer AS count,
    CASE WHEN BOOL_OR(state = 'restricted') THEN 'restricted' WHEN BOOL_OR(state = 'error') THEN 'error' WHEN COUNT(DISTINCT currency) > 1 THEN 'currency_mismatch' WHEN COUNT(value) = 0 THEN 'missing' ELSE 'value' END AS "resultState",
    ${["sum", "count"].includes(measure.aggregation) ? Prisma.sql`COALESCE(${aggregate}, 0)::text` : Prisma.sql`${aggregate}::text`} AS "resultValue",
    ${field?.valueType === "currency" && measure.aggregation !== "count" ? Prisma.sql`COALESCE(MAX(currency), ${recordInvariant(field.format?.currency)})` : Prisma.sql`NULL::text`} AS "resultCurrency"${positioned ? Prisma.sql`, (ROW_NUMBER() OVER (ORDER BY ${order}))::integer AS position` : Prisma.empty}
    FROM ${source} GROUP BY "groupRecordId", "groupTypeId", "groupFieldId", "groupState", "groupValue" ORDER BY ${order} LIMIT ${measure.groupLimit + 1}`;
  return { contributions, summary, groupByRecord };
}

export function compileRecordMeasure(
  companyId: string,
  measure: RecordMeasure,
  model: RecordModel,
  access: RecordAccessMap,
  selection?: RecordContributionGroup | null,
): Prisma.Sql {
  const eligible = eligibleRecords(companyId, measure, model, access);
  const parts = measureParts(companyId, measure, model, access);
  const { groupByRecord } = parts;
  const contributions = Prisma.sql`WITH eligible AS (${eligible}), contributions AS (${parts.contributions}
  )`;
  if (selection !== undefined) {
    let predicate = Prisma.sql`TRUE`;
    if (selection) {
      const label = selection.label;
      const value = label.state === "value" ? label.value : null;
      const sameValue =
        value?.kind === "decimal"
          ? Prisma.sql`"groupValue"->>'kind' = 'decimal' AND ("groupValue"->>'value')::numeric = ${value.value}::numeric AND "groupValue"->>'currency' IS NOT DISTINCT FROM ${value.currency ?? null}::text`
          : value
            ? Prisma.sql`"groupValue" = ${JSON.stringify(value)}::jsonb`
            : Prisma.sql`"groupValue" IS NULL`;
      predicate =
        groupByRecord && selection.record
          ? Prisma.sql`"groupRecordId" = ${selection.record.recordId} AND "groupTypeId" = ${selection.record.typeId} AND "groupState" <> 'restricted'`
          : Prisma.sql`"groupState" = ${label.state} AND ${sameValue}`;
    }
    return Prisma.sql`${contributions} SELECT DISTINCT id FROM contributions WHERE ${predicate}`;
  }
  return Prisma.sql`${contributions} ${parts.summary(Prisma.sql`contributions`)}`;
}

export function compileRecordMeasureWithTotal(
  companyId: string,
  measure: RecordMeasure,
  model: RecordModel,
  access: RecordAccessMap,
): Prisma.Sql {
  const eligible = eligibleRecords(companyId, measure, model, access);
  const groups = measureParts(companyId, measure, model, access);
  const total = measureParts(companyId, { ...measure, groupBy: null }, model, access);
  return Prisma.sql`WITH eligible AS (${eligible}), contributions AS (${groups.contributions}
  ), total_contributions AS (${total.contributions}
  )
  SELECT * FROM (
    SELECT FALSE AS total, grouped.* FROM (${groups.summary(Prisma.sql`contributions`, true)}) grouped
    UNION ALL
    SELECT TRUE AS total, overall.* FROM (${total.summary(Prisma.sql`total_contributions`, true)}) overall
  ) measured ORDER BY total, position`;
}
