import type { Prisma } from "@/generated/prisma";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { EventVia } from "@/core/types/event-via";

export type RecordEventWrite = {
  id: string;
  ref: RecordRef;
  actorId: string | null;
  causeId: string;
  via?: EventVia | null;
  kind: string;
  payload: Prisma.InputJsonValue;
};

export abstract class RecordEventLogRepo {
  abstract getLastFieldWritersCompanyWide(
    companyId: string,
    targets: Array<{ ref: RecordRef; fieldId: string }>,
  ): Promise<Map<string, string>>;
  abstract hasRecordHistoryCompanyWide(companyId: string, ref: RecordRef): Promise<boolean>;
  abstract appendRecordEventCompanyWide(companyId: string, event: RecordEventWrite): Promise<void>;
  abstract appendRecordEventsCompanyWide(companyId: string, events: RecordEventWrite[]): Promise<void>;
  abstract eraseTrashedRecordPayloadsCompanyWide(companyId: string, trashItemIds: string[]): Promise<void>;
  abstract publishStagedRecordEventsCompanyWide(companyId: string, operationId: string): Promise<void>;
}
