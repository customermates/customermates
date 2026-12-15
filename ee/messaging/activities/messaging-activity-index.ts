import { Prisma } from "@/generated/prisma";
import type { MessagingActivityIndexContext } from "@/features/activities/messaging-activity-source";

export function messagingActivityIndex({
  companyId,
  userId,
  scoped,
  includedThread,
  enabled,
  selected,
  matchingRecords,
}: MessagingActivityIndexContext): Prisma.Sql[] {
  const accountAccess = Prisma.sql`(account."userId" = ${userId} OR account.shared)`;
  const identity = (
    channel: Prisma.Sql,
    value: Prisma.Sql,
    source = Prisma.raw("activity_scope"),
  ) => Prisma.sql`EXISTS (
    SELECT 1 FROM "RecordIdentityKey" identity_key JOIN "RecordIdentity" identity ON identity."companyId" = ${companyId} AND identity.id = identity_key."identityId"
    JOIN "RecordIdentityLink" association ON association."companyId" = ${companyId} AND association."identityId" = identity.id
    JOIN ${source} scope ON scope."typeId" = association."typeId" AND scope.id = association."recordId" AND scope.messaging
    WHERE identity_key."companyId" = ${companyId} AND identity_key."channelClass" = ${channel} AND identity_key.value = ${value})`;
  const messageMatches = (source = Prisma.raw("activity_scope")) => Prisma.sql`(
    EXISTS (SELECT 1 FROM "MessagingThreadParticipant" participant WHERE participant."companyId" = ${companyId} AND participant."messagingThreadId" = thread.id AND NOT participant."isSelf"
      AND ${identity(Prisma.sql`CASE WHEN participant.provider IN ('google', 'mail', 'outlook') THEN 'email' WHEN participant.provider = 'whatsapp' THEN 'phone' ELSE participant.provider::text END`, Prisma.sql`participant."identityLookupValue"`, source)})
    OR EXISTS (SELECT 1 FROM "MessagingThreadRecordLink" association
      JOIN ${source} scope ON scope."typeId" = association."typeId" AND scope.id = association."recordId" AND scope.threading
      WHERE association."companyId" = ${companyId} AND association."threadId" = thread.id)
  )`;
  const calendarMatches = (source = Prisma.raw("activity_scope")) => Prisma.sql`(EXISTS (
      SELECT 1 FROM "RecordIdentityKey" identity_key JOIN "RecordIdentity" identity ON identity."companyId" = ${companyId} AND identity.id = identity_key."identityId"
      JOIN "RecordIdentityLink" association ON association."companyId" = ${companyId} AND association."identityId" = identity.id
    JOIN ${source} scope ON scope."typeId" = association."typeId" AND scope.id = association."recordId" AND scope.messaging
      WHERE identity_key."companyId" = ${companyId} AND identity_key."channelClass" = 'email' AND identity_key.value = ANY(event."attendeeEmails"))
    OR EXISTS (
      SELECT 1 FROM "CalendarEventRecordLink" calendar_link
      JOIN ${source} scope ON scope."typeId" = calendar_link."typeId" AND scope.id = calendar_link."recordId" AND scope.threading
      WHERE calendar_link."companyId" = ${companyId} AND calendar_link."calendarEventId" = event.id))`;
  const branches: Prisma.Sql[] = [];
  if (enabled("message")) {
    branches.push(Prisma.sql`SELECT message.id, 'message'::text AS kind, message."sentAt" AS at FROM "MessagingMessage" message
    JOIN "MessagingThread" thread ON thread."companyId" = ${companyId} AND thread.id = message."messagingThreadId"
    JOIN "ConnectedAccount" account ON account."companyId" = ${companyId} AND account.id = thread."connectedAccountId"
    WHERE message."companyId" = ${companyId} AND (${accountAccess} OR thread."sharedToCrm") AND NOT message."isHidden" AND NOT message."isDraft"
      AND (account."foldersSyncedAt" IS NULL OR cardinality(message."folderIds") = 0 OR message."folderIds" && account."selectedFolderIds")
      AND ${selected("provider", Prisma.sql`message.provider`)} AND ${selected("account", Prisma.sql`account.id`)} AND ${selected("thread", Prisma.sql`thread.id`)}
      AND ${scoped ? messageMatches() : Prisma.sql`TRUE`} AND ${matchingRecords((source) => messageMatches(source))}`);
  }
  if (enabled("activity") && !includedThread) {
    branches.push(Prisma.sql`SELECT activity.id, 'activity'::text AS kind, activity."occurredAt" AS at FROM "AccountActivity" activity
    JOIN "ConnectedAccount" account ON account."companyId" = ${companyId} AND account.id = activity."connectedAccountId"
    WHERE activity."companyId" = ${companyId} AND ${accountAccess} AND ${selected("provider", Prisma.sql`account.provider`)} AND ${selected("account", Prisma.sql`account.id`)}
      AND ${scoped ? identity(Prisma.sql`account.provider::text`, Prisma.sql`activity.identifier`) : Prisma.sql`TRUE`}
      AND ${matchingRecords((source) => identity(Prisma.sql`account.provider::text`, Prisma.sql`activity.identifier`, source))}`);
  }
  if (enabled("calendar_event") && !includedThread) {
    branches.push(Prisma.sql`SELECT event.id, 'calendar_event'::text AS kind, event."startsAt" AS at FROM "CalendarEvent" event
    JOIN "ConnectedAccount" account ON account."companyId" = ${companyId} AND account.id = event."connectedAccountId"
    WHERE event."companyId" = ${companyId} AND ${accountAccess} AND ${selected("provider", Prisma.sql`account.provider`)} AND ${selected("account", Prisma.sql`account.id`)}
      AND ${scoped ? calendarMatches() : Prisma.sql`TRUE`} AND ${matchingRecords((source) => calendarMatches(source))}`);
  }
  return branches;
}
