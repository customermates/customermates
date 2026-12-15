import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordAccessMap } from "@/features/records/record-query.schema";
import type { MessagingMessage } from "../messaging.schema";
import type { ActivityCalendarEvent, ActivityThreadRef } from "./messaging-activity.schema";

export type RecordActivityMessage = { message: MessagingMessage; thread: ActivityThreadRef; senderIsMine: boolean };

export interface MessagingActivitiesRepo {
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
  messageRecords(
    messageIds: string[],
    model: RecordModel,
    access: RecordAccessMap,
  ): Promise<Array<{ id: string; ref: RecordRef }>>;
}
