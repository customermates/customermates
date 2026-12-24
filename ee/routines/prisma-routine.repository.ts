import { unwindFailure } from "@/core/validation/failure-unwind";
import type { PlanRoutinePauseRepo } from "@/ee/subscription/plan-routine-pause.repo";
import { RECORD_EVENT_KINDS, type RecordEventKind } from "@/features/records/record-event.schema";
import type { RoutineRunLinkArgs, RoutineRunLinkRepo } from "@/ee/agent-chat/routine-run-link.repo";
import type { RoutineConversationPurgeRepo } from "./routine-conversation-purge.repo";
import type { RoutineLabelRepo } from "./routine-label.repo";
import type { PermissionService } from "@/core/base/permission.service";
import type { RepoArgs } from "@/core/utils/types";
import { RecordFieldSchema } from "@/features/records/record-model.schema";
import type { DeleteRoutineRepo } from "./delete-routine.repo";
import type { GetRoutineRunsRepo } from "./get-routine-runs.repo";
import type { GetRoutinesRepo } from "./get-routines.repo";
import type { GetRoutineByIdRepo } from "./get-routine-by-id.repo";
import type { PauseRoutineRepo } from "./pause-routine.repo";
import type { ReconcileRoutineRunsRepo } from "./reconcile-routine-runs.repo";
import type { ReleaseOwnerRoutinesRepo } from "./release-owner-routines.repo";
import type { RoutineRunPage } from "./routine-history";
import { encodeRoutineRunCursor, type RoutineRunCursor } from "./routine-run-cursor";
import type { RoutineDto, RoutineRunDto } from "./routine.schema";
import type { RunRoutineNowRepo } from "./run-routine-now.repo";
import type { StartRoutineRunRepo } from "./start-routine-run.repo";
import type { SweepDueRoutinesRepo } from "./sweep-due-routines.repo";
import type { AdmittedRoutineRun, TriggerRoutinesRepo } from "./trigger-routines.repo";
import type { UpsertRoutineRepo } from "./upsert-routine.repo";

import type { GroupCountRow, GroupLabel } from "@/core/base/grouping/group-axis";
import type { GroupScope } from "@/core/base/grouping/group-scope";
import type { GroupableFieldSpec } from "@/core/base/grouping/groupable-field";
import type { DateBucket } from "@/core/base/grouping/grouping.schema";
import type { AgentTurnTerminalCode } from "@/generated/prisma";

import {
  AgentConversationOrigin,
  Prisma,
  Resource,
  RoutineRunStatus,
  RoutineTriggerKind,
  Status,
} from "@/generated/prisma";

import { FilterSchema, type Filter, type GetQueryParams } from "@/core/base/base-get.schema";
import { QueryRepository } from "@/core/base/query-repository";
import { dateBucketEntry, dateBucketLadder } from "@/core/base/grouping/date-buckets";
import { dateGroupables, relationGroupables } from "@/core/base/grouping/groupable-field";
import { DEFAULT_DATE_BUCKET, MAX_AXIS_GROUPS, NO_VALUE_GROUP_KEY } from "@/core/base/grouping/grouping.schema";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { Transaction } from "@/core/decorators/transaction.decorator";
import { FilterFieldKey } from "@/core/types/filter-field-key";
import { FILTER_FIELD_DEFAULT_OPERATORS } from "@/core/types/filter-field-operators";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { HOUR_MS } from "@/core/utils/date";
import { isAgentTurnStopReason } from "@/ee/agent-chat/agent-turn-request";
import type { RecordEventSubscriptionRepo } from "@/features/records/record-event-subscription.repo";
import { userAccessWhere } from "@/features/user/user-access";
import { routineAccessWhere } from "./routine-access";
import { routineRunTriggerContext } from "./routine-run-trigger-context";
import { RoutineRecordTriggerSchema } from "./routine.schema";
import { agentMicrocentsFromStorage, agentMicrocentsToCredits } from "@/ee/agent-chat/agent-credit-policy";

import {
  ROUTINE_DISABLED_REASON_ADMIN_PAUSED,
  ROUTINE_DISABLED_REASON_OWNER_PAUSED,
  ROUTINE_DISABLED_REASON_OWNER_UNAVAILABLE,
  ROUTINE_DISABLED_REASON_PLAN_PAUSED,
} from "./routine-disabled-reason";
import { type RoutineEventAccess } from "./routine-event-access";
import { DEFAULT_ROUTINE_MAX_RUNS_PER_HOUR, type RoutineCountLimit } from "./routine-run-limits";
import { routineRunStatusFor, summarizeAssistantParts } from "./routine-run-outcome";
import { DEFAULT_ROUTINE_TIMEZONE, nextCronOccurrence, parseCronExpression } from "./routine-schedule";

const ROUTINE_OWNER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
  status: true,
} as const;

const ROUTINE_SELECT = {
  id: true,
  ownerUserId: true,
  owner: { select: ROUTINE_OWNER_SELECT },
  name: true,
  prompt: true,
  enabled: true,
  triggerKind: true,
  cronExpression: true,
  timezone: true,
  triggerEvents: true,
  triggerFilters: true,
  debounceSeconds: true,
  nextRunAt: true,
  lastRunAt: true,
  lastRunStatus: true,
  disabledReason: true,
  createdAt: true,
  updatedAt: true,
} as const;

const ROUTINE_RUN_SELECT = {
  id: true,
  routineId: true,
  executedByUserId: true,
  executedByName: true,
  conversationId: true,
  turnRequestId: true,
  status: true,
  triggerKind: true,
  triggerEvent: true,
  triggerEntityId: true,
  triggerPayload: true,
  scheduledFor: true,
  startedAt: true,
  finishedAt: true,
  terminalCode: true,
  chargedMicrocents: true,
  summary: true,
  error: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { wikiProposals: true } },
} as const;

function ownerName(owner: { firstName: string; lastName: string }): string {
  return `${owner.firstName} ${owner.lastName}`.trim();
}

function storedRoutineFilters(value: unknown): Filter[] {
  const parsed = FilterSchema.array().safeParse(value);
  if (!parsed.success) throw new Error("Stored Routine trigger filters are invalid.");

  return parsed.data;
}

type RoutineRunRow = Omit<
  RoutineRunDto,
  "triggerContext" | "stopReason" | "chargedCredits" | "chargedPct" | "wikiProposalCount"
> & {
  triggerPayload: unknown;
  chargedMicrocents: bigint;
  _count: { wikiProposals: number };
};

function routineRunChargedPct(chargedMicrocents: number, allowanceMicrocents: number | null): number | null {
  if (allowanceMicrocents === null || allowanceMicrocents <= 0) return null;
  if (chargedMicrocents <= 0) return 0;
  return Math.max(0.01, Math.round((chargedMicrocents / allowanceMicrocents) * 10_000) / 100);
}

function routineRunDto(
  row: RoutineRunRow,
  storedStopReason: string | null,
  allowanceMicrocents: number | null = null,
): RoutineRunDto {
  const { triggerPayload, chargedMicrocents, _count, ...run } = row;
  if (storedStopReason !== null && !isAgentTurnStopReason(storedStopReason))
    throw new Error("Stored agent turn stop reason is invalid.");
  const charged = agentMicrocentsFromStorage(chargedMicrocents, "Routine run charge");

  return {
    ...run,
    chargedCredits: agentMicrocentsToCredits(charged),
    chargedPct: routineRunChargedPct(charged, allowanceMicrocents),
    wikiProposalCount: _count.wikiProposals,
    stopReason: storedStopReason,
    triggerContext: routineRunTriggerContext(run.triggerEvent, triggerPayload),
  };
}

