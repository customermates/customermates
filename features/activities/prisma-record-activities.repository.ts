import type { PermissionService } from "@/core/base/permission.service";
import { TenantRepository } from "@/core/base/tenant-repository";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { Action, Prisma, Resource } from "@/generated/prisma";
import type { RecordActivitiesRepo, RecordActivityActor } from "./record-activities.repo";
import type { RecordActivitiesInput } from "./record-activities.schema";
import type { RecordModel } from "@/features/records/record-model.schema";
import type { RecordAccessMap } from "@/features/records/record-query.schema";
import type { ActivityKind } from "./activity-kinds";
import type { MessagingActivityIndex } from "./messaging-activity-source";
import {
  compileRecordActivityIndex,
  compileRecordActivityScope,
  compileRecordHistoryScope,
  type RecordActivityIndexRow,
} from "./record-activity-query";
import type { RecordRef } from "@/features/records/record-model.schema";
import { WIKI_PAGE_AUDIT_EVENTS } from "@/features/wiki/wiki-audit-events";
import { systemActorProcess } from "./system-actor-process";
import { OPERATOR_WORKSPACE_READ_ACTIONS } from "./operator-workspace-reads";
import { storedEventVia } from "@/core/types/event-via";
import { RecordRevisionChangeSchema } from "@/features/records/record-revision.schema";
import { RecordModelSchema } from "@/features/records/record-model.schema";
import { historicalRecordModel, historicalRevisionChange } from "@/features/records/historical-record-model";

export class PrismaRecordActivitiesRepo extends TenantRepository implements RecordActivitiesRepo {
  constructor(
    private readonly permissions: PermissionService,
    private readonly messaging: MessagingActivityIndex,
  ) {
    super();
  }

  index(
    input: RecordActivitiesInput,
    model: RecordModel,
    access: RecordAccessMap,
    available: ActivityKind[],
    trashed: RecordRef[] = [],
  ) {
    return this.prisma.$queryRaw<RecordActivityIndexRow[]>(
      compileRecordActivityIndex(
        this.companyId,
        this.userId,
        input,
        model,
        access,
        available,
        this.messaging,
        this.permissions.has(Resource.wiki, Action.readAll),
        trashed,
      ),
    );
  }

