import type { RecordModel } from "./record-model.schema";
import type { RecordQueryBasePart } from "./record-query-base-validation";
import type { RecordQuery } from "./record-query.schema";

import { recordMeasureIssue } from "./record-measure-validation";
import { invalidRecordQueryBasePart } from "./record-query-base-validation";

export function invalidRecordQueryPart(
  { contribution, ...query }: RecordQuery,
  model: RecordModel,
): RecordQueryBasePart | "contribution" | null {
  if (
    contribution &&
    (contribution.measure.source.typeId !== query.typeId || recordMeasureIssue(contribution.measure, model))
  )
    return "contribution";
  return invalidRecordQueryBasePart(query, model);
}
