import type { MessagingActivityEntry, MessagingActivitySource } from "@/features/activities/messaging-activity-source";
import type { RecordActivityIndexRow } from "@/features/activities/record-activity-query";
import type { ActivityRecordContextDto } from "@/features/activities/activity-record-refs";
import type { RecordAccess } from "@/features/records/record-access";
import type { RecordIdentityReader } from "@/features/records/record-identity-reader";
import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordAccessMap } from "@/features/records/record-query.schema";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";
import type { MessagingActivitiesRepo } from "./messaging-activities.repo";

import { MESSAGING_ACTIVITY_KINDS } from "@/features/activities/activity-kinds";
import { hydrateMessageRecordIdentities } from "../record-message-identities";
import { toMessagingMessageDto } from "../inbox/inbox.schema";

export class MessagingActivitySourceService implements MessagingActivitySource {
  constructor(
    private activities: MessagingActivitiesRepo,
    private identities: RecordIdentityReader,
    private entitlements: Pick<EntitlementService, "require">,
  ) {}

  async available(policy: Pick<RecordAccess, "canReadSystem">) {
    if (policy.canReadSystem("inboxMessages") && !(await this.entitlements.require("messaging")))
      return [...MESSAGING_ACTIVITY_KINDS];
    return [];
  }

  async entries(
    page: RecordActivityIndexRow[],
    model: RecordModel,
    access: RecordAccessMap,
  ): Promise<MessagingActivityEntry[]> {
    const ids = (kind: string) => page.filter((row) => row.kind === kind).map((row) => row.id);
    const [messages, activities, calendar, messageRecords] = await Promise.all([
      this.activities.messagesCompanyWide(ids("message")),
      this.activities.activitiesCompanyWide(ids("activity")),
      this.activities.calendarEventsCompanyWide(ids("calendar_event")),
      this.activities.messageRecords(ids("message"), model, access),
    ]);
    await hydrateMessageRecordIdentities(
      messages.map((entry) => entry.message),
      this.identities,
    );
    const identifierMatches = await this.identities.resolve([
      ...activities.flatMap((activity) =>
        activity.identifier ? [{ provider: activity.provider, value: activity.identifier }] : [],
      ),
      ...calendar.flatMap((event) =>
        event.attendeeEmails.map((value) => ({
          provider: event.event.provider,
          value,
        })),
      ),
    ]);
    const matches = new Map(
      identifierMatches.map((match) => [
        JSON.stringify([match.provider, match.value]),
        match.records.map((record) => record.ref),
      ]),
    );
    const linksByMessage = Map.groupBy(messageRecords, (record) => record.id);
    const linked = (id: string): RecordRef[] => linksByMessage.get(id)?.map((record) => record.ref) ?? [];
    return [
      ...messages.map(({ message, thread, senderIsMine }) => ({
        kind: "message" as const,
        id: message.id,
        refs: [
          ...linked(message.id),
          ...[message.sender, ...message.recipients.to, ...message.recipients.cc, ...message.recipients.bcc].flatMap(
            (attendee) => attendee.records.map((record) => record.ref),
          ),
        ],
        entry: (records: ActivityRecordContextDto) => ({
          kind: "message" as const,
          id: message.id,
          at: message.sentAt,
          message: toMessagingMessageDto(message),
          thread,
          senderIsMine,
          records,
        }),
      })),
      ...activities.map((activity) => ({
        kind: "activity" as const,
        id: activity.id,
        refs: matches.get(JSON.stringify([activity.provider, activity.identifier])) ?? [],
        entry: (records: ActivityRecordContextDto) => ({
          kind: "activity" as const,
          id: activity.id,
          at: activity.at,
          payload: activity.payload,
          records,
        }),
      })),
      ...calendar.map((event) => ({
        kind: "calendar_event" as const,
        id: event.id,
        refs: event.attendeeEmails.flatMap((email) => matches.get(JSON.stringify([event.event.provider, email])) ?? []),
        entry: (records: ActivityRecordContextDto) => ({
          kind: "calendar_event" as const,
          id: event.id,
          at: event.at,
          event: event.event,
          records,
        }),
      })),
    ];
  }
}