  private async actorsCompanyWide(ids: Array<string | null>) {
    const actors = await this.prisma.user.findMany({
      where: { companyId: this.companyId, id: { in: ids.filter((id): id is string => Boolean(id)) } },
      select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true },
    });
    const byId = new Map(actors.map(({ id, ...actor }) => [id, actor]));
    const blank: RecordActivityActor = { firstName: "", lastName: "", email: "", avatarUrl: null };
    return (id: string | null): RecordActivityActor => {
      const user = id ? byId.get(id) : undefined;
      if (user) return user;
      if (!id || id.startsWith("system:")) return { ...blank, system: systemActorProcess(id) };
      return blank;
    };
  }

  async eventsCompanyWide(ids: string[]) {
    if (!ids.length) return [];
    const events = await this.prisma.eventLog.findMany({
      where: {
        companyId: this.companyId,
        id: { in: ids },
        ...(this.permissions.has(Resource.wiki, Action.readAll)
          ? {}
          : { kind: { notIn: [...WIKI_PAGE_AUDIT_EVENTS] } }),
      },
    });
    const actor = await this.actorsCompanyWide(events.map((event) => event.actorId));
    return events.map((event) => {
      const via = storedEventVia(event.via);
      return { ...event, actor: { ...actor(event.actorId), ...(via ? { via } : {}) } };
    });
  }

  async operatorReadsCompanyWide(ids: string[]) {
    if (!ids.length) return [];
    const reads = await this.operatorReadsOfWorkspaceUnscoped(this.companyId, ids);
    const actor: RecordActivityActor = { firstName: "", lastName: "", email: "", avatarUrl: null, system: "operator" };
    return reads.map((read) => ({ ...read, actor }));
  }

  @BypassTenantGuard
  private operatorReadsOfWorkspaceUnscoped(companyId: string, ids: string[]) {
    return this.prisma.operatorAuditEvent.findMany({
      where: { targetCompanyId: companyId, id: { in: ids }, action: { in: [...OPERATOR_WORKSPACE_READ_ACTIONS] } },
      select: { id: true, action: true, reason: true, createdAt: true },
    });
  }

  async configurationsCompanyWide(ids: string[]) {
    const requested = ids.map(Number);
    const rows = requested.length
      ? await this.prisma.recordSchemaRevision.findMany({
          where: {
            companyId: this.companyId,
            revision: { in: [...new Set(requested.flatMap((revision) => [revision, revision - 1]))] },
          },
          select: { revision: true, createdAt: true, actorId: true, change: true, snapshot: true },
        })
      : [];
    const snapshots = new Map(
      rows.map((row) => [row.revision, RecordModelSchema.parse(historicalRecordModel(row.snapshot))]),
    );
    const parsed = rows.flatMap((row) => {
      if (!requested.includes(row.revision)) return [];
      const result = RecordRevisionChangeSchema.safeParse(historicalRevisionChange(row.change));
      return result.success
        ? [{ revision: row.revision, createdAt: row.createdAt, actorId: row.actorId, change: result.data }]
        : [];
    });
    const [actor, roles] = await Promise.all([
      this.actorsCompanyWide(parsed.map((revision) => revision.actorId)),
      parsed.length
        ? this.prisma.userRole.findMany({ where: { companyId: this.companyId }, select: { id: true, name: true } })
        : [],
    ]);
    return {
      revisions: parsed.map(({ actorId, ...revision }) => ({
        ...revision,
        actor: { ...actor(actorId), ...(revision.change.via ? { via: revision.change.via } : {}) },
        models: [revision.revision, revision.revision - 1].flatMap((key) => {
          const model = snapshots.get(key);
          return model ? [model] : [];
        }),
      })),
      roleNames: new Map(roles.map((role) => [role.id, role.name])),
    };
  }

  async membersCompanyWide(ids: string[]) {
    if (!ids.length) return [];
    return this.prisma.user.findMany({
      where: { companyId: this.companyId, id: { in: ids } },
      select: { id: true, firstName: true, lastName: true, avatarUrl: true },
    });
  }

  async hasHistoryCompanyWide(ref: RecordRef) {
    const event = await this.prisma.eventLog.findFirst({
      where: { companyId: this.companyId, subjectKind: "record", subjectTypeId: ref.typeId, subjectId: ref.recordId },
      select: { id: true },
    });
    return Boolean(event);
  }

  async relatedRecords(
    index: RecordActivityIndexRow[],
    input: RecordActivitiesInput,
    model: RecordModel,
    access: RecordAccessMap,
    trashed: RecordRef[] = [],
  ) {
    const recordIds = index.filter((row) => row.kind === "record").map((row) => row.id);
    if (!recordIds.length) return [];
    const scope = compileRecordActivityScope(this.companyId, this.userId, input, model, access, trashed);
    const history = compileRecordHistoryScope(this.companyId, input, model, access);
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; kind: string; typeId: string; recordId: string }>
    >(Prisma.sql`
      WITH activity_scope AS (${scope}), history_scope AS (${history})
      SELECT event.id, 'record'::text AS kind, event."subjectTypeId" AS "typeId", event."subjectId" AS "recordId" FROM "EventLog" event
      JOIN history_scope scope ON scope."typeId" = event."subjectTypeId" AND scope.id = event."subjectId"
      WHERE event."companyId" = ${this.companyId} AND event."subjectKind" = 'record' AND event.id IN (${Prisma.join(recordIds)})
    `);
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      ref: { typeId: row.typeId, recordId: row.recordId },
    }));
  }
}
