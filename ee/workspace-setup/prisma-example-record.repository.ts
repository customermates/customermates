import type { RecordRef } from "@/features/records/record-model.schema";
import type { ExampleRecordChange, ExampleRecordLink, ExampleRecordRepo } from "./example-record.repo";

import { TenantRepository } from "@/core/base/tenant-repository";
import { Prisma } from "@/generated/prisma";

function idsOf(refs: RecordRef[]) {
  return {
    typeIds: [...new Set(refs.map((ref) => ref.typeId))],
    recordIds: [...new Set(refs.map((ref) => ref.recordId))],
  };
}

export class PrismaExampleRecordRepo extends TenantRepository implements ExampleRecordRepo {
  async findLinksCompanyWide(refs: RecordRef[]): Promise<ExampleRecordLink[]> {
    if (!refs.length) return [];
    const { typeIds, recordIds } = idsOf(refs);
    const rows = await this.prisma.recordLink.findMany({
      where: {
        companyId: this.companyId,
        deletedAt: null,
        OR: [
          { sourceTypeId: { in: typeIds }, sourceId: { in: recordIds } },
          { targetTypeId: { in: typeIds }, targetId: { in: recordIds } },
        ],
      },
      select: { relationId: true, sourceTypeId: true, sourceId: true, targetTypeId: true, targetId: true },
    });
    return rows.map((row) => ({
      relationId: row.relationId,
      source: { typeId: row.sourceTypeId, recordId: row.sourceId },
      target: { typeId: row.targetTypeId, recordId: row.targetId },
    }));
  }

  async findChangesCompanyWide(refs: RecordRef[]): Promise<ExampleRecordChange[]> {
    if (!refs.length) return [];
    const { typeIds, recordIds } = idsOf(refs);
    const rows = await this.prisma.$queryRaw<Array<Omit<ExampleRecordChange, "ref"> & RecordRef>>(Prisma.sql`
      SELECT event."subjectTypeId" AS "typeId", event."subjectId" AS "recordId", event.kind, event."causeId",
        event.payload->'cause'->>'kind' IS DISTINCT FROM 'mutation'
          OR COALESCE(event.payload->'cause' ? 'ruleChain', false) AS automatic,
        COALESCE(event.payload->'changedFieldIds', '[]'::jsonb) AS "changedFieldIds",
        COALESCE(jsonb_typeof(event.payload->'assignments') = 'object', false) AS "assignmentsChanged",
        COALESCE(jsonb_typeof(event.payload->'identities') = 'object', false) AS "identitiesChanged",
        COALESCE(event.payload->'links', '[]'::jsonb) AS links
      FROM "EventLog" event
      WHERE event."companyId" = ${this.companyId} AND event."subjectKind" = 'record'
        AND event."subjectTypeId" = ANY(${typeIds}::text[]) AND event."subjectId" = ANY(${recordIds}::text[])
        AND event.kind IN ('record.created', 'record.updated', 'record.deleted', 'record.restored')
    `);
    return rows.map(({ typeId, recordId, ...change }) => ({ ref: { typeId, recordId }, ...change }));
  }

  async findRefsInConversationsCompanyWide(refs: RecordRef[]): Promise<RecordRef[]> {
    if (!refs.length) return [];
    const { typeIds, recordIds } = idsOf(refs);
    const where = { companyId: this.companyId, typeId: { in: typeIds }, recordId: { in: recordIds } };
    const select = { typeId: true, recordId: true };
    const [threads, meetings] = await Promise.all([
      this.prisma.messagingThreadRecordLink.findMany({ where, select, distinct: ["typeId", "recordId"] }),
      this.prisma.calendarEventRecordLink.findMany({ where, select, distinct: ["typeId", "recordId"] }),
    ]);
    return [...threads, ...meetings];
  }
}
