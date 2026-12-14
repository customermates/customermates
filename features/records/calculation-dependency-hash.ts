import { createHash } from "node:crypto";

import type { RecordField, RecordModel } from "./record-model.schema";

import { canonicalRecordJson, compareRecordKey } from "./record-json";
import { expressionFieldDependencies, expressionRelationshipDependencies } from "./record-model-validation";

export function calculationDependencyHash(field: RecordField, model: RecordModel): string {
  const visited = new Set<string>();
  const fingerprint = (definition: RecordField): unknown => {
    if (visited.has(definition.id)) return definition.id;
    visited.add(definition.id);
    return {
      id: definition.id,
      typeId: definition.typeId,
      valueType: definition.valueType,
      multiple: definition.multiple ?? false,
      behavior: definition.behavior,
      options: definition.options
        .map((option) => ({
          id: option.id,
          attributes: [...option.attributes].sort((a, b) => compareRecordKey(a.key, b.key)),
        }))
        .sort((a, b) => compareRecordKey(a.id, b.id)),
      fields:
        definition.behavior.kind === "input"
          ? []
          : [...expressionFieldDependencies(definition.behavior.expression)]
              .sort()
              .map((id) => model.fields.find((candidate) => candidate.id === id))
              .filter((value): value is RecordField => Boolean(value))
              .map(fingerprint),
      relationships:
        definition.behavior.kind === "input"
          ? []
          : [...expressionRelationshipDependencies(definition.behavior.expression)].sort().map((id) => {
              const relation = model.relationships.find((candidate) => candidate.id === id);
              return relation
                ? {
                    id,
                    sourceTypeId: relation.sourceTypeId,
                    targetTypeId: relation.targetTypeId,
                    sourceCardinality: relation.sourceCardinality,
                    targetCardinality: relation.targetCardinality,
                    archived: relation.archived,
                  }
                : { id };
            }),
    };
  };
  return createHash("sha256")
    .update(canonicalRecordJson(fingerprint(field)))
    .digest("hex");
}
