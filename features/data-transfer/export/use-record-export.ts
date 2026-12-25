"use client";

import type { RecordExportFormat } from "@/features/data-transfer/export/export-records.interactor";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";

import { useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { captureApplicationError } from "@/core/errors/report-application-error";
import { workspaceApiUrl } from "@/core/navigation/workspace-api-url";
import { failureCode } from "@/core/utils/failure-code";
import { browserTimeZone } from "@/core/utils/time-zone";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { RECORD_EXPORT_LIMIT, RECORD_EXPORT_LINK_LIMIT } from "@/features/data-transfer/record-transfer.schema";

const FILENAME_PATTERN = /filename="([^"]+)"/;

export function useRecordExport(presentation: RecordPresentationResult, format: RecordExportFormat = "json") {
  const t = useTranslations();
  const presentationRef = useRef(presentation);
  const translationRef = useRef(t);
  presentationRef.current = presentation;
  translationRef.current = t;
  return useCallback(async () => {
    try {
      const { typeId, search, filters, relatedFilters, relationships, sort } = presentationRef.current.query;
      const response = await fetch(workspaceApiUrl("/api/v1/records/export"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          typeId,
          search,
          filters,
          relatedFilters,
          relationships,
          sort,
          format,
          timeZone: format === "xlsx" ? browserTimeZone() : undefined,
        }),
      });
      if (!response.ok) {
        const code = failureCode(await response.json().catch(() => null));
        if (code !== CustomErrorCode.recordExportTooLarge) throw new Error(`Record export failed (${response.status})`);
        toast.error(
          translationRef.current("DataTransfer.export.tooLarge", {
            records: RECORD_EXPORT_LIMIT,
            links: RECORD_EXPORT_LINK_LIMIT,
          }),
        );
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download =
          FILENAME_PATTERN.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
          `records-${typeId}.${format}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      toast.success(
        translationRef.current("DataTransfer.export.success", {
          count: Number(response.headers.get("x-export-row-count") ?? 0),
        }),
      );
    } catch (error) {
      captureApplicationError(error);
      toast.error(translationRef.current("DataTransfer.export.failed"));
    }
  }, [format]);
}
