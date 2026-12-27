import type { CompiledRecordQuery } from "./record-query-base";
import type { RecordModel } from "./record-model.schema";
import type { RecordAccessMap, RecordQuery, RecordReadScope } from "./record-query.schema";

import { compileRecordMeasure } from "./record-measure";
import { compileRecordQueryBase } from "./record-query-base";

export function compileRecordQuery(
  companyId: string,
  { contribution, ...query }: RecordQuery,
  model: RecordModel,
  access: RecordAccessMap,
  memberScope?: RecordReadScope,
): CompiledRecordQuery {
  if (!contribution) return compileRecordQueryBase(companyId, query, model, access, memberScope);
  const { measure, group } = contribution;
  const source = group ? measure : { ...measure, groupBy: null };
  const contributing = compileRecordMeasure(companyId, source, model, access, group);
  return compileRecordQueryBase(companyId, query, model, access, memberScope, contributing);
}
