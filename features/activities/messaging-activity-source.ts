import type { Prisma } from "@/generated/prisma";
import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordAccessMap } from "@/features/records/record-query.schema";
import type { RecordAccess } from "@/features/records/record-access";
import type { ActivityKind, MessagingActivityKind } from "./activity-kinds";
import type { ActivityRecordContextDto } from "./activity-record-refs";
import type { ActivityEntryDto } from "./activities.schema";
import type { RecordActivitiesInput } from "./record-activities.schema";
import type { RecordActivityIndexRow } from "./record-activity-query";

export type MessagingActivityIndexContext = {
  companyId: string;
  userId: string;
  input: RecordActivitiesInput;
  scoped: boolean;
  includedThread: boolean;
  enabled: (kind: ActivityKind) => boolean;
  selected: (kind: "provider" | "account" | "thread", value: Prisma.Sql) => Prisma.Sql;
  matchingRecords: (predicate: (activityScope: Prisma.Sql, historyScope: Prisma.Sql) => Prisma.Sql) => Prisma.Sql;
};

export type MessagingActivityIndex = (context: MessagingActivityIndexContext) => Prisma.Sql[];

export type MessagingActivityEntry = {
  kind: MessagingActivityKind;
  id: string;
  refs: RecordRef[];
  entry: (records: ActivityRecordContextDto) => ActivityEntryDto;
};

export interface MessagingActivitySource {
  available(policy: Pick<RecordAccess, "canReadSystem">): Promise<MessagingActivityKind[]>;
  entries(
    page: RecordActivityIndexRow[],
    model: RecordModel,
    access: RecordAccessMap,
  ): Promise<MessagingActivityEntry[]>;
}
