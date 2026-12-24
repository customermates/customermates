"use server";

import { getGetContactsStepInteractor } from "@/core/di";
import { serializeTypedResult } from "@/core/utils/action-result";

export async function getContactsStepAction() {
  return serializeTypedResult(getGetContactsStepInteractor().invoke());
}
