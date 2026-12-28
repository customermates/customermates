import type { CalculationExpression, RecordField, RecordModel } from "./record-model.schema";
import type { RecordAccessMap, RecordReadScope, SavedValueAccess } from "./record-query.schema";

import { unwindFailure } from "@/core/validation/failure-unwind";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { Prisma } from "@/generated/prisma";

export function recordAlias(index: number): Prisma.Sql {
  return Prisma.raw(`"record_${index}"`);
}

export function recordReadPredicate(
  companyId: string,
  scope: RecordReadScope,
  record: Prisma.Sql,
  { depth = 0, includeTrash = false }: { depth?: number; includeTrash?: boolean } = {},
): Prisma.Sql {
  if (scope.parent) {
    const parent = Prisma.raw(`"access_parent_${depth}"`);
    const link = Prisma.raw(`"access_link_${depth}"`);
    const live = Prisma.sql`"deletedAt" IS NULL`;
    const parentState = includeTrash ? Prisma.empty : Prisma.sql`AND ${parent}.${live}`;
    const linkState = includeTrash
      ? Prisma.sql`AND (${link}.${live}) = (${record}.${live})`
      : Prisma.sql`AND ${link}.${live}`;
    return Prisma.sql`EXISTS (SELECT 1 FROM "RecordLink" ${link}
      JOIN LATERAL (SELECT ${parent}.id FROM "CrmRecord" ${parent}
        WHERE ${parent}."companyId" = ${companyId} AND ${parent}."typeId" = ${scope.parent.typeId}
        AND ${parent}.id = ${link}."targetId" ${parentState}
        AND ${recordReadPredicate(companyId, scope.parent.scope, parent, { depth: depth + 1, includeTrash })} OFFSET 0) ${parent} ON TRUE
      WHERE ${link}."companyId" = ${companyId} AND ${link}."relationId" = ${scope.parent.relationId} ${linkState}
      AND ${link}."sourceTypeId" = ${record}."typeId" AND ${link}."targetTypeId" = ${scope.parent.typeId}
      AND ${link}."sourceId" = ${record}.id OFFSET 0)`;
  }
  if (scope.access === "all") return Prisma.sql`TRUE`;
  if (scope.access === "none") return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (SELECT 1 FROM "RecordAssignment" assignment WHERE assignment."companyId" = ${companyId} AND assignment."typeId" = ${record}."typeId" AND assignment."recordId" = ${record}."id" AND assignment."userId" = ${scope.userId})`;
}

function fullyReadable(scope: RecordReadScope | undefined, depth = 0): boolean {
  return Boolean(
    scope && depth <= 12 && scope.access === "all" && (!scope.parent || fullyReadable(scope.parent.scope, depth + 1)),
  );
}

export function savedSourcePredicate(
  companyId: string,
  { everything, lists, deletedLists }: SavedValueAccess,
  source: Prisma.Sql,
): Prisma.Sql {
  if (everything) return Prisma.sql`TRUE`;
  const record = Prisma.raw('"saved_source"');
  const every = [...lists, ...deletedLists];
  const full = every.filter(([, scope]) => fullyReadable(scope)).map(([typeId]) => typeId);
  const own = every.filter(([, scope]) => scope.access === "own");
  const assigned = ([typeId, scope]: [string, RecordReadScope]) =>
    Prisma.sql`(${source}."sourceTypeId" = ${typeId} AND EXISTS (SELECT 1 FROM "CrmRecord" ${record}
      WHERE ${record}."companyId" = ${companyId} AND ${record}."typeId" = ${typeId} AND ${record}.id = ${source}."sourceId"
      AND ${recordReadPredicate(companyId, scope, record, { includeTrash: true })}))`;
  const readable = [
    ...(full.length ? [Prisma.sql`${source}."sourceTypeId" = ANY(${full}::text[])`] : []),
    ...own.filter(([typeId]) => lists.has(typeId)).map(assigned),
    ...(own.length
      ? [
          Prisma.sql`(${source}."sourceTypeId" = ANY(${own.map(([typeId]) => typeId)}::text[]) AND EXISTS (SELECT 1 FROM "DeletedRecordReader" reader
          WHERE reader."companyId" = ${companyId} AND reader."typeId" = ${source}."sourceTypeId" AND reader."recordId" = ${source}."sourceId"
          AND reader."userId" = ${own[0][1].userId}))`,
        ]
      : []),
  ];
  return readable.length ? Prisma.sql`(${Prisma.join(readable, " OR ")})` : Prisma.sql`FALSE`;
}

export function fieldReadPredicate(
  companyId: string,
  field: RecordField,
  model: RecordModel,
  access: RecordAccessMap,
  root = recordAlias(0),
): Prisma.Sql {
  const saved = access.savedValues ?? { everything: false, lists: access, deletedLists: new Map() };
  if (
    (saved.everything ||
      [...saved.lists.values(), ...saved.deletedLists.values()].every((scope) => fullyReadable(scope))) &&
    model.types.every((type) => fullyReadable(access.get(type.id)))
  )
    return Prisma.sql`TRUE`;
  const fields = new Map(model.fields.map((definition) => [definition.id, definition]));
  const relations = new Map(model.relationships.map((definition) => [definition.id, definition]));
  let sequence = 0;
  const visited = new Map<Prisma.Sql, Set<string>>();
  let cost = 0;
  const capturedPredicate = (definition: RecordField, record: Prisma.Sql): Prisma.Sql => {
    if (saved.everything) return Prisma.sql`TRUE`;
    const dependency = Prisma.raw(`"dependency_${++sequence}"`);
    return Prisma.sql`NOT EXISTS (SELECT 1 FROM "RecordValueDependency" ${dependency}
      WHERE ${dependency}."companyId" = ${companyId} AND ${dependency}."typeId" = ${record}."typeId" AND ${dependency}."recordId" = ${record}."id" AND ${dependency}."fieldId" = ${definition.id}
      AND NOT ${savedSourcePredicate(companyId, saved, dependency)})`;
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
    const target = recordAlias(++sequence);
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
