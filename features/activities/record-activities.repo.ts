import type { ActivityMemberDto, SystemActorProcess } from "./activities.schema";
import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordAccessMap } from "@/features/records/record-query.schema";
import type { EventLog } from "@/generated/prisma";
import type { RecordRevisionChange } from "@/features/records/record-revision.schema";
import type { EventVia } from "@/core/types/event-via";
import type { RecordActivitiesInput } from "./record-activities.schema";
import type { ActivityKind } from "./activity-kinds";
import type { RecordActivityIndexRow } from "./record-activity-query";

export type RecordActivityActor = {
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
  system?: SystemActorProcess;
  via?: EventVia;
};
export interface RecordActivitiesRepo {
  index(
    input: RecordActivitiesInput,
    model: RecordModel,
    access: RecordAccessMap,
    available: ActivityKind[],
    trashed?: RecordRef[],
  ): Promise<RecordActivityIndexRow[]>;
  eventsCompanyWide(ids: string[]): Promise<Array<EventLog & { actor: RecordActivityActor }>>;
  operatorReadsCompanyWide(
    ids: string[],
  ): Promise<Array<{ id: string; action: string; reason: string | null; createdAt: Date; actor: RecordActivityActor }>>;
  configurationsCompanyWide(ids: string[]): Promise<{
    revisions: Array<{
      revision: number;
      createdAt: Date;
      change: RecordRevisionChange;
      actor: RecordActivityActor;
      models: RecordModel[];
    }>;
    roleNames: Map<string, string>;
  }>;
  hasHistoryCompanyWide(ref: RecordRef): Promise<boolean>;
  membersCompanyWide(ids: string[]): Promise<ActivityMemberDto[]>;
  relatedRecords(
    index: RecordActivityIndexRow[],
    input: RecordActivitiesInput,
    model: RecordModel,
    access: RecordAccessMap,
    trashed?: RecordRef[],
  ): Promise<Array<{ kind: string; id: string; ref: RecordRef }>>;
}
