import { recordReadPredicate } from "@/features/records/record-read-predicate";
import { TenantRepository } from "@/core/base/tenant-repository";
import { Prisma } from "@/generated/prisma";
import type { RecordModel } from "@/features/records/record-model.schema";
import type { RecordAccessMap } from "@/features/records/record-query.schema";
import type { MessagingMessage } from "../messaging.schema";
import type { MessagingActivitiesRepo } from "./messaging-activities.repo";
import type { ActivityCalendarEvent } from "./messaging-activity.schema";
import { formatChannelIdentifier, threadCounterpart } from "../thread-display";
import { canViewAccountMessages, limitMessageFolderIds, redactMessageBcc } from "../messaging-access";

export class PrismaMessagingActivitiesRepo extends TenantRepository implements MessagingActivitiesRepo {
  async messagesCompanyWide(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.messagingMessage.findMany({
      where: { companyId: this.companyId, id: { in: ids } },
      include: {
        thread: { include: { participants: true } },
        connectedAccount: { select: { userId: true, shared: true, selectedFolderIds: true, foldersSyncedAt: true } },
      },
    });
    return rows.map(({ thread, connectedAccount, ...row }) => {
      const canView = canViewAccountMessages(connectedAccount, this.userId);
      const folderStates =
        connectedAccount.foldersSyncedAt !== null ? [{ visibleSet: connectedAccount.selectedFolderIds }] : [];
      const [message] = redactMessageBcc(limitMessageFolderIds([row], canView, folderStates), canView);
      const participant = threadCounterpart(thread.participants);
      const name =
        participant?.displayName?.trim() || formatChannelIdentifier(thread.provider, participant?.identifier) || "";
      const label = thread.type === "single" ? name || thread.subject?.trim() || "" : thread.name?.trim() || name;
      return {
        message: message as unknown as MessagingMessage,
        thread: { id: thread.id, type: thread.type, label },
        senderIsMine: message.direction === "outbound" && connectedAccount.userId === this.userId,
      };
    });
  }

  async activitiesCompanyWide(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.accountActivity.findMany({
      where: { companyId: this.companyId, id: { in: ids } },
      include: { connectedAccount: { select: { provider: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      at: row.occurredAt,
      payload: row.payload as Record<string, unknown>,
      provider: row.connectedAccount.provider,
      identifier: row.identifier,
    }));
  }

  async calendarEventsCompanyWide(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.calendarEvent.findMany({
      where: { companyId: this.companyId, id: { in: ids } },
      include: { connectedAccount: { select: { provider: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      at: row.startsAt,
      attendeeEmails: row.attendeeEmails,
      event: {
        ...row,
        provider: row.connectedAccount.provider,
        attendees: row.attendees ?? [],
        organizer: row.organizer ?? null,
      } as unknown as ActivityCalendarEvent,
    }));
  }

  async messageRecords(messageIds: string[], model: RecordModel, access: RecordAccessMap) {
    if (!messageIds.length) return [];
    const readableTypes = model.types
      .filter((type) => !type.archived)
      .map(
        (type) =>
          Prisma.sql`(record."typeId" = ${type.id} AND ${recordReadPredicate(this.companyId, access.get(type.id) ?? { access: "none", userId: this.userId }, Prisma.sql`record`)})`,
      );
    const rows = await this.prisma.$queryRaw<Array<{ id: string; typeId: string; recordId: string }>>(Prisma.sql`
      SELECT message.id, association."typeId", association."recordId"
      FROM "MessagingMessage" message
      JOIN "MessagingThreadRecordLink" association ON association."companyId" = ${this.companyId} AND association."threadId" = message."messagingThreadId"
      JOIN "CrmRecord" record ON record."companyId" = ${this.companyId} AND record."typeId" = association."typeId" AND record.id = association."recordId" AND record."deletedAt" IS NULL
      WHERE message."companyId" = ${this.companyId} AND message.id IN (${Prisma.join(messageIds)})
        AND (${readableTypes.length ? Prisma.join(readableTypes, " OR ") : Prisma.sql`FALSE`})
    `);
    return rows.map((row) => ({ id: row.id, ref: { typeId: row.typeId, recordId: row.recordId } }));
  }
}
