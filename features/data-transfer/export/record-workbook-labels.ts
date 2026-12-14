import type { RecordWorkbookLabels } from "./record-workbook";

import { getLocale, getTranslations } from "next-intl/server";

export type RecordWorkbookLabelSource = () => Promise<RecordWorkbookLabels>;

export async function requestRecordWorkbookLabels(): Promise<RecordWorkbookLabels> {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  return {
    assignedTo: t("RecordModel.assignedTo"),
    createdAt: t("RecordModel.createdAt"),
    updatedAt: t("RecordModel.updatedAt"),
    rangeStart: t("RecordModel.rangeStart"),
    rangeEnd: t("RecordModel.rangeEnd"),
    recordId: t("RecordModel.recordId"),
    locale,
  };
}