function routineDto(row: unknown): RoutineDto {
  const stored = row as Omit<RoutineDto, "triggerFilters"> & { triggerFilters: unknown };
  const routine: RoutineDto = {
    ...stored,
    triggerFilters: storedRoutineFilters(stored.triggerFilters),
  };
  if (routine.owner?.status === Status.active) return routine;

  return {
    ...routine,
    enabled: false,
    disabledReason: routine.disabledReason ?? ROUTINE_DISABLED_REASON_OWNER_UNAVAILABLE,
  };
}

function resolveNextRunAt(
  routine: {
    cronExpression: string | null;
    timezone: string | null;
  },
  after: Date,
): Date | null {
  if (routine.cronExpression) {
    const parsed = parseCronExpression(routine.cronExpression);
    if (!parsed.ok) return null;

    return nextCronOccurrence(parsed.cron, after, routine.timezone ?? DEFAULT_ROUTINE_TIMEZONE);
  }

  return null;
}

export class PrismaRoutineRepo
  extends QueryRepository<Prisma.RoutineWhereInput>
  implements
    GetRoutinesRepo,
    GetRoutineByIdRepo,
    GetRoutineRunsRepo,
    UpsertRoutineRepo,
    DeleteRoutineRepo,
    PauseRoutineRepo,
    RunRoutineNowRepo,
    StartRoutineRunRepo,
    SweepDueRoutinesRepo,
    ReconcileRoutineRunsRepo,
    ReleaseOwnerRoutinesRepo,
    TriggerRoutinesRepo,
    RoutineLabelRepo,
    RoutineRunLinkRepo,
    PlanRoutinePauseRepo
{
  constructor(
    private readonly routineEventAccess: RoutineEventAccess,
    private readonly subscriptions: RecordEventSubscriptionRepo,
    private readonly permissions: PermissionService,
    private readonly conversations: () => RoutineConversationPurgeRepo,
    private readonly scopedCompanyId?: string,
  ) {
    super();
  }

  override get companyId(): string {
    return this.scopedCompanyId ?? super.companyId;
  }

  private async withRecordTriggers(rows: RoutineDto[], companyId: string, readable = false): Promise<RoutineDto[]> {
    const ids = rows.map((row) => row.id);
    const subscriptions =
      readable && this.scopedCompanyId === undefined
        ? await this.subscriptions.findReadable(ids)
        : await this.subscriptions.findUnscoped(companyId, ids);
    const byId = new Map(subscriptions.filter((row) => row.kind === "routine").map((row) => [row.id, row]));
    return rows.map((row) => {
      const subscription = byId.get(row.id);
      return {
        ...row,
        recordTrigger: subscription?.query
          ? RoutineRecordTriggerSchema.parse({
              query: subscription.query,
              changedFieldIds: subscription.changedFieldIds,
            })
          : null,
        recordSources: subscription?.sources ?? null,
      };
    });
  }

  private async saveRecordTrigger(
    routine: { id: string; triggerKind: RoutineTriggerKind; triggerEvents: string[]; enabled: boolean },
    trigger: RoutineDto["recordTrigger"],
    sources: RoutineDto["recordSources"],
    action: "create" | "update",
    expectedSchemaRevision?: number,
  ) {
    const subscriptions = this.subscriptions;
    const generic =
      routine.triggerKind === "event" && routine.triggerEvents.some((event) => event.startsWith("record."));
    if (!generic) {
      await subscriptions.remove(routine.id);
      return;
    }
    if (
      (!trigger && !sources?.length) ||
      (trigger && routine.triggerEvents.some((event) => !event.startsWith("record.")))
    )
      throw unwindFailure(CustomErrorCode.recordConfigurationInvalid);
    await subscriptions.save(
      {
        id: routine.id,
        kind: "routine",
        ownerUserId: this.user.id,
        typeId: trigger?.query.typeId ?? null,
        query: trigger?.query ?? null,
        changedFieldIds: trigger?.changedFieldIds ?? [],
        sources: sources ?? null,
        events: routine.triggerEvents.filter((event): event is RecordEventKind =>
          (RECORD_EVENT_KINDS as readonly string[]).includes(event),
        ),
        enabled: routine.enabled,
      },
      action,
      expectedSchemaRevision,
    );
  }

  getSearchableFields() {
    return [{ field: "name" }];
  }

  getSortableFields() {
    return [
      { field: "name", resolvedFields: ["name"], collate: true },
      { field: "nextRunAt", resolvedFields: ["nextRunAt"], nullable: true },
      { field: "lastRunAt", resolvedFields: ["lastRunAt"], nullable: true },
      { field: "createdAt", resolvedFields: ["createdAt"] },
      { field: "updatedAt", resolvedFields: ["updatedAt"] },
    ];
  }

  getNullableFilterFields() {
    return [FilterFieldKey.ownerUserId];
  }

  getFilterableFields() {
    return Promise.resolve([
      {
        field: FilterFieldKey.ownerUserId,
        operators: FILTER_FIELD_DEFAULT_OPERATORS[FilterFieldKey.ownerUserId],
      },
      {
        field: FilterFieldKey.createdAt,
        operators: FILTER_FIELD_DEFAULT_OPERATORS[FilterFieldKey.createdAt],
      },
      {
        field: FilterFieldKey.updatedAt,
        operators: FILTER_FIELD_DEFAULT_OPERATORS[FilterFieldKey.updatedAt],
      },
    ]);
  }

  getGroupableFields(): Promise<GroupableFieldSpec[]> {
    if (!this.permissions.canRead(Resource.routines)) return Promise.resolve([]);

    return Promise.resolve([
      ...relationGroupables("routine", { ownerUserId: this.permissions.canRead(Resource.users) }),
      ...dateGroupables("routine", { createdAt: true, updatedAt: true }),
    ]);
  }

  async getItems(params: GetQueryParams) {
    const access = routineAccessWhere(this.permissions);
    const rows = await this.list({
      model: "routine",
      baseWhere: params.groupScope ? { ...access, AND: [this.groupWhere(params.groupScope)] } : access,
      select: ROUTINE_SELECT,
      params,
      map: routineDto,
    });
    return this.withRecordTriggers(rows, this.companyId, true);
  }

  async getCount(params: GetQueryParams) {
    const { where } = await this.buildQueryArgs(params, routineAccessWhere(this.permissions));

    return this.prisma.routine.count({ where });
  }

  async countByGroup({
    spec,
    params,
    bucket,
    now,
  }: {
    spec: GroupableFieldSpec;
    params: GetQueryParams;
    bucket?: DateBucket;
    now?: string;
  }): Promise<GroupCountRow[]> {
    const { where } = await this.buildQueryArgs(params, routineAccessWhere(this.permissions));
    const within = (scope: Prisma.RoutineWhereInput): Prisma.RoutineWhereInput => ({
      ...where,
      AND: [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), scope],
    });
    const count = (scope: Prisma.RoutineWhereInput) => this.prisma.routine.count({ where: within(scope) });

    if (spec.kind === "relation") {
      const owner = { owner: userAccessWhere(this.permissions) };
      const [rows, noValue] = await Promise.all([
        this.prisma.routine.groupBy({
          by: ["ownerUserId"],
          where: within(owner),
          _count: { _all: true },
          orderBy: { _count: { ownerUserId: "desc" } },
          take: MAX_AXIS_GROUPS + 1,
        }),
        count({ NOT: owner }),
      ]);

      return [
        ...rows.map((row) => ({ key: String(row.ownerUserId), count: row._count._all })),
        ...(noValue > 0 ? [{ key: NO_VALUE_GROUP_KEY, count: noValue }] : []),
      ];
    }

    const ladder = dateBucketLadder(bucket ?? DEFAULT_DATE_BUCKET, now ? new Date(now) : new Date());
    const counts = await Promise.all(
      ladder.map((entry) => count(this.groupWhere({ spec, key: entry.key, bucket, now }))),
    );

    return ladder.map((entry, index) => ({ key: entry.key, count: counts[index] }));
  }

  async resolveGroupLabels(spec: GroupableFieldSpec, keys: readonly string[]): Promise<Map<string, GroupLabel>> {
    if (spec.kind !== "relation" || keys.length === 0) return new Map();

    const users = await this.prisma.user.findMany({
      where: { companyId: this.companyId, AND: [{ id: { in: [...keys] } }, userAccessWhere(this.permissions)] },
      select: { id: true, firstName: true, lastName: true, avatarUrl: true },
    });

    return new Map(
      users.map((user) => [
        user.id,
        { label: [user.firstName, user.lastName].filter(Boolean).join(" "), avatarUrl: user.avatarUrl },
      ]),
    );
  }

  private groupWhere({ spec, key, bucket, now }: GroupScope): Prisma.RoutineWhereInput {
    switch (spec.kind) {
      case "relation": {
        const owner = { owner: userAccessWhere(this.permissions) };
        return key === NO_VALUE_GROUP_KEY ? { NOT: owner } : { ownerUserId: key, ...owner };
      }
      case "dateBucket": {
        const entry = dateBucketEntry(key, bucket ?? DEFAULT_DATE_BUCKET, now ? new Date(now) : new Date());
        if (!entry) return { id: { in: [] } };
        const column = spec.column === "updatedAt" ? "updatedAt" : "createdAt";
        return { [column]: { ...(entry.start ? { gte: entry.start } : {}), ...(entry.end ? { lt: entry.end } : {}) } };
      }
      default:
        throw new Error(`Routines cannot group by ${spec.kind} (${spec.field})`);
    }
  }

  async findReadableRoutineById(id: string): Promise<RoutineDto | null> {
    const routine = await this.prisma.routine.findFirst({
      where: { id, companyId: this.companyId, deletedAt: null, AND: [routineAccessWhere(this.permissions)] },
      select: ROUTINE_SELECT,
    });

    return routine ? (await this.withRecordTriggers([routineDto(routine)], this.companyId, true))[0] : null;
  }

  async getRoutineByIdOrThrow(id: string): Promise<RoutineDto> {
    const routine = await this.prisma.routine.findFirstOrThrow({
      where: { id, companyId: this.companyId, deletedAt: null },
      select: ROUTINE_SELECT,
    });

    return (await this.withRecordTriggers([routineDto(routine)], this.companyId, true))[0];
  }

  async isEligibleRoutineOwner(userId: string): Promise<boolean> {
    return (
      (await this.prisma.user.count({
        where: { id: userId, companyId: this.companyId, status: Status.active },
      })) === 1
    );
  }

  async isActiveSystemAdministrator(userId: string): Promise<boolean> {
    return (
      (await this.prisma.user.count({
        where: {
          id: userId,
          companyId: this.companyId,
          status: Status.active,
          role: { companyId: this.companyId, isSystemRole: true },
        },
      })) === 1
    );
  }

  async assertReadableRoutineOrThrow(routineId: string): Promise<void> {
    await this.prisma.routine.findFirstOrThrow({
      where: { id: routineId, companyId: this.companyId, AND: [routineAccessWhere(this.permissions)] },
      select: { id: true },
    });
  }

  async countRunsSince(routineIds: string[], since: Date): Promise<Map<string, number>> {
    if (routineIds.length === 0) return new Map();
    const rows = await this.prisma.routineRun.groupBy({
      by: ["routineId"],
      where: {
        companyId: this.companyId,
        routineId: { in: routineIds },
        routine: routineAccessWhere(this.permissions),
        createdAt: { gte: since },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.routineId, row._count._all]));
  }

  async getRoutineRuns(routineId: string, limit: number, decoded: RoutineRunCursor | null): Promise<RoutineRunPage> {
    const rows = await this.prisma.routineRun.findMany({
      where: {
        routineId,
        companyId: this.companyId,
        routine: routineAccessWhere(this.permissions),
        ...(decoded
          ? {
              OR: [{ createdAt: { lt: decoded.createdAt } }, { createdAt: decoded.createdAt, id: { lt: decoded.id } }],
            }
          : {}),
      },
      select: ROUTINE_RUN_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });

    const pageRows = rows.slice(0, limit);
    const turnRequestIds = [
      ...new Set(pageRows.flatMap((row) => (row.turnRequestId === null ? [] : [row.turnRequestId]))),
    ];
    const linkedTurns =
      turnRequestIds.length === 0
        ? []
        : await this.prisma.agentTurnRequest.findMany({
            where: { id: { in: turnRequestIds }, companyId: this.companyId },
            select: { id: true, conversationId: true, userId: true, stopReason: true },
          });
    const linkedTurnsById = new Map(linkedTurns.map((turn) => [turn.id, turn]));
    const turnAllowances =
      turnRequestIds.length === 0
        ? []
        : await this.prisma.agentUsageEvent.findMany({
            where: { turnRequestId: { in: turnRequestIds }, companyId: this.companyId, purpose: "turn" },
            select: { turnRequestId: true, allowanceMicrocentsSnapshot: true },
          });
    const allowanceByTurnId = new Map(
      turnAllowances.flatMap((event) =>
        event.turnRequestId === null
          ? []
          : [
              [
                event.turnRequestId,
                agentMicrocentsFromStorage(event.allowanceMicrocentsSnapshot, "Routine run allowance snapshot"),
              ] as const,
            ],
      ),
    );
    const runs = pageRows.map((row) => {
      const linkedTurn = row.turnRequestId === null ? null : linkedTurnsById.get(row.turnRequestId);
      const storedStopReason =
        linkedTurn?.conversationId === row.conversationId && linkedTurn.userId === row.executedByUserId
          ? linkedTurn.stopReason
          : null;

      return routineRunDto(
        row as RoutineRunRow,
        storedStopReason,
        row.turnRequestId === null ? null : (allowanceByTurnId.get(row.turnRequestId) ?? null),
      );
    });
    const last = runs.at(-1);

    return {
      runs,
      nextCursor:
        rows.length > limit && last ? encodeRoutineRunCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  }

  @Transaction
  async upsertRoutineOrThrow(
    args: RepoArgs<UpsertRoutineRepo, "upsertRoutineOrThrow">,
    routineLimit: RoutineCountLimit = "unlimited",
  ): Promise<RoutineDto> {
    const { companyId, id: userId } = this.user;
    const { id, ...input } = args;
    const now = new Date();

    const ownerIsEligible =
      (await this.prisma.user.count({
        where: { id: userId, companyId, status: Status.active },
      })) === 1;
    if (!ownerIsEligible) throw new Error("Routine owner is no longer eligible");
    if (input.recordTrigger && input.expectedSchemaRevision === undefined)
      throw unwindFailure(CustomErrorCode.recordSchemaChanged, "conflict");

    if (id) {
      const existing = await this.prisma.routine.findFirstOrThrow({
        where: { id, companyId, ownerUserId: userId, deletedAt: null },
        select: ROUTINE_SELECT,
      });
      const previous = (await this.withRecordTriggers([routineDto(existing)], companyId))[0];

      const triggerKind = input.triggerKind ?? existing.triggerKind;
      const scheduled = triggerKind === RoutineTriggerKind.schedule;
      const switchingToSchedule = existing.triggerKind !== RoutineTriggerKind.schedule && scheduled;
      const cronExpression = scheduled
        ? input.cronExpression === undefined
          ? switchingToSchedule
            ? null
            : existing.cronExpression
          : input.cronExpression
        : null;
      const timezone = scheduled
        ? input.timezone === undefined
          ? switchingToSchedule
            ? DEFAULT_ROUTINE_TIMEZONE
            : existing.timezone
          : input.timezone
        : null;
      if (scheduled && !cronExpression) throw new Error("Scheduled routines require a cron expression");
      const enabled = input.enabled ?? existing.enabled;
      const triggerEvents = input.triggerEvents ?? existing.triggerEvents;
      if (triggerKind === RoutineTriggerKind.event && triggerEvents.length === 0)
        throw new Error("Event routines require at least one trigger event");

      await this.prisma.routine.update({
        where: {
          id,
          companyId,
          deletedAt: null,
          ownerUserId: userId,
          owner: { status: Status.active },
        },
        data: {
          name: input.name,
          prompt: input.prompt,
          enabled: input.enabled,
          triggerKind,
          cronExpression,
          timezone,
          triggerEvents: input.triggerEvents,
          triggerFilters: [],
          debounceSeconds: input.debounceSeconds,
          nextRunAt: enabled && scheduled ? resolveNextRunAt({ cronExpression, timezone }, now) : null,
          disabledReason:
            input.enabled === true
              ? null
              : input.enabled === false
                ? ROUTINE_DISABLED_REASON_OWNER_PAUSED
                : existing.disabledReason,
          ...(input.enabled === undefined ? {} : { pausedByPlanAt: null }),
        },
      });

      await this.saveRecordTrigger(
        { id, triggerKind, triggerEvents, enabled },
        input.recordSources?.length
          ? null
          : input.recordTrigger === undefined
            ? previous.recordTrigger
            : input.recordTrigger,
        input.recordSources !== undefined
          ? input.recordSources
          : input.recordTrigger !== undefined
            ? null
            : previous.recordSources,
        "update",
        input.expectedSchemaRevision,
      );

      if (input.enabled === false) await this.settleQueuedRunsForRoutine(id, ROUTINE_DISABLED_REASON_OWNER_PAUSED, now);

      return this.getRoutineByIdOrThrow(id);
    }

    if (
      routineLimit !== "unlimited" &&
      (await this.prisma.routine.count({ where: { companyId, ownerUserId: userId, deletedAt: null } })) >= routineLimit
    )
      throw unwindFailure(CustomErrorCode.routineLimitReached, "conflict", [], { limit: routineLimit });

    const triggerKind = input.triggerKind as RoutineTriggerKind;
    const scheduled = triggerKind === RoutineTriggerKind.schedule;
    const cronExpression = scheduled ? (input.cronExpression ?? null) : null;
    const timezone = scheduled ? (input.timezone ?? DEFAULT_ROUTINE_TIMEZONE) : null;
    if (scheduled && !cronExpression) throw new Error("Scheduled routines require a cron expression");
    const triggerEvents = input.triggerEvents ?? [];
    if (triggerKind === RoutineTriggerKind.event && triggerEvents.length === 0)
      throw new Error("Event routines require at least one trigger event");
    const created = await this.prisma.routine.create({
      data: {
        companyId,
        ownerUserId: userId,
        name: input.name as string,
        prompt: input.prompt as string,
        enabled: input.enabled ?? true,
        triggerKind,
        cronExpression,
        timezone,
        triggerEvents,
        triggerFilters: [],
        debounceSeconds: input.debounceSeconds ?? 300,
        nextRunAt: (input.enabled ?? true) && scheduled ? resolveNextRunAt({ cronExpression, timezone }, now) : null,
      },
      select: { id: true },
    });

    await this.saveRecordTrigger(
      { id: created.id, triggerKind, triggerEvents, enabled: input.enabled ?? true },
      input.recordTrigger,
      input.recordSources,
      "create",
      input.expectedSchemaRevision,
    );

    return this.getRoutineByIdOrThrow(created.id);
  }

  @Transaction
  async trashRoutineUnlessRunningOrThrow(id: string, now: Date): Promise<RoutineDto | null> {
    const routine = await this.getRoutineByIdOrThrow(id);
    const runs = await this.prisma.routineRun.findMany({
      where: { routineId: id, companyId: this.companyId },
      select: { id: true, conversationId: true, status: true },
    });
    const conversationsByRun = await this.routineConversationIdsByRun(runs, this.companyId);
    const conversationIds = [...new Set([...conversationsByRun.values()].flatMap((ids) => [...ids]))];
    if (
      runs.some((run) => run.status === RoutineRunStatus.running) ||
      (await this.activeRoutineConversationIds(this.companyId, conversationIds)).size > 0
    )
      return null;

    await this.prisma.routine.update({ where: { id, companyId: this.companyId }, data: { deletedAt: now } });
    await this.subscriptions.pause(id);
    await this.settleQueuedRunsForRoutine(id, "routineDisabled", now);
    return routine;
  }

  async trashedRoutineOwners(ids: string[]): Promise<Array<{ id: string; ownerUserId: string }>> {
    const routines = await this.prisma.routine.findMany({
      where: { id: { in: ids }, companyId: this.companyId, deletedAt: { not: null } },
      select: { id: true, ownerUserId: true },
      orderBy: { deletedAt: "desc" },
    });
    return routines.flatMap(({ id, ownerUserId }) => (ownerUserId ? [{ id, ownerUserId }] : []));
  }

  async countActiveRoutinesByOwner(ownerUserIds: string[]): Promise<Map<string, number>> {
    const groups = await this.prisma.routine.groupBy({
      by: ["ownerUserId"],
      where: { companyId: this.companyId, ownerUserId: { in: ownerUserIds }, deletedAt: null },
      _count: { _all: true },
    });
    return new Map(
      groups.flatMap((group) => (group.ownerUserId ? [[group.ownerUserId, group._count._all] as const] : [])),
    );
  }

  async restoreTrashed(ids: string[]): Promise<string[]> {
    const now = new Date();
    const routines = await this.prisma.routine.findMany({
      where: { id: { in: ids }, companyId: this.companyId, deletedAt: { not: null } },
      select: { id: true, enabled: true, cronExpression: true, timezone: true, triggerKind: true },
    });
    for (const routine of routines) {
      await this.prisma.routine.update({
        where: { id: routine.id, companyId: this.companyId },
        data: {
          deletedAt: null,
          nextRunAt:
            routine.enabled && routine.triggerKind === RoutineTriggerKind.schedule
              ? resolveNextRunAt(routine, now)
              : null,
        },
      });
      if (routine.enabled) await this.subscriptions.resume(routine.id);
    }
    return routines.map((routine) => routine.id);
  }

  async linkAdmittedTurnCompanyWide(
    args: RoutineRunLinkArgs & { turnRequestId: string; startedAt: Date },
  ): Promise<boolean> {
    const linked = await this.prisma.routineRun.updateMany({
      where: {
        id: args.routineRunId,
        companyId: args.companyId,
        executedByUserId: args.executedByUserId,
        status: RoutineRunStatus.running,
        conversationId: args.conversationId,
        turnRequestId: null,
      },
      data: { turnRequestId: args.turnRequestId, startedAt: args.startedAt },
    });
    return linked.count === 1;
  }

  async linkConversationCompanyWide(args: RoutineRunLinkArgs): Promise<boolean> {
    const linked = await this.prisma.routineRun.updateMany({
      where: {
        id: args.routineRunId,
        companyId: args.companyId,
        executedByUserId: args.executedByUserId,
        status: RoutineRunStatus.running,
        conversationId: null,
        turnRequestId: null,
      },
      data: { conversationId: args.conversationId },
    });
    return linked.count === 1;
  }

  async releaseUnstartedConversationCompanyWide(args: RoutineRunLinkArgs): Promise<boolean> {
    const released = await this.prisma.routineRun.updateMany({
      where: {
        id: args.routineRunId,
        companyId: args.companyId,
        executedByUserId: args.executedByUserId,
        status: RoutineRunStatus.running,
        conversationId: args.conversationId,
        turnRequestId: null,
      },
      data: { status: RoutineRunStatus.queued, conversationId: null, startedAt: null },
    });
    return released.count === 1;
  }

  async purgeTrashed(ids: string[]): Promise<void> {
    const routines = await this.prisma.routine.findMany({
      where: { id: { in: ids }, companyId: this.companyId, deletedAt: { not: null } },
      select: { id: true },
    });
    for (const { id } of routines) {
      const runs = await this.prisma.routineRun.findMany({
        where: { routineId: id, companyId: this.companyId },
        select: { id: true, conversationId: true, status: true },
      });
      const conversationsByRun = await this.routineConversationIdsByRun(runs, this.companyId);
      const conversationIds = [...new Set([...conversationsByRun.values()].flatMap((runIds) => [...runIds]))];
      await this.prisma.routine.delete({ where: { id, companyId: this.companyId } });
      await this.subscriptions.remove(id);
      if (conversationIds.length > 0)
        await this.conversations().deleteUnlinkedRoutineConversationsCompanyWide(this.companyId, conversationIds);
    }
  }

  @Transaction
  async pauseRoutineOrThrow(routineId: string, now: Date): Promise<RoutineDto> {
    await this.getRoutineByIdOrThrow(routineId);
    await this.prisma.routine.update({
      where: { id: routineId, companyId: this.companyId, deletedAt: null },
      data: {
        enabled: false,
        disabledReason: ROUTINE_DISABLED_REASON_ADMIN_PAUSED,
        nextRunAt: null,
        pausedByPlanAt: null,
      },
    });
    await this.settleQueuedRunsForRoutine(routineId, ROUTINE_DISABLED_REASON_ADMIN_PAUSED, now);
    await this.subscriptions.pause(routineId);

    return this.getRoutineByIdOrThrow(routineId);
  }

  private async settleQueuedRunsForRoutine(routineId: string, reason: string, now: Date): Promise<void> {
    const settled = await this.prisma.routineRun.updateMany({
      where: {
        routineId,
        companyId: this.companyId,
        status: RoutineRunStatus.queued,
      },
      data: {
        status: RoutineRunStatus.skipped,
        error: reason,
        finishedAt: now,
      },
    });
    if (settled.count === 0) return;

    await this.prisma.routine.updateMany({
      where: {
        id: routineId,
        companyId: this.companyId,
        OR: [{ lastRunAt: null }, { lastRunAt: { lte: now } }],
      },
      data: {
        lastRunStatus: RoutineRunStatus.skipped,
        lastRunAt: now,
      },
    });
  }

  @Transaction
  async createManualRoutineRunOrThrow(
    routineId: string,
    executedByUserId: string,
    now: Date,
  ): Promise<{ id: string; companyId: string; executedByUserId: string }> {
    const routine = await this.prisma.routine.findFirstOrThrow({
      where: {
        id: routineId,
        companyId: this.companyId,
        ownerUserId: executedByUserId,
        owner: { status: Status.active },
        enabled: true,
        deletedAt: null,
        triggerKind: RoutineTriggerKind.schedule,
      },
      select: {
        id: true,
        owner: { select: ROUTINE_OWNER_SELECT },
      },
    });
    if (!routine.owner) throw new Error("Routine changed before the manual test run could be created");

    return this.prisma.routineRun.create({
      data: {
        companyId: this.companyId,
        routineId: routine.id,
        executedByUserId,
        executedByName: ownerName(routine.owner),
        status: RoutineRunStatus.queued,
        triggerKind: RoutineTriggerKind.schedule,
        scheduledFor: now,
      },
      select: { id: true, companyId: true, executedByUserId: true },
    });
  }

  @BypassTenantGuard
  async findDueRoutinesUnscoped(now: Date, limit: number) {
    const routines = await this.prisma.routine.findMany({
      where: {
        enabled: true,
        deletedAt: null,
        triggerKind: RoutineTriggerKind.schedule,
        ownerUserId: { not: null },
        owner: { status: Status.active },
        nextRunAt: { not: null, lte: now },
      },
      select: {
        id: true,
        companyId: true,
        ownerUserId: true,
        owner: { select: ROUTINE_OWNER_SELECT },
        nextRunAt: true,
        triggerKind: true,
      },
      orderBy: { nextRunAt: "asc" },
      take: limit,
    });

    return routines.flatMap((routine) =>
      routine.ownerUserId && routine.owner
        ? [
            {
              ...routine,
              ownerUserId: routine.ownerUserId,
              owner: routine.owner,
            },
          ]
        : [],
    );
  }

  @BypassTenantGuard
  async claimDueRoutineUnscoped(args: { routineId: string; expectedNextRunAt: Date; now: Date }) {
    const identity = await this.prisma.routine.findUnique({
      where: { id: args.routineId },
      select: { companyId: true },
    });
    if (!identity) return null;

    return this.withCompanyTransaction(identity.companyId, async () => {
      const routine = await this.prisma.routine.findUnique({
        where: { id: args.routineId },
        select: {
          cronExpression: true,
          timezone: true,
          triggerKind: true,
          companyId: true,
          enabled: true,
          ownerUserId: true,
          owner: { select: ROUTINE_OWNER_SELECT },
          nextRunAt: true,
        },
      });
      if (
        !routine?.enabled ||
        !routine.ownerUserId ||
        routine.owner?.status !== Status.active ||
        routine.nextRunAt?.getTime() !== args.expectedNextRunAt.getTime()
      )
        return null;

      const nextRunAt = resolveNextRunAt(routine, args.now);
      const claimed = await this.prisma.routine.updateMany({
        where: {
          id: args.routineId,
          companyId: identity.companyId,
          enabled: true,
          deletedAt: null,
          ownerUserId: routine.ownerUserId,
          owner: { status: Status.active },
          nextRunAt: args.expectedNextRunAt,
        },
        data: { nextRunAt, lastRunAt: args.now },
      });
      if (claimed.count !== 1) return null;

      return this.prisma.routineRun.create({
        data: {
          companyId: routine.companyId,
          routineId: args.routineId,
          executedByUserId: routine.ownerUserId,
          executedByName: ownerName(routine.owner),
          status: RoutineRunStatus.queued,
          triggerKind: routine.triggerKind,
          scheduledFor: args.expectedNextRunAt,
        },
        select: { id: true, companyId: true, executedByUserId: true },
      });
    });
  }

  @BypassTenantGuard
  async findRoutineRunForStartUnscoped(routineRunId: string) {
    const run = await this.prisma.routineRun.findUnique({
      where: { id: routineRunId },
      select: {
        id: true,
        companyId: true,
        status: true,
        triggerEvent: true,
        triggerEntityId: true,
        triggerPayload: true,
        untrustedOrigin: true,
        executedByUserId: true,
        routine: { select: ROUTINE_SELECT },
      },
    });
    if (!run) return null;

    return { ...run, routine: (await this.withRecordTriggers([routineDto(run.routine)], run.companyId))[0] };
  }

  @BypassTenantGuard
  async countRecentRoutineRunsUnscoped(routineId: string, since: Date) {
    return this.prisma.routineRun.count({
      where: {
        routineId,
        createdAt: { gte: since },
        status: { not: RoutineRunStatus.skipped },
      },
    });
  }

  @BypassTenantGuard
  async claimQueuedRoutineRunForOwnerUnscoped(args: {
    routineRunId: string;
    executedByUserId: string;
    now: Date;
  }): Promise<{ routine: RoutineDto } | "runNotQueued" | "triggerChanged"> {
    const identity = await this.prisma.routineRun.findUnique({
      where: { id: args.routineRunId },
      select: { companyId: true },
    });
    if (!identity) return "runNotQueued";

    return this.withCompanyTransaction(identity.companyId, async () => {
      const run = await this.prisma.routineRun.findUnique({
        where: { id: args.routineRunId },
        select: {
          routineId: true,
          status: true,
          executedByUserId: true,
          triggerKind: true,
          triggerEvent: true,
          triggerPayload: true,
          routine: { select: ROUTINE_SELECT },
        },
      });
      if (!run || run.status !== RoutineRunStatus.queued || run.executedByUserId !== args.executedByUserId)
        return "runNotQueued";
      if (
        !run.routine.enabled ||
        run.routine.ownerUserId !== args.executedByUserId ||
        run.routine.owner?.status !== Status.active
      ) {
        await this.prisma.routineRun.updateMany({
          where: { id: args.routineRunId, companyId: identity.companyId, status: RoutineRunStatus.queued },
          data: {
            status: RoutineRunStatus.skipped,
            error: "routineDisabled",
            finishedAt: args.now,
          },
        });
        return "runNotQueued";
      }
      const triggerChanged =
        run.routine.triggerKind !== run.triggerKind ||
        (run.triggerKind === RoutineTriggerKind.event &&
          (!run.triggerEvent || !run.routine.triggerEvents.includes(run.triggerEvent)));
      if (triggerChanged) {
        const skipped = await this.prisma.routineRun.updateMany({
          where: { id: args.routineRunId, companyId: identity.companyId, status: RoutineRunStatus.queued },
          data: {
            status: RoutineRunStatus.skipped,
            error: "startAbandoned",
            finishedAt: args.now,
          },
        });
        if (skipped.count === 1) {
          await this.prisma.routine.updateMany({
            where: {
              id: run.routineId,
              companyId: identity.companyId,
              OR: [{ lastRunAt: null }, { lastRunAt: { lte: args.now } }],
            },
            data: {
              lastRunStatus: RoutineRunStatus.skipped,
              lastRunAt: args.now,
            },
          });
        }

        return "triggerChanged";
      }

      const claimed = await this.prisma.routineRun.updateMany({
        where: {
          id: args.routineRunId,
          companyId: identity.companyId,
          status: RoutineRunStatus.queued,
          executedByUserId: args.executedByUserId,
          routine: {
            enabled: true,
            ownerUserId: args.executedByUserId,
            owner: { status: Status.active },
          },
        },
        data: { status: RoutineRunStatus.running, startedAt: args.now },
      });

      return claimed.count === 1
        ? { routine: (await this.withRecordTriggers([routineDto(run.routine)], identity.companyId))[0] }
        : "runNotQueued";
    });
  }

  @BypassTenantGuard
  async settleRoutineRunUnscoped(args: {
    routineRunId: string;
    routineId: string;
    expectedStatus: RoutineRunStatus;
    status: RoutineRunStatus;
    error?: string | null;
    summary?: string | null;
    chargedMicrocents?: number;
    terminalCode?: AgentTurnTerminalCode | null;
    expectedTurnRequestId?: string | null;
    now: Date;
  }): Promise<boolean> {
    const identity = await this.prisma.routineRun.findUnique({
      where: { id: args.routineRunId },
      select: { companyId: true, routineId: true },
    });
    if (!identity || identity.routineId !== args.routineId) return false;

    return this.withCompanyTransaction(identity.companyId, async () => {
      const settled = await this.prisma.routineRun.updateMany({
        where: {
          id: args.routineRunId,
          companyId: identity.companyId,
          routineId: args.routineId,
          status: args.expectedStatus,
          ...(args.expectedTurnRequestId === undefined ? {} : { turnRequestId: args.expectedTurnRequestId }),
        },
        data: {
          status: args.status,
          error: args.error ?? null,
          summary: args.summary ?? null,
          chargedMicrocents: args.chargedMicrocents ?? 0,
          terminalCode: args.terminalCode ?? null,
          finishedAt: args.now,
        },
      });
      if (settled.count !== 1) return false;

      await this.prisma.routine.updateMany({
        where: {
          id: args.routineId,
          companyId: identity.companyId,
          OR: [{ lastRunAt: null }, { lastRunAt: { lte: args.now } }],
        },
        data: { lastRunStatus: args.status, lastRunAt: args.now },
      });

      return true;
    });
  }

  @BypassTenantGuard
  async blockPendingRoutineRunsForOwnerUnscoped(args: { companyId: string; ownerUserId: string; now: Date }) {
    return this.withCompanyTransaction(args.companyId, async () => {
      const { count } = await this.prisma.routineRun.updateMany({
        where: {
          companyId: args.companyId,
          executedByUserId: args.ownerUserId,
          status: { in: [RoutineRunStatus.queued, RoutineRunStatus.running] },
        },
        data: {
          status: RoutineRunStatus.blocked,
          error: ROUTINE_DISABLED_REASON_OWNER_UNAVAILABLE,
          finishedAt: args.now,
        },
      });

      return count;
    });
  }

  @BypassTenantGuard
  async disableRoutinesForOwnerUnscoped(args: { companyId: string; ownerUserId: string; now: Date }) {
    return this.withCompanyTransaction(args.companyId, async () => {
      const owned = await this.prisma.routine.findMany({
        where: { companyId: args.companyId, ownerUserId: args.ownerUserId },
        select: { id: true },
      });
      if (owned.length === 0) return 0;
      const ids = owned.map((routine) => routine.id);
      const { count } = await this.prisma.routine.updateMany({
        where: { companyId: args.companyId, id: { in: ids } },
        data: {
          enabled: false,
          nextRunAt: null,
          disabledReason: ROUTINE_DISABLED_REASON_OWNER_UNAVAILABLE,
          pausedByPlanAt: null,
        },
      });
      await this.subscriptions.pauseUnscoped(args.companyId, ids);

      return count;
    });
  }

  @BypassTenantGuard
  async disableRoutineUnscoped(routineId: string, reason: string, executedByUserId: string) {
    const identity = await this.prisma.routine.findUnique({
      where: { id: routineId },
      select: { companyId: true },
    });
    if (!identity) return;

    await this.withCompanyTransaction(identity.companyId, async () => {
      const { count } = await this.prisma.routine.updateMany({
        where: { id: routineId, companyId: identity.companyId, ownerUserId: executedByUserId },
        data: { enabled: false, disabledReason: reason, nextRunAt: null, pausedByPlanAt: null },
      });
      if (count > 0) await this.subscriptions.pauseUnscoped(identity.companyId, [routineId]);
    });
  }

  @BypassTenantGuard
  async findCustomColumnLabelsUnscoped(companyId: string, columnIds: string[]): Promise<Record<string, string>> {
    if (columnIds.length === 0) return {};

    const columns = await this.prisma.recordFieldDefinition.findMany({
      where: { companyId, id: { in: columnIds } },
      select: { id: true, definition: true },
    });

    return Object.fromEntries(columns.map((column) => [column.id, RecordFieldSchema.parse(column.definition).label]));
  }

  @BypassTenantGuard
  async findEventRoutinesUnscoped(companyId: string, event: string) {
    const routines = await this.prisma.routine.findMany({
      where: {
        companyId,
        enabled: true,
        deletedAt: null,
        ownerUserId: { not: null },
        owner: { status: Status.active },
        triggerKind: RoutineTriggerKind.event,
        triggerEvents: { has: event },
      },
      select: {
        id: true,
        ownerUserId: true,
        triggerFilters: true,
        updatedAt: true,
      },
    });

    return routines.flatMap((routine) => {
      const triggerFilters = storedRoutineFilters(routine.triggerFilters);
      if (!routine.ownerUserId || !triggerFilters) return [];

      return [
        {
          ...routine,
          ownerUserId: routine.ownerUserId,
          triggerFilters,
        },
      ];
    });
  }

  @BypassTenantGuard
  async admitEventRoutineRunsUnscoped(args: {
    companyId: string;
    event: string;
    entityId: string | null;
    triggerPayload: unknown;
    untrustedOrigin: boolean;
    routines: { id: string; ownerUserId: string; updatedAt: Date }[];
    now: Date;
  }): Promise<AdmittedRoutineRun[]> {
    return this.withCompanyTransaction(args.companyId, async () => {
      const expectedRoutines = new Map(args.routines.map((routine) => [routine.id, routine]));
      const routines = await this.prisma.routine.findMany({
        where: {
          id: { in: args.routines.map((routine) => routine.id) },
          companyId: args.companyId,
          enabled: true,
          deletedAt: null,
          ownerUserId: { not: null },
          owner: { status: Status.active },
          triggerKind: RoutineTriggerKind.event,
          triggerEvents: { has: args.event },
        },
        select: {
          id: true,
          ownerUserId: true,
          owner: { select: ROUTINE_OWNER_SELECT },
          triggerFilters: true,
          debounceSeconds: true,
          updatedAt: true,
        },
      });

      const admitted: AdmittedRoutineRun[] = [];
      for (const routine of routines) {
        if (!routine.ownerUserId || !routine.owner) continue;
        const expected = expectedRoutines.get(routine.id);
        if (
          !expected ||
          expected.ownerUserId !== routine.ownerUserId ||
          expected.updatedAt.getTime() !== routine.updatedAt.getTime()
        )
          continue;
        const triggerFilters = storedRoutineFilters(routine.triggerFilters);
        if (!triggerFilters) continue;
        if (
          !(await this.routineEventAccess.matchesUserUnscoped({
            companyId: args.companyId,
            userId: routine.ownerUserId,
            event: args.event,
            entityId: args.entityId,
            triggerPayload: args.triggerPayload,
            filters: triggerFilters,
          }))
        )
          continue;

        const inFlight = await this.prisma.routineRun.count({
          where: {
            routineId: routine.id,
            status: { in: [RoutineRunStatus.queued, RoutineRunStatus.running] },
          },
        });
        if (inFlight > 0) continue;

        const debounceSince = new Date(args.now.getTime() - routine.debounceSeconds * 1000);
        const recentlyTriggered = await this.prisma.routineRun.count({
          where: { routineId: routine.id, createdAt: { gt: debounceSince } },
        });
        if (recentlyTriggered > 0) continue;

        const hourlyCount = await this.prisma.routineRun.count({
          where: {
            routineId: routine.id,
            createdAt: { gt: new Date(args.now.getTime() - HOUR_MS) },
            status: { not: RoutineRunStatus.skipped },
          },
        });
        if (hourlyCount >= DEFAULT_ROUTINE_MAX_RUNS_PER_HOUR) continue;

        const run = await this.prisma.routineRun.create({
          data: {
            companyId: args.companyId,
            routineId: routine.id,
            executedByUserId: routine.ownerUserId,
            executedByName: ownerName(routine.owner),
            status: RoutineRunStatus.queued,
            triggerKind: RoutineTriggerKind.event,
            triggerEvent: args.event,
            triggerEntityId: args.entityId,
            triggerPayload: (args.triggerPayload ?? Prisma.DbNull) as Prisma.InputJsonValue,
            untrustedOrigin: args.untrustedOrigin,
            scheduledFor: args.now,
          },
          select: { id: true, executedByUserId: true },
        });

        admitted.push({
          id: run.id,
          routineId: routine.id,
          executedByUserId: run.executedByUserId,
        });
      }

      return admitted;
    });
  }

  @BypassTenantGuard
  async findOwnersWithRunningRunsUnscoped(limit: number) {
    const runs = await this.prisma.routineRun.findMany({
      where: { status: RoutineRunStatus.running },
      select: { executedByUserId: true },
      orderBy: { startedAt: "asc" },
      take: limit,
    });

    return [...new Set(runs.map((run) => run.executedByUserId))];
  }

  @BypassTenantGuard
  async findRunningRoutineRunsUnscoped(limit: number, ownerUserId?: string) {
    return this.prisma.routineRun.findMany({
      where: {
        status: RoutineRunStatus.running,
        turnRequestId: { not: null },
        ...(ownerUserId ? { executedByUserId: ownerUserId } : {}),
      },
      select: {
        id: true,
        routineId: true,
        executedByUserId: true,
        turnRequestId: true,
        conversationId: true,
      },
      orderBy: { startedAt: "asc" },
      take: limit,
    });
  }

  @BypassTenantGuard
  async readRecentRoutineRunOutcomesUnscoped(routineId: string, executedByUserId: string, limit: number) {
    const runs = await this.prisma.routineRun.findMany({
      where: {
        routineId,
        executedByUserId,
        status: {
          in: [RoutineRunStatus.succeeded, RoutineRunStatus.partial, RoutineRunStatus.failed],
        },
      },
      select: { status: true },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return runs.map((run) => run.status);
  }

  @BypassTenantGuard
  async findExpiredRoutineRunsUnscoped(before: Date, limit: number) {
    return this.prisma.routineRun.findMany({
      where: {
        createdAt: { lt: before },
        status: {
          in: [
            RoutineRunStatus.succeeded,
            RoutineRunStatus.partial,
            RoutineRunStatus.failed,
            RoutineRunStatus.skipped,
            RoutineRunStatus.blocked,
          ],
        },
      },
      select: { id: true, conversationId: true },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
  }

  @BypassTenantGuard
  async deleteRoutineRunsUnscoped(runIds: string[]): Promise<number> {
    const companyIds = await this.prisma.routineRun.findMany({
      where: { id: { in: runIds } },
      select: { companyId: true },
      distinct: ["companyId"],
    });
    let deleted = 0;

    for (const { companyId } of companyIds) {
      deleted += await this.withCompanyTransaction(companyId, async () => {
        const runs = await this.prisma.routineRun.findMany({
          where: {
            id: { in: runIds },
            companyId,
            status: {
              in: [
                RoutineRunStatus.succeeded,
                RoutineRunStatus.partial,
                RoutineRunStatus.failed,
                RoutineRunStatus.skipped,
                RoutineRunStatus.blocked,
              ],
            },
          },
          select: { id: true, conversationId: true },
        });
        const conversationsByRun = await this.routineConversationIdsByRun(runs, companyId);
        const conversationIds = [...new Set([...conversationsByRun.values()].flatMap((ids) => [...ids]))];
        const activeConversationIds = await this.activeRoutineConversationIds(companyId, conversationIds);
        const safeRuns = runs.filter((run) =>
          [...(conversationsByRun.get(run.id) ?? [])].every((id) => !activeConversationIds.has(id)),
        );
        if (safeRuns.length === 0) return 0;

        const safeRunIds = safeRuns.map((run) => run.id);
        const safeConversationIds = [
          ...new Set(safeRunIds.flatMap((runId) => [...(conversationsByRun.get(runId) ?? [])])),
        ];
        const removed = await this.prisma.routineRun.deleteMany({
          where: {
            id: { in: safeRunIds },
            companyId,
            status: {
              in: [
                RoutineRunStatus.succeeded,
                RoutineRunStatus.partial,
                RoutineRunStatus.failed,
                RoutineRunStatus.skipped,
                RoutineRunStatus.blocked,
              ],
            },
          },
        });

        if (safeConversationIds.length > 0)
          await this.conversations().deleteUnlinkedRoutineConversationsCompanyWide(companyId, safeConversationIds);

        return removed.count;
      });
    }

    return deleted;
  }

  @BypassTenantGuard
  async findOrphanedRunningRoutineRunsUnscoped(before: Date, limit: number) {
    const candidates = await this.prisma.routineRun.findMany({
      where: {
        status: RoutineRunStatus.running,
        turnRequestId: null,
        startedAt: { lte: before },
      },
      select: {
        id: true,
        companyId: true,
        routineId: true,
        executedByUserId: true,
      },
      orderBy: { startedAt: "asc" },
      take: limit,
    });

    const orphaned: typeof candidates = [];
    for (const run of candidates) {
      const turn = await this.prisma.agentTurnRequest.findFirst({
        where: {
          companyId: run.companyId,
          userId: run.executedByUserId,
          clientRequestId: run.id,
          conversation: { origin: AgentConversationOrigin.routine },
        },
        select: { id: true, conversationId: true },
        orderBy: { createdAt: "desc" },
      });
      if (!turn) {
        orphaned.push(run);
        continue;
      }

      await this.prisma.routineRun.updateMany({
        where: {
          id: run.id,
          companyId: run.companyId,
          status: RoutineRunStatus.running,
          turnRequestId: null,
        },
        data: { turnRequestId: turn.id, conversationId: turn.conversationId },
      });
    }

    return orphaned;
  }

  private async routineConversationIdsByRun(
    runs: { id: string; conversationId: string | null }[],
    companyId: string,
  ): Promise<Map<string, Set<string>>> {
    const byRun = new Map(runs.map((run) => [run.id, new Set(run.conversationId ? [run.conversationId] : [])]));
    if (runs.length === 0) return byRun;

    const inferred = await this.prisma.agentTurnRequest.findMany({
      where: {
        companyId,
        clientRequestId: { in: runs.map((run) => run.id) },
        conversation: { origin: AgentConversationOrigin.routine },
      },
      select: { clientRequestId: true, conversationId: true },
    });
    for (const turn of inferred) byRun.get(turn.clientRequestId)?.add(turn.conversationId);

    return byRun;
  }

  private async activeRoutineConversationIds(companyId: string, conversationIds: string[]): Promise<Set<string>> {
    if (conversationIds.length === 0) return new Set();

    const active = await this.prisma.agentConversation.findMany({
      where: {
        id: { in: conversationIds },
        companyId,
        origin: AgentConversationOrigin.routine,
        OR: [
          { runLease: { isNot: null } },
          {
            turnRequests: {
              some: {
                status: { in: ["running", "waitingBudget", "needsAttention"] },
              },
            },
          },
          {
            turnRequests: {
              some: { usageEvents: { some: { state: "reserved" } } },
            },
          },
        ],
      },
      select: { id: true },
    });

    return new Set(active.map((conversation) => conversation.id));
  }

  @BypassTenantGuard
  async findStaleQueuedRoutineRunsUnscoped(before: Date, limit: number) {
    return this.prisma.routineRun.findMany({
      where: { status: RoutineRunStatus.queued, createdAt: { lte: before } },
      select: { id: true, companyId: true, executedByUserId: true },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
  }

  @BypassTenantGuard
  async readTurnOutcomeUnscoped(turnRequestId: string) {
    const turn = await this.prisma.agentTurnRequest.findUnique({
      where: { id: turnRequestId },
      select: {
        id: true,
        status: true,
        terminalCode: true,
        stopReason: true,
        conversationId: true,
      },
    });
    if (!turn) return null;

    const usage = await this.prisma.agentUsageEvent.findFirst({
      where: { turnRequestId },
      select: { chargedMicrocents: true },
    });

    const assistantMessage = await this.prisma.agentMessage.findFirst({
      where: { turnRequestId, role: "assistant" },
      select: { parts: true },
      orderBy: { sequence: "desc" },
    });

    if (turn.stopReason !== null && !isAgentTurnStopReason(turn.stopReason))
      throw new Error("Stored agent turn stop reason is invalid.");

    return {
      status: routineRunStatusFor(turn.status, turn.terminalCode),
      terminalCode: turn.terminalCode,
      stopReason: turn.stopReason,
      settled: turn.status !== "running" && turn.status !== "waitingBudget",
      chargedMicrocents: agentMicrocentsFromStorage(usage?.chargedMicrocents, "Routine run usage"),
      summary: summarizeAssistantParts(assistantMessage?.parts),
    };
  }

  async getLabelsCompanyWide(companyId: string, ids: string[]) {
    return this.prisma.routine.findMany({
      where: { companyId, id: { in: ids } },
      select: { id: true, name: true },
    });
  }

  @BypassTenantGuard
  async pauseRoutinesForPlanCompanyWide(now: Date): Promise<number> {
    const companyId = this.companyId;
    return this.withCompanyTransaction(companyId, async () => {
      const routines = await this.prisma.routine.findMany({
        where: { companyId, enabled: true, deletedAt: null },
        select: { id: true },
      });
      if (routines.length === 0) return 0;
      const ids = routines.map((routine) => routine.id);
      await this.prisma.routine.updateMany({
        where: { companyId, id: { in: ids } },
        data: {
          enabled: false,
          nextRunAt: null,
          disabledReason: ROUTINE_DISABLED_REASON_PLAN_PAUSED,
          pausedByPlanAt: now,
        },
      });
      for (const id of ids) {
        await this.settleQueuedRunsForRoutine(id, ROUTINE_DISABLED_REASON_PLAN_PAUSED, now);
        await this.subscriptions.pause(id);
      }
      return ids.length;
    });
  }

  @BypassTenantGuard
  async resumeRoutinesForPlanCompanyWide(now: Date): Promise<number> {
    const companyId = this.companyId;
    return this.withCompanyTransaction(companyId, async () => {
      const routines = await this.prisma.routine.findMany({
        where: { companyId, pausedByPlanAt: { not: null }, owner: { status: Status.active } },
        select: { id: true, cronExpression: true, timezone: true, triggerKind: true, deletedAt: true },
      });
      for (const routine of routines) {
        const live = routine.deletedAt === null;
        await this.prisma.routine.update({
          where: { id: routine.id, companyId },
          data: {
            pausedByPlanAt: null,
            ...(live
              ? {
                  enabled: true,
                  disabledReason: null,
                  nextRunAt:
                    routine.triggerKind === RoutineTriggerKind.schedule ? resolveNextRunAt(routine, now) : null,
                }
              : {}),
          },
        });
        if (live) await this.subscriptions.resume(routine.id);
      }
      return routines.length;
    });
  }
}
