"use server";

import { getGetExampleRecordsNoticeInteractor, getRemoveExampleRecordsInteractor } from "@/core/di";
import { serializeResult, serializeTypedResult } from "@/core/utils/action-result";

export async function getExampleRecordsNoticeAction() {
  return serializeTypedResult(getGetExampleRecordsNoticeInteractor().invoke());
}

export async function removeExampleRecordsAction() {
  return serializeResult(getRemoveExampleRecordsInteractor().invoke());
}
