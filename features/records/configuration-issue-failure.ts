import type { ModelIssue } from "./record-model-validation";
import type { RecordModel } from "./record-model.schema";

import { fail } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

type ConfigurationOperation = { operation: string; field?: { id?: string } };

function requiredFieldWithoutValues(issues: ModelIssue[], model: RecordModel, operations: ConfigurationOperation[]) {
  for (const issue of issues) {
    if (issue.code !== "existing_values_incompatible" || !issue.fieldId || issue.examples?.length) continue;
    const field = model.fields.find((candidate) => candidate.id === issue.fieldId);
    if (!field?.required) continue;
    const index = operations.findIndex((entry) => entry.operation === "putField" && entry.field?.id === field.id);
    return fail(
      CustomErrorCode.recordFieldRequiredMissingValues,
      index < 0 ? [] : ["operations", index, "field", "required"],
      { field: field.label, count: issue.count ?? 0 },
    );
  }
  return null;
}

export function invalidConfigurationFailure(
  issues: ModelIssue[],
  model?: RecordModel,
  operations: ConfigurationOperation[] = [],
) {
  if (issues.some((issue) => issue.code === "nested_sublist")) return fail(CustomErrorCode.recordSublistNested);
  const missing = model ? requiredFieldWithoutValues(issues, model, operations) : null;
  if (missing) return missing;
  const view = issues.find((issue) => issue.code === "saved_view_incompatible" && issue.viewId);
  if (!view?.viewId) return fail(CustomErrorCode.recordConfigurationInvalid);
  return fail(CustomErrorCode.recordSavedViewIncompatible, [], {
    viewId: view.viewId,
    viewName: view.viewName ?? view.viewId,
    columnId: view.columnId ?? "",
    columnLabel: view.columnLabel ?? view.columnId ?? "",
  });
}
