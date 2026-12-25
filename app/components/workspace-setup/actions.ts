"use server";

import { getGetUnfinishedSetupInteractor } from "@/core/di";
import { serializeTypedResult } from "@/core/utils/action-result";

export async function getUnfinishedSetupAction() {
  return serializeTypedResult(getGetUnfinishedSetupInteractor().invoke());
}
