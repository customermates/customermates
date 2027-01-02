import type { RootStore } from "@/core/stores/root.store";
import type { MutateRecordInput } from "@/features/records/record-query.schema";

import { mutateRecordAction } from "@/app/[locale]/(protected)/w/[workspace]/records/actions";
import { CustomErrorCode } from "@/core/validation/validation.types";

export async function mutateRecordConfirmed(rootStore: RootStore, input: MutateRecordInput) {
  const result = await mutateRecordAction(input);
  if (result.ok) return result;

  const asksForPasskey = result.failure?.issues.some(
    (issue) => issue.customCode === CustomErrorCode.recordConfirmationRequired,
  );
  if (!asksForPasskey || !(await rootStore.passkeyConfirmationStore.request())) return result;

  return mutateRecordAction(input);
}
