import type { RootStore } from "@/core/stores/root.store";
import type { RecordFieldView, RecordScalar } from "@/features/records/record-model.schema";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { recordValueFormatIssue, recordValueIssue } from "@/features/records/record-model-validation";

export function recordValueIssueMessage(
  rootStore: RootStore,
  value: RecordScalar,
  field: RecordFieldView,
): string | null {
  const code = recordValueIssue(value, field) ?? recordValueFormatIssue(value, field);
  if (!code) return null;
  if (code === CustomErrorCode.recordOptionInvalid)
    return rootStore.localeStore.getTranslation("RecordModel.chooseOption");
  return rootStore.localeStore.getTranslation(`Common.errors.${code}`);
}
