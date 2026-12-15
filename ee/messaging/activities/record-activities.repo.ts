import type { SystemActorProcess } from "./activities.schema";
import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordAccessMap } from "@/features/records/record-query.schema";
import type { EventLog } from "@/generated/prisma";
import type { RecordRevisionChange } from "@/features/records/record-revision.schema";
import type { MessagingMessage } from "../messaging.schema";
import type { EventVia } from "@/features/event/event-via";
import type { RecordActivitiesInput } from "./record-activities.schema";
import type { ActivityKind, ActivityMemberDto, ActivityThreadRef, ActivityCalendarEvent } from "./activities.schema";
import type { RecordActivityIndexRow } from "./record-activity-query";

export type RecordActivityActor = {
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
  system?: SystemActorProcess;
  via?: EventVia;
};
type RecordActivityMessage = { message: MessagingMessage; thread: ActivityThreadRef; senderIsMine: boolean };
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
  messagesCompanyWide(ids: string[]): Promise<RecordActivityMessage[]>;
  activitiesCompanyWide(ids: string[]): Promise<
    Array<{
      id: string;
      at: Date;
      payload: Record<string, unknown>;
      provider: MessagingMessage["provider"];
      identifier: string | null;
    }>
  >;
  calendarEventsCompanyWide(
    ids: string[],
  ): Promise<Array<{ id: string; at: Date; event: ActivityCalendarEvent; attendeeEmails: string[] }>>;
  relatedRecords(
    index: RecordActivityIndexRow[],
    input: RecordActivitiesInput,
    model: RecordModel,
    access: RecordAccessMap,
    trashed?: RecordRef[],
  ): Promise<Array<{ kind: string; id: string; ref: RecordRef }>>;
}
