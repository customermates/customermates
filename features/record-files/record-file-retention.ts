import type { RecordFileExpiry } from "@/features/records/record-file-cleanup.repo";

import { TRASH_RETENTION_DAYS } from "@/features/trash/trash-retention";
import { DAY_MS, HOUR_MS } from "@/core/utils/date";

const PENDING_RECORD_FILE_HOURS = 24;
const DETACHED_RECORD_FILE_DAYS = TRASH_RETENTION_DAYS;
const CHAT_FILE_RETENTION_DAYS = TRASH_RETENTION_DAYS;

export function recordFileExpiry(now: Date): RecordFileExpiry {
  return {
    pendingBefore: new Date(now.getTime() - PENDING_RECORD_FILE_HOURS * HOUR_MS),
    chatBefore: new Date(now.getTime() - CHAT_FILE_RETENTION_DAYS * DAY_MS),
    detachedBefore: new Date(now.getTime() - DETACHED_RECORD_FILE_DAYS * DAY_MS),
  };
}

export function orphanedRecordFileCutoff(now: Date): Date {
  return new Date(now.getTime() - PENDING_RECORD_FILE_HOURS * HOUR_MS);
}
