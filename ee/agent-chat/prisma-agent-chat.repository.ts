import type { PermissionService } from "@/core/base/permission.service";
import { routineAccessWhere } from "@/ee/routines/routine-access";
import { randomUUID } from "node:crypto";

import {
  AgentApprovalDecision,
  AgentConversationOrigin,
  AgentMessageRole,
  Prisma,
  Resource,
  RoutineRunStatus,
  Status,
  type SubscriptionPlan,
  type SubscriptionStatus,
} from "@/generated/prisma";

import { TenantRepository } from "@/core/base/tenant-repository";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { Transaction } from "@/core/decorators/transaction.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { getTransactionClient } from "@/core/decorators/transaction-context";
import { env } from "@/env";

import type {
  AgentRetrievalCharge,
  AgentRetrievalGrant,
  AgentRetrievalPayer,
  AgentTurnCreditState,
  AgentWorkspaceCreditPool,
  WorkspacePlatformReservation,
} from "./agent-usage.service";
import type {
  AgentUsageRepo,
  AgentUsageReservationEvent,
  AgentUsageReservationExtension,
  AgentUsageReservationOutcome,
} from "@/ee/agent-chat/agent-usage.repo";
import type { GetWikiSuggestionSignalRepo } from "@/features/wiki/get-wiki-suggestion-signal.repo";
import type { RoutineConversationPurgeRepo } from "@/ee/routines/routine-conversation-purge.repo";
import type { RoutineRunLinkRepo } from "./routine-run-link.repo";
import { AGENT_CONVERSATION_PAGE_SIZE, AGENT_MESSAGE_PAGE_SIZE, type AgentConversationPage } from "./agent-history";
import { AGENT_JOB_USAGE_SESSION_PREFIX, agentJobUsageSessionId } from "./agent-job-usage-session";
import { AGENT_MAX_CONCURRENT_RUNS_PER_USER } from "./agent-run-limits";
import { clientSafeAgentMessageParts, hasRenderableAgentMessageParts, partsToText } from "./agent-chat.schema";
import type { AgentContextAttachment } from "./agent-context";
import type { AgentSurface } from "./agent-surface-policy";
import {
  isPendingAgentApprovalToolName,
  parsePendingAgentApprovalToolName,
  pendingAgentApprovalToolName,
} from "./agent-approval";
import { agentPlainTextPreview, sanitizeAgentConversationTitle, sanitizeAgentVisibleText } from "./agent-output-safety";
import {
  areAgentTurnAffectedResources,
  AGENT_RUN_LEASE_MS,
  isAgentTurnStopReason,
  isAgentTurnTerminalCode,
  type AgentTurnRequestSnapshot,
  type AgentTurnRequestStatus,
  type AgentTurnStopReason,
  type AgentTurnTerminalCode,
} from "./agent-turn-request";
import type { AgentUsageSettlement } from "./agent-usage-settlement";
import {
  AGENT_RETRIEVAL_PLATFORM_PURPOSE,
  AGENT_RETRIEVAL_RESERVATION_TTL_MS,
  agentCreditPeriodForAnchor,
  agentMicrocentsFromStorage,
  resolveAgentCreditEntitlement,
  workspaceIndexingShareMicrocents,
} from "./agent-credit-policy";
import { isAgentTurnClassifierTrace, type AgentTurnClassifierTrace } from "./agent-classifier-trace";
import { LIVE_WIDGET } from "@/features/widget/live-widget";

type StoredAgentTurnRow = {
  id: string;
  conversationId: string;
  clientRequestId: string;
  text: string;
  pageRoute: string | null;
  status: string;
  runId: string;
  attemptCount: number;
  providerStartedAt: Date | null;
  userMessageId: string;
  assistantMessageId: string | null;
  terminalCode: string | null;
  stopReason: string | null;
  modelSpec: string | null;
  affectedResources: unknown;
};

type AgentUsageUser = {
  id: string;
  companyId: string;
  status: Status;
  createdAt: Date;
  agentCreditActivatedAt: Date | null;
  subscription: {
    status: SubscriptionStatus;
    plan: SubscriptionPlan;
    trialEndDate: Date | null;
    agentCreditAnchorAt: Date | null;
    enterpriseAgentCreditsPerUser: number | null;
    createdAt: Date;
  } | null;
};

type HostedAiGlobalCommitment = {
  settledCostMicrocents: bigint;
  activeReservedMicrocents: bigint;
  platformCostMicrocents: bigint;
  platformReservedMicrocents: bigint;
};

type AgentTurnReplay = {
  snapshot: AgentTurnRequestSnapshot;
  userMessageParts: unknown;
  assistantMessage: { id: string; parts: unknown; createdAt: Date } | null;
};

type FinalizedAgentTurn = {
  assistantMessage: { id: string; parts: unknown; createdAt: Date };
  terminalCode: AgentTurnTerminalCode;
  stopReason: AgentTurnStopReason | null;
  affectedResources: AgentTurnRequestSnapshot["affectedResources"];
  costMicrocents: number;
  chargedMicrocents: number;
};

type AgentTurnAdmissionArgs = {
  conversationId: string;
  title: string | null;
  runId: string;
  reservationId: string;
  modelSpec: string;
  servingProvider: string;
  recentMessageLimit: number;
  routineRunId?: string;
  wikiCatalogSnapshot?: string;
  claimedInTransaction?: true;
  turn:
    | {
        kind: "create";
        turnRequestId: string;
        clientRequestId: string;
        text: string;
        contexts?: AgentContextAttachment[];
        pageRoute: string | null;
        userMessageId: string;
      }
    | {
        kind: "retry";
        turnRequestId: string;
        priorRunId: string;
        priorAttemptCount: number;
        userMessageId: string;
      };
};

const TURN_STATUSES = new Set<AgentTurnRequestStatus>(["running", "completed", "failed", "uncertain"]);
const TERMINAL_ROUTINE_RUN_STATUSES = [
  RoutineRunStatus.succeeded,
  RoutineRunStatus.partial,
  RoutineRunStatus.failed,
  RoutineRunStatus.skipped,
  RoutineRunStatus.blocked,
] as const;

function encodeConversationCursor(updatedAt: Date, id: string) {
  return Buffer.from(JSON.stringify({ updatedAt: updatedAt.toISOString(), id }), "utf8").toString("base64url");
}

function decodeConversationCursor(cursor: string) {
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      updatedAt?: unknown;
      id?: unknown;
    };
    const updatedAt = typeof value.updatedAt === "string" ? new Date(value.updatedAt) : null;
    if (!updatedAt || !Number.isFinite(updatedAt.getTime()) || typeof value.id !== "string" || !value.id)
      throw new Error();
    return { updatedAt, id: value.id };
  } catch {
    throw new Error("Agent conversation cursor is invalid.");
  }
}

function turnStatus(value: string): AgentTurnRequestStatus {
  if (!TURN_STATUSES.has(value as AgentTurnRequestStatus)) throw new Error("Stored agent turn status is invalid.");
  return value as AgentTurnRequestStatus;
}

function assertTurnDate(value: Date | null, description: string) {
  if (value !== null && (!(value instanceof Date) || !Number.isFinite(value.getTime())))
    throw new Error(`${description} is invalid.`);
}

const committedUsageSelect = {
  state: true,
  reservedMicrocents: true,
  chargedMicrocents: true,
} as const;

function sumCommittedAgentMicrocents(
  events: Array<{
    state: string;
    reservedMicrocents: bigint;
    chargedMicrocents: bigint;
  }>,
): number {
  let total = 0;
  for (const event of events) {
    const microcents =
      event.state === "reserved" || event.state === "retained"
        ? agentMicrocentsFromStorage(event.reservedMicrocents, "Stored AI credit usage")
        : agentMicrocentsFromStorage(event.chargedMicrocents, "Stored AI credit usage");
    if (microcents < 0) throw new Error("Stored AI credit usage is invalid.");
    total += microcents;
    if (!Number.isSafeInteger(total)) throw new Error("Stored AI credit usage total is invalid.");
  }
  return total;
}

function sumAdjustmentMicrocents(rows: Array<{ deltaMicrocents: bigint }>): number {
  let total = 0;
  for (const row of rows) {
    total += agentMicrocentsFromStorage(row.deltaMicrocents, "Stored AI credit adjustment");
    if (!Number.isSafeInteger(total)) throw new Error("Stored AI credit adjustment total is invalid.");
  }
  return total;
}

export class PrismaAgentChatRepo extends TenantRepository implements AgentUsageRepo, RoutineConversationPurgeRepo {
  constructor(
    private readonly wikiSuggestions: GetWikiSuggestionSignalRepo,
    private readonly permissions: PermissionService,
    private readonly routineRuns: RoutineRunLinkRepo,
  ) {
    super();
  }

  private async resolveCurrentAgentCreditEntitlement(user: AgentUsageUser, now: Date) {
    if (!user.subscription) return null;

    const input = {
      appMode: env.APP_MODE,
      plan: user.subscription.plan,
      status: user.subscription.status,
      trialEndDate: user.subscription.trialEndDate,
      creditAnchorAt: user.subscription.agentCreditAnchorAt ?? user.subscription.createdAt,
      enterpriseCreditsPerUser: user.subscription.enterpriseAgentCreditsPerUser,
      activeSeatAt: user.agentCreditActivatedAt,
      now,
    } as const;
    const base = resolveAgentCreditEntitlement(input);
    const adjustmentMicrocents = await this.getUserCreditAdjustmentUnscoped(
      user.companyId,
      user.id,
      base.start,
      base.resetAt,
    );

    return resolveAgentCreditEntitlement({ ...input, adjustmentMicrocents });
  }

  private async admitsHostedAiGlobalSpend(args: {
    now: Date;
    excludeReservationId?: string;
    additionalReservedMicrocents?: number;
  }): Promise<boolean> {
    if (!env.HOSTED_AI_OPERATOR_CONTROLS_ENABLED) return true;

    const additionalReservedMicrocents = args.additionalReservedMicrocents ?? 0;
    if (!Number.isSafeInteger(additionalReservedMicrocents) || additionalReservedMicrocents < 0)
      throw new Error("Hosted AI global reservation amount is invalid.");

    const monthlySpendCapMicrocents = env.HOSTED_AI_MONTHLY_SPEND_CAP_MICROCENTS;
    if (monthlySpendCapMicrocents === null) return false;
    if (env.HOSTED_AI_PROVIDER_WORK_PAUSED) return false;

    await this.prisma
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('customermates:hosted-ai-global-admission', 0))`;

    await this.settleStalePlatformReservations({
      reservedBefore: new Date(args.now.getTime() - AGENT_RETRIEVAL_RESERVATION_TTL_MS),
      now: args.now,
    });

    const monthStart = new Date(Date.UTC(args.now.getUTCFullYear(), args.now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(args.now.getUTCFullYear(), args.now.getUTCMonth() + 1, 1));
    const excludeReservationId = args.excludeReservationId ?? null;
    const commitments = await this.prisma.$queryRaw<HostedAiGlobalCommitment[]>`
      SELECT
        COALESCE(
          SUM("costMicrocents") FILTER (
            WHERE "state" = 'settled'
              AND "settledAt" >= ${monthStart}
              AND "settledAt" < ${monthEnd}
          ),
          0
        )::bigint AS "settledCostMicrocents",
        COALESCE(
          SUM("reservedMicrocents") FILTER (
            WHERE "state" IN ('reserved', 'retained')
              AND (${excludeReservationId}::text IS NULL OR "id" <> ${excludeReservationId}::text)
          ),
          0
        )::bigint AS "activeReservedMicrocents",
        (
          SELECT COALESCE(SUM(p."costMicrocents"), 0) FROM "HostedAiPlatformUsage" p
          WHERE p."accrualMonth" = ${monthStart}
        )::bigint AS "platformCostMicrocents",
        (SELECT COALESCE(SUM(p."reservedMicrocents"), 0) FROM "HostedAiPlatformReservation" p
        )::bigint AS "platformReservedMicrocents"
      FROM "AgentUsageEvent"
      WHERE
        (
          "state" = 'settled'
          AND "settledAt" >= ${monthStart}
          AND "settledAt" < ${monthEnd}
        )
        OR "state" IN ('reserved', 'retained')
    `;
    const commitment = commitments[0];
    if (!commitment) throw new Error("Hosted AI global commitment could not be read.");
    if (commitment.settledCostMicrocents < 0n) throw new Error("Hosted AI global settled-cost total is invalid.");
    if (commitment.activeReservedMicrocents < 0n) throw new Error("Hosted AI global reserved-credit total is invalid.");
    const platformCostMicrocents = commitment.platformCostMicrocents ?? 0n;
    if (platformCostMicrocents < 0n) throw new Error("Hosted AI platform cost total is invalid.");

    const committedMicrocents =
      commitment.settledCostMicrocents +
      commitment.activeReservedMicrocents +
      platformCostMicrocents +
      (commitment.platformReservedMicrocents ?? 0n) +
      BigInt(additionalReservedMicrocents);
    return committedMicrocents <= monthlySpendCapMicrocents;
  }

  private turnSnapshot(row: StoredAgentTurnRow, hasLaterMessages: boolean): AgentTurnRequestSnapshot {
    const status = turnStatus(row.status);
    assertTurnDate(row.providerStartedAt, "Agent provider-start timestamp");
    if (!Number.isSafeInteger(row.attemptCount) || row.attemptCount < 1)
      throw new Error("Stored agent turn attempt count is invalid.");
    if (row.terminalCode !== null && !isAgentTurnTerminalCode(row.terminalCode))
      throw new Error("Stored agent turn terminal code is invalid.");
    if (row.stopReason !== null && !isAgentTurnStopReason(row.stopReason))
      throw new Error("Stored agent turn stop reason is invalid.");
    if (!areAgentTurnAffectedResources(row.affectedResources))
      throw new Error("Stored agent turn resources are invalid.");

    return {
      id: row.id,
      conversationId: row.conversationId,
      clientRequestId: row.clientRequestId,
      text: row.text,
      pageRoute: row.pageRoute,
      status,
      runId: row.runId,
      attemptCount: row.attemptCount,
      providerStartedAt: row.providerStartedAt,
      userMessageId: row.userMessageId,
      assistantMessageId: row.assistantMessageId,
      terminalCode: row.terminalCode,
      stopReason: row.stopReason,
      affectedResources: row.affectedResources,
      hasLaterMessages,
    };
  }
  async findMyConversation() {
    return this.prisma.agentConversation.findFirst({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        archivedAt: null,
        origin: AgentConversationOrigin.user,
      },
      orderBy: [{ selectedAt: "desc" }, { updatedAt: "desc" }, { id: "desc" }],
      select: { id: true },
    });
  }

  async findConversation(id: string) {
    return this.prisma.agentConversation.findFirst({
      where: {
        id,
        companyId: this.companyId,
        userId: this.userId,
        archivedAt: null,
      },
    });
  }

  async findUserConversation(id: string) {
    return this.prisma.agentConversation.findFirst({
      where: {
        id,
        companyId: this.companyId,
        userId: this.userId,
        archivedAt: null,
        origin: AgentConversationOrigin.user,
      },
    });
  }

  async findInteractiveConversation(id: string, retryTurnRequestId?: string) {
    return this.prisma.agentConversation.findFirst({
      where: {
        id,
        companyId: this.companyId,
        userId: this.userId,
        archivedAt: null,
        OR: [
          { origin: AgentConversationOrigin.user },
          {
            origin: AgentConversationOrigin.routine,
            routineRuns: {
              some: {
                executedByUserId: this.userId,
                status: { in: [...TERMINAL_ROUTINE_RUN_STATUSES] },
              },
            },
          },
        ],
        ...(retryTurnRequestId ? { routineRuns: { none: { turnRequestId: retryTurnRequestId } } } : {}),
      },
    });
  }

  async hasRunningTurn(conversationId: string): Promise<boolean> {
    const turn = await this.prisma.agentTurnRequest.findFirst({
      where: {
        conversationId,
        companyId: this.companyId,
        userId: this.userId,
        status: "running",
      },
      select: { id: true },
    });

    return turn !== null;
  }

  async listConversationPage(args: {
    archived: boolean;
    cursor?: string | null;
    limit?: number;
  }): Promise<AgentConversationPage> {
    const limit = Math.min(AGENT_CONVERSATION_PAGE_SIZE, Math.max(1, args.limit ?? AGENT_CONVERSATION_PAGE_SIZE));
    const cursor = args.cursor ? decodeConversationCursor(args.cursor) : null;
    const filters: Prisma.AgentConversationWhereInput[] = [];
    if (cursor) {
      filters.push({
        OR: [{ updatedAt: { lt: cursor.updatedAt } }, { updatedAt: cursor.updatedAt, id: { lt: cursor.id } }],
      });
    }
    const rows = await this.prisma.agentConversation.findMany({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        archivedAt: args.archived ? { not: null } : null,
        origin: AgentConversationOrigin.user,
        ...(filters.length ? { AND: filters } : {}),
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: {
        id: true,
        title: true,
        updatedAt: true,
        messages: {
          orderBy: { sequence: "desc" },
          take: 1,
          select: { role: true, parts: true, createdAt: true },
        },
      },
    });

    const pageRows = rows.slice(0, limit);

    const conversations = pageRows.map((row) => {
      const latest = row.messages[0];
      const latestText = latest ? partsToText(latest.parts) : "";
      return {
        id: row.id,
        title: sanitizeAgentConversationTitle(row.title),
        preview: agentPlainTextPreview(
          latest?.role === AgentMessageRole.user ? latestText : sanitizeAgentVisibleText(latestText, env.BASE_URL),
          140,
        ),
        updatedAt: row.updatedAt,
      };
    });

    const last = pageRows.at(-1);
    return {
      conversations,
      nextCursor: rows.length > limit && last ? encodeConversationCursor(last.updatedAt, last.id) : null,
    };
  }

  private async verifyAgentTurnClaimBeforeAdmission(args: AgentTurnAdmissionArgs, admittedAt: Date) {
    const companyId = this.companyId;
    const userId = this.userId;
    const activeUser = await this.prisma.user.count({
      where: { id: userId, companyId, status: Status.active },
    });
    if (activeUser !== 1) throw new Error("Agent user is inactive before admission.");

    const renewedLease = await this.prisma.agentRunLease.updateMany({
      where: {
        companyId,
        userId,
        runId: args.runId,
        expiresAt: { gt: admittedAt },
      },
      data: {
        expiresAt: new Date(admittedAt.getTime() + AGENT_RUN_LEASE_MS),
      },
    });
    if (renewedLease.count !== 1) throw new Error("Agent run lease expired before admission.");

    const reservation = await this.prisma.agentUsageEvent.findFirst({
      where: {
        id: args.reservationId,
        companyId,
        userId,
        state: "reserved",
        providerStartedAt: null,
      },
      select: { id: true },
    });
    if (!reservation) throw new Error("Agent usage reservation is missing before admission.");
  }

  async admitAgentTurnOrThrow(args: AgentTurnAdmissionArgs) {
    const companyId = this.companyId;
    const userId = this.userId;
    if (args.claimedInTransaction && !getTransactionClient())
      throw new Error("A claimed agent turn must be admitted inside the transaction that claimed it.");
    return this.withCompanyTransaction(companyId, async () => {
      const admittedAt = new Date();
      if (!args.claimedInTransaction) await this.verifyAgentTurnClaimBeforeAdmission(args, admittedAt);

      const conversationId = args.conversationId;
      const conversation = await this.prisma.agentConversation.findFirst({
        where: { id: conversationId, companyId, userId, archivedAt: null },
        select: { id: true, origin: true },
      });
      if (!conversation) throw new Error("Conversation not found.");

      if (args.wikiCatalogSnapshot !== undefined) {
        await this.prisma.agentConversation.updateMany({
          where: {
            id: conversationId,
            companyId,
            userId,
            OR: [{ wikiCatalogSnapshot: null }, { wikiCatalogSnapshot: "" }],
          },
          data: { wikiCatalogSnapshot: args.wikiCatalogSnapshot },
        });
      }

      if (args.routineRunId) {
        if (conversation.origin !== AgentConversationOrigin.routine || args.turn.kind !== "create")
          throw new Error("Routine run admission requires a new turn in a routine conversation.");

        if (args.turn.clientRequestId !== args.routineRunId)
          throw new Error("Routine run admission does not match its client request.");

        const linkedRun = await this.routineRuns.linkAdmittedTurnCompanyWide({
          companyId,
          routineRunId: args.routineRunId,
          executedByUserId: userId,
          conversationId,
          turnRequestId: args.turn.turnRequestId,
          startedAt: admittedAt,
        });
        if (!linkedRun) throw new Error("Routine run changed before agent admission.");
      }

      if (args.turn.kind === "retry") {
        const retried = await this.prisma.agentTurnRequest.updateMany({
          where: {
            id: args.turn.turnRequestId,
            companyId,
            userId,
            conversationId,
            runId: args.turn.priorRunId,
            attemptCount: args.turn.priorAttemptCount,
            status: "failed",
            providerStartedAt: null,
            assistantMessageId: null,
          },
          data: {
            status: "running",
            runId: args.runId,
            attemptCount: { increment: 1 },
            externalRunId: null,
            cancellationRequestedAt: null,
            heartbeatAt: null,
            terminalAt: null,
            terminalCode: null,
            stopReason: null,
            modelSpec: args.modelSpec,
            servingProvider: args.servingProvider,
            affectedResources: [],
          },
        });
        if (retried.count !== 1) throw new Error("The assistant retry could not be started.");
      } else {
        await this.prisma.agentTurnRequest.create({
          data: {
            id: args.turn.turnRequestId,
            companyId,
            userId,
            conversationId,
            clientRequestId: args.turn.clientRequestId,
            text: args.turn.text,
            pageRoute: args.turn.pageRoute,
            status: "running",
            runId: args.runId,
            attemptCount: 1,
            userMessageId: args.turn.userMessageId,
            modelSpec: args.modelSpec,
            servingProvider: args.servingProvider,
            affectedResources: [],
          },
        });
        await this.prisma.agentMessage.create({
          data: {
            id: args.turn.userMessageId,
            conversationId,
            companyId,
            turnRequestId: args.turn.turnRequestId,
            role: AgentMessageRole.user,
            parts: [
              ...(args.turn.contexts ?? []).map((context) => ({
                type: "context" as const,
                context,
              })),
              { type: "text" as const, text: args.turn.text },
            ],
          },
        });
      }

      const boundReservation = await this.prisma.agentUsageEvent.updateMany({
        where: { id: args.reservationId, companyId, userId, state: "reserved" },
        data: { turnRequestId: args.turn.turnRequestId },
      });
      if (boundReservation.count !== 1) throw new Error("Agent usage reservation could not be bound to the turn.");

      const touched = await this.prisma.agentConversation.updateMany({
        where: { id: conversationId, companyId, userId, archivedAt: null },
        data: { updatedAt: admittedAt, selectedAt: admittedAt },
      });
      if (touched.count !== 1) throw new Error("Conversation not found.");

      const recentMessages = await this.prisma.agentMessage.findMany({
        where: {
          conversationId,
          companyId,
          conversation: { userId, companyId, archivedAt: null },
        },
        orderBy: { sequence: "desc" },
        take: args.recentMessageLimit,
      });

      return {
        conversationId,
        userMessageId: args.turn.userMessageId,
        recentMessages: recentMessages.reverse(),
      };
    });
  }

  async archiveConversation(id: string) {
    const companyId = this.companyId;
    return this.withCompanyTransaction(companyId, async () => {
      const runningTurn = await this.prisma.agentTurnRequest.findFirst({
        where: {
          conversationId: id,
          companyId,
          userId: this.userId,
          status: "running",
        },
        select: { id: true },
      });
      if (runningTurn) return false;

      const archived = await this.prisma.agentConversation.updateMany({
        where: {
          id,
          companyId,
          userId: this.userId,
          archivedAt: null,
          origin: AgentConversationOrigin.user,
        },
        data: { archivedAt: new Date() },
      });
      return archived.count === 1;
    });
  }

  async restoreConversation(id: string) {
    const now = new Date();
    const restored = await this.prisma.agentConversation.updateMany({
      where: {
        id,
        companyId: this.companyId,
        userId: this.userId,
        archivedAt: { not: null },
        origin: AgentConversationOrigin.user,
      },
      data: { archivedAt: null, selectedAt: now, updatedAt: now },
    });
    return restored.count === 1;
  }

  async deleteArchivedConversation(id: string) {
    const companyId = this.companyId;
    return this.withCompanyTransaction(companyId, async () => {
      const runningTurn = await this.prisma.agentTurnRequest.findFirst({
        where: {
          conversationId: id,
          companyId,
          userId: this.userId,
          status: "running",
        },
        select: { id: true },
      });
      if (runningTurn) return false;

      const deleted = await this.prisma.agentConversation.deleteMany({
        where: {
          id,
          companyId,
          userId: this.userId,
          archivedAt: { not: null },
          origin: AgentConversationOrigin.user,
        },
      });
      return deleted.count === 1;
    });
  }

  async getSuggestionSignals() {
    const select = { id: true };
    const [routine, wikiPage, widget, connectedAccount] = await Promise.all([
      this.prisma.routine.findFirst({
        where: routineAccessWhere(this.permissions),
        select,
      }),
      this.wikiSuggestions.findSuggestionWikiPage(),
      this.prisma.widget.findFirst({
        where: {
          companyId: this.companyId,
          userId: this.userId,
          ...LIVE_WIDGET,
        },
        select,
      }),
      this.prisma.connectedAccount.findFirst({
        where: this.permissions.canRead(Resource.inboxMessages)
          ? {
              companyId: this.companyId,
              OR: [{ userId: this.userId }, { shared: true }],
            }
          : { companyId: this.companyId, id: { in: [] } },
        select,
      }),
    ]);

    return {
      routines: Boolean(routine),
      wiki: Boolean(wikiPage),
      widgets: Boolean(widget),
      connectedAccounts: Boolean(connectedAccount),
    };
  }

  async findUserMessage(id: string) {
    return this.prisma.agentMessage.findFirst({
      where: {
        id,
        companyId: this.companyId,
        role: AgentMessageRole.user,
        conversation: {
          companyId: this.companyId,
          userId: this.userId,
          archivedAt: null,
        },
      },
      select: { id: true, conversationId: true, parts: true },
    });
  }

  async listRecentMessages(conversationId: string, limit: number) {
    const messages = await this.prisma.agentMessage.findMany({
      where: {
        conversationId,
        companyId: this.companyId,
        conversation: { userId: this.userId, companyId: this.companyId },
      },
      orderBy: { sequence: "desc" },
      take: limit,
    });

    return messages.reverse();
  }

  async listMessagePage(conversationId: string, before?: string | null) {
    const beforeSequence = before ? BigInt(before) : null;
    const rows = await this.prisma.agentMessage.findMany({
      where: {
        conversationId,
        companyId: this.companyId,
        conversation: {
          userId: this.userId,
          companyId: this.companyId,
          archivedAt: null,
        },
        ...(beforeSequence ? { sequence: { lt: beforeSequence } } : {}),
      },
      orderBy: { sequence: "desc" },
      take: AGENT_MESSAGE_PAGE_SIZE + 1,
      include: {
        turnRequest: {
          where: {
            companyId: this.companyId,
            userId: this.userId,
            conversationId,
          },
          select: {
            clientRequestId: true,
            status: true,
            assistantMessageId: true,
            terminalCode: true,
            stopReason: true,
          },
        },
      },
    });
    const pageRows = rows.slice(0, AGENT_MESSAGE_PAGE_SIZE);
    const oldest = pageRows.at(-1);

    return {
      messages: pageRows.reverse(),
      nextCursor: rows.length > AGENT_MESSAGE_PAGE_SIZE && oldest ? oldest.sequence.toString() : null,
    };
  }

  @BypassTenantGuard
  async createPendingApprovalRequestOrThrowUnscoped(args: {
    conversationId: string;
    requestId: string;
    toolName: string;
    companyId: string;
    userId: string;
    expiresAt: Date;
  }) {
    const conversation = await this.prisma.agentConversation.findFirst({
      where: {
        id: args.conversationId,
        companyId: args.companyId,
        userId: args.userId,
        archivedAt: null,
      },
      select: { id: true },
    });
    if (!conversation) throw new Error("Conversation not found for agent approval.");

    await this.prisma.agentApproval.createMany({
      data: [
        {
          conversationId: args.conversationId,
          companyId: args.companyId,
          requestId: args.requestId,
          toolName: pendingAgentApprovalToolName(args.toolName, args.expiresAt),
          decision: AgentApprovalDecision.reject,
        },
      ],
      skipDuplicates: true,
    });
  }

  async resolvePendingApprovalRequest(args: {
    conversationId: string;
    requestId: string;
    decision: AgentApprovalDecision;
  }) {
    const pending = await this.prisma.agentApproval.findFirst({
      where: {
        conversationId: args.conversationId,
        requestId: args.requestId,
        companyId: this.companyId,
        conversation: {
          companyId: this.companyId,
          userId: this.userId,
          archivedAt: null,
        },
      },
      select: { id: true, toolName: true, decision: true },
    });
    const parsed = pending ? parsePendingAgentApprovalToolName(pending.toolName) : null;
    if (!pending) return null;
    if (!parsed) {
      if (isPendingAgentApprovalToolName(pending.toolName) || pending.decision !== args.decision) return null;
      return { toolName: pending.toolName, resolved: true as const };
    }

    if (parsed.expiresAt.getTime() <= Date.now()) {
      await this.prisma.agentApproval.deleteMany({
        where: {
          id: pending.id,
          companyId: this.companyId,
          toolName: pending.toolName,
        },
      });
      return null;
    }

    const resolved = await this.prisma.agentApproval.updateMany({
      where: {
        id: pending.id,
        companyId: this.companyId,
        toolName: pending.toolName,
      },
      data: { decision: args.decision, toolName: parsed.toolName },
    });
    if (resolved.count === 1) return { toolName: parsed.toolName, resolved: true as const };

    const concurrentlyResolved = await this.prisma.agentApproval.findFirst({
      where: {
        id: pending.id,
        conversationId: args.conversationId,
        requestId: args.requestId,
        companyId: this.companyId,
        conversation: {
          companyId: this.companyId,
          userId: this.userId,
          archivedAt: null,
        },
      },
      select: { toolName: true, decision: true },
    });
    if (
      !concurrentlyResolved ||
      isPendingAgentApprovalToolName(concurrentlyResolved.toolName) ||
      concurrentlyResolved.decision !== args.decision
    )
      return null;

    return { toolName: concurrentlyResolved.toolName, resolved: true as const };
  }

  @BypassTenantGuard
  async discardPendingApprovalRequestUnscoped(args: {
    conversationId: string;
    requestId: string;
    companyId: string;
    userId: string;
  }) {
    const pending = await this.prisma.agentApproval.findFirst({
      where: {
        conversationId: args.conversationId,
        requestId: args.requestId,
        companyId: args.companyId,
        conversation: { companyId: args.companyId, userId: args.userId },
      },
      select: { id: true, toolName: true },
    });
    if (!pending || !isPendingAgentApprovalToolName(pending.toolName)) return;
    await this.prisma.agentApproval.deleteMany({
      where: {
        id: pending.id,
        companyId: args.companyId,
        toolName: pending.toolName,
      },
    });
  }

  @BypassTenantGuard
  async findApprovalDecisionUnscoped(args: {
    conversationId: string;
    requestId: string;
    companyId: string;
    userId: string;
  }) {
    const approval = await this.prisma.agentApproval.findFirst({
      where: {
        conversationId: args.conversationId,
        requestId: args.requestId,
        companyId: args.companyId,
        conversation: { companyId: args.companyId, userId: args.userId },
      },
      select: { decision: true, toolName: true },
    });
    return approval && !isPendingAgentApprovalToolName(approval.toolName) ? approval : null;
  }

  async recordUiCommandResult(args: {
    conversationId: string;
    commandId: string;
    name: string;
    ok: boolean;
    result: string;
  }) {
    await this.prisma.agentUiCommandResult.upsert({
      where: {
        companyId_conversationId_commandId: {
          companyId: this.companyId,
          conversationId: args.conversationId,
          commandId: args.commandId,
        },
      },
      create: { ...args, companyId: this.companyId },
      update: {
        companyId: this.companyId,
        name: args.name,
        ok: args.ok,
        result: args.result,
      },
    });
  }

  @BypassTenantGuard
  async takeUiCommandResultUnscoped(args: {
    conversationId: string;
    commandId: string;
    companyId: string;
    userId: string;
  }) {
    const result = await this.prisma.agentUiCommandResult.findFirst({
      where: {
        conversationId: args.conversationId,
        commandId: args.commandId,
        companyId: args.companyId,
        conversation: { companyId: args.companyId, userId: args.userId },
      },
      select: { id: true, name: true, ok: true, result: true },
    });
    if (!result) return null;

    await this.prisma.agentUiCommandResult.deleteMany({
      where: { id: result.id, companyId: args.companyId },
    });
    return { name: result.name, ok: result.ok, result: result.result };
  }

  private get agentTurnSelect() {
    return {
      id: true,
      conversationId: true,
      clientRequestId: true,
      text: true,
      pageRoute: true,
      status: true,
      runId: true,
      attemptCount: true,
      providerStartedAt: true,
      userMessageId: true,
      assistantMessageId: true,
      modelSpec: true,
      terminalCode: true,
      stopReason: true,
      affectedResources: true,
    };
  }

  private async settleInterruptedTurn(
    row: StoredAgentTurnRow,
    now: Date,
    model: string,
    requireLease: boolean,
    scope: { companyId: string; userId: string } = {
      companyId: this.companyId,
      userId: this.userId,
    },
  ): Promise<"failed" | "uncertain"> {
    const nextStatus = row.providerStartedAt ? "uncertain" : "failed";
    if (nextStatus === "uncertain") {
      const reservation = await this.prisma.agentUsageEvent.findFirst({
        where: {
          turnRequestId: row.id,
          companyId: scope.companyId,
          userId: scope.userId,
          state: "reserved",
        },
        select: { id: true, reservedMicrocents: true },
      });
      if (!reservation) throw new Error("Interrupted agent usage reservation is missing.");
      const retainedMicrocents = agentMicrocentsFromStorage(
        reservation.reservedMicrocents,
        "Interrupted agent usage reservation",
      );
      const settled = await this.prisma.agentUsageEvent.updateMany({
        where: {
          id: reservation.id,
          companyId: scope.companyId,
          userId: scope.userId,
          state: "reserved",
        },
        data: {
          state: "retained",
          model: row.modelSpec ?? model,
          costMicrocents: 0,
          costSource: "estimated",
          reservedMicrocents: retainedMicrocents,
          chargedMicrocents: retainedMicrocents,
          settledAt: now,
        },
      });
      if (settled.count !== 1) throw new Error("Interrupted agent usage reservation could not be settled.");
    } else {
      const released = await this.prisma.agentUsageEvent.updateMany({
        where: {
          turnRequestId: row.id,
          companyId: scope.companyId,
          userId: scope.userId,
          state: "reserved",
          providerStartedAt: null,
        },
        data: {
          state: "released",
          chargedMicrocents: 0,
          settledAt: now,
        },
      });
      if (released.count !== 1) throw new Error("Interrupted agent usage reservation could not be released.");
    }

    const updated = await this.prisma.agentTurnRequest.updateMany({
      where: {
        id: row.id,
        conversationId: row.conversationId,
        companyId: scope.companyId,
        userId: scope.userId,
        runId: row.runId,
        status: "running",
      },
      data: {
        status: nextStatus,
        terminalAt: now,
        terminalCode: null,
        stopReason: "turn_error",
        affectedResources: [],
      },
    });
    if (updated.count !== 1) throw new Error("Interrupted agent turn could not be reconciled.");

    const deleted = await this.prisma.agentRunLease.deleteMany({
      where: {
        conversationId: row.conversationId,
        companyId: scope.companyId,
        userId: scope.userId,
        runId: row.runId,
      },
    });
    if (requireLease && deleted.count !== 1) throw new Error("Interrupted agent run lease could not be reconciled.");
    return nextStatus;
  }

  @BypassTenantGuard
  async reconcileInterruptedAgentTurnUnscoped(args: {
    turnRequestId: string;
    conversationId: string;
    companyId: string;
    userId: string;
    runId: string;
    externalRunId?: string;
    failureMessage?: string;
  }): Promise<{ reconciled: boolean }> {
    return this.withCompanyTransaction(args.companyId, async () => {
      const turn = await this.prisma.agentTurnRequest.findFirst({
        where: {
          id: args.turnRequestId,
          conversationId: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
          ...(args.externalRunId ? { externalRunId: args.externalRunId } : {}),
          status: "running",
        },
        select: this.agentTurnSelect,
      });
      if (!turn) return { reconciled: false };

      const status = await this.settleInterruptedTurn(turn, new Date(), turn.modelSpec ?? "unknown", false, args);
      if (args.failureMessage) {
        const parts = clientSafeAgentMessageParts([{ type: "text", text: args.failureMessage }], {
          sanitizeText: true,
          wikiBaseUrl: env.BASE_URL,
        });
        const assistantMessage = await this.prisma.agentMessage.create({
          data: {
            id: randomUUID(),
            conversationId: args.conversationId,
            companyId: args.companyId,
            turnRequestId: args.turnRequestId,
            role: AgentMessageRole.assistant,
            parts: parts as Prisma.InputJsonValue,
          },
        });
        await this.prisma.agentTurnRequest.updateMany({
          where: { id: args.turnRequestId, status, assistantMessageId: null },
          data: { assistantMessageId: assistantMessage.id },
        });
      }
      return { reconciled: true };
    });
  }

  async normalizeExpiredAgentRunLease(now: Date, model: string) {
    const companyId = this.companyId;
    return this.withCompanyTransaction(companyId, () => this.normalizeExpiredAgentRunLeaseInTransaction(now, model));
  }

  private async normalizeExpiredAgentRunLeaseInTransaction(now: Date, model: string) {
    const expired = await this.prisma.agentRunLease.findMany({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        expiresAt: { lte: now },
      },
      select: { runId: true, expiresAt: true },
    });

    for (const lease of expired) await this.reconcileExpiredLease(lease, now, model);
  }

  private async reconcileExpiredLease(lease: { runId: string }, now: Date, model: string) {
    const turn = await this.prisma.agentTurnRequest.findFirst({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        runId: lease.runId,
        status: "running",
      },
      select: this.agentTurnSelect,
    });
    if (turn) {
      await this.settleInterruptedTurn(turn, now, model, true);
      return;
    }

    await this.prisma.agentUsageEvent.updateMany({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        state: "reserved",
        purpose: "turn",
        turnRequestId: null,
        OR: [{ sessionId: null }, { NOT: { sessionId: { startsWith: AGENT_JOB_USAGE_SESSION_PREFIX } } }],
      },
      data: {
        state: "released",
        chargedMicrocents: 0,
        settledAt: now,
      },
    });
    const deleted = await this.prisma.agentRunLease.deleteMany({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        runId: lease.runId,
      },
    });
    if (deleted.count !== 1) throw new Error("Expired agent run lease could not be reconciled.");
  }

  async findAgentTurnRequestForAdmission(
    clientRequestId: string,
    now: Date,
    model: string,
  ): Promise<AgentTurnReplay | null> {
    const companyId = this.companyId;
    return this.withCompanyTransaction(companyId, () =>
      this.findAgentTurnRequestForAdmissionInTransaction(clientRequestId, now, model),
    );
  }

  private async findAgentTurnRequestForAdmissionInTransaction(
    clientRequestId: string,
    now: Date,
    model: string,
  ): Promise<AgentTurnReplay | null> {
    const row = await this.prisma.agentTurnRequest.findFirst({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        clientRequestId,
      },
      select: this.agentTurnSelect,
    });
    if (!row) return null;

    const userMessage = await this.prisma.agentMessage.findFirst({
      where: {
        id: row.userMessageId,
        companyId: this.companyId,
        conversationId: row.conversationId,
        turnRequestId: row.id,
        role: AgentMessageRole.user,
      },
      select: {
        id: true,
        conversationId: true,
        role: true,
        parts: true,
        createdAt: true,
        sequence: true,
        turnRequestId: true,
      },
    });
    if (!userMessage) throw new Error("Stored agent turn user message is missing.");

    const laterMessage = await this.prisma.agentMessage.findFirst({
      where: {
        companyId: this.companyId,
        conversationId: row.conversationId,
        sequence: { gt: userMessage.sequence },
      },
      select: {
        id: true,
        conversationId: true,
        role: true,
        parts: true,
        createdAt: true,
        sequence: true,
        turnRequestId: true,
      },
    });

    let reconciledRow = row;
    if (turnStatus(row.status) === "running") {
      const lease = await this.prisma.agentRunLease.findFirst({
        where: {
          companyId: this.companyId,
          userId: this.userId,
          runId: row.runId,
          expiresAt: { gt: now },
        },
        select: { runId: true, expiresAt: true },
      });
      if (!lease) {
        const status = await this.settleInterruptedTurn(row, now, model, false);
        reconciledRow = { ...row, status, stopReason: "turn_error" };
      }
    }

    const assistantMessage = reconciledRow.assistantMessageId
      ? await this.prisma.agentMessage.findFirst({
          where: {
            id: reconciledRow.assistantMessageId,
            companyId: this.companyId,
            conversationId: reconciledRow.conversationId,
            turnRequestId: reconciledRow.id,
            role: AgentMessageRole.assistant,
          },
          select: {
            id: true,
            conversationId: true,
            role: true,
            parts: true,
            createdAt: true,
            sequence: true,
            turnRequestId: true,
          },
        })
      : null;
    const assistantMessageIsRenderable =
      assistantMessage !== null &&
      hasRenderableAgentMessageParts(
        clientSafeAgentMessageParts(assistantMessage.parts, {
          sanitizeText: true,
          wikiBaseUrl: env.BASE_URL,
        }),
      );
    const completedIsReplayable = assistantMessageIsRenderable && reconciledRow.terminalCode !== null;
    if (turnStatus(reconciledRow.status) === "completed" && !completedIsReplayable) {
      const repaired = await this.prisma.agentTurnRequest.updateMany({
        where: {
          id: reconciledRow.id,
          companyId: this.companyId,
          userId: this.userId,
          status: "completed",
          assistantMessageId: reconciledRow.assistantMessageId,
        },
        data: {
          status: "uncertain",
          assistantMessageId: assistantMessageIsRenderable ? reconciledRow.assistantMessageId : null,
          terminalCode: null,
          stopReason: "turn_error",
          affectedResources: [],
          terminalAt: now,
        },
      });
      if (repaired.count !== 1) throw new Error("Incomplete completed agent turn could not be reconciled.");
      reconciledRow = {
        ...reconciledRow,
        status: "uncertain",
        assistantMessageId: assistantMessageIsRenderable ? reconciledRow.assistantMessageId : null,
        terminalCode: null,
        stopReason: "turn_error",
        affectedResources: [],
      };
    }
    const snapshot = this.turnSnapshot(reconciledRow, Boolean(laterMessage));
    return {
      snapshot,
      userMessageParts: userMessage.parts,
      assistantMessage: assistantMessage
        ? {
            id: assistantMessage.id,
            parts: assistantMessage.parts,
            createdAt: assistantMessage.createdAt,
          }
        : null,
    };
  }

  async createAgentConversationForRun(args: {
    conversationId: string;
    title: string | null;
    modelKey?: string | null;
    now: Date;
    origin?: AgentConversationOrigin;
    creditCeilingMicrocents?: number | null;
  }) {
    await this.prisma.agentConversation.create({
      data: {
        id: args.conversationId,
        companyId: this.companyId,
        userId: this.userId,
        title: sanitizeAgentConversationTitle(args.title),
        modelKey: args.modelKey ?? null,
        origin: args.origin ?? "user",
        creditCeilingMicrocents: args.creditCeilingMicrocents ?? null,
        selectedAt: args.now,
      },
      select: { id: true },
    });
  }

  async createAndLinkRoutineConversationForRun(args: {
    routineRunId: string;
    conversationId: string;
    title: string | null;
    now: Date;
    creditCeilingMicrocents?: number | null;
  }) {
    const companyId = this.companyId;
    const userId = this.userId;
    await this.withCompanyTransaction(companyId, async () => {
      await this.createAgentConversationForRun({
        conversationId: args.conversationId,
        title: args.title,
        now: args.now,
        origin: AgentConversationOrigin.routine,
        creditCeilingMicrocents: args.creditCeilingMicrocents,
      });

      const linked = await this.routineRuns.linkConversationCompanyWide({
        companyId,
        routineRunId: args.routineRunId,
        executedByUserId: userId,
        conversationId: args.conversationId,
      });
      if (!linked) throw new Error("Routine run changed before its conversation could be linked.");
    });
  }

  async releaseUnstartedRoutineConversationForRetry(args: { routineRunId: string; conversationId: string }) {
    const companyId = this.companyId;
    const userId = this.userId;
    await this.withCompanyTransaction(companyId, async () => {
      const released = await this.routineRuns.releaseUnstartedConversationCompanyWide({
        companyId,
        routineRunId: args.routineRunId,
        executedByUserId: userId,
        conversationId: args.conversationId,
      });
      if (!released) throw new Error("Routine run changed before capacity retry could be scheduled.");

      const deleted = await this.prisma.agentConversation.deleteMany({
        where: {
          id: args.conversationId,
          companyId,
          userId,
          origin: AgentConversationOrigin.routine,
          messages: { none: {} },
          turnRequests: { none: {} },
        },
      });
      if (deleted.count !== 1) throw new Error("Unused Routine conversation could not be released for retry.");
    });
  }

  async deleteUnlinkedRoutineConversationsCompanyWide(companyId: string, conversationIds: string[]) {
    await this.prisma.agentConversation.deleteMany({
      where: {
        id: { in: conversationIds },
        companyId,
        origin: AgentConversationOrigin.routine,
        routineRuns: { none: {} },
      },
    });
  }

  async deleteUnusedAgentConversation(conversationId: string) {
    await this.prisma.agentConversation.deleteMany({
      where: {
        id: conversationId,
        companyId: this.companyId,
        userId: this.userId,
        messages: { none: {} },
        turnRequests: { none: {} },
      },
    });
  }

  async isAtAgentRunLimit(now: Date) {
    const active = await this.prisma.agentRunLease.count({
      where: {
        companyId: this.companyId,
        userId: this.userId,
        expiresAt: { gt: now },
      },
    });
    return active >= AGENT_MAX_CONCURRENT_RUNS_PER_USER;
  }

  async claimAgentRunLease(args: { conversationId: string; runId: string; expiresAt: Date; now: Date }) {
    if (await this.isAtAgentRunLimit(args.now)) return "atUserLimit" as const;

    const claimed = await this.prisma.agentRunLease.createMany({
      data: [
        {
          conversationId: args.conversationId,
          companyId: this.companyId,
          userId: this.userId,
          runId: args.runId,
          expiresAt: args.expiresAt,
        },
      ],
      skipDuplicates: true,
    });
    return claimed.count === 1 ? ("claimed" as const) : ("conversationBusy" as const);
  }

  @BypassTenantGuard
  async claimAgentToolReceiptUnscoped(args: {
    turnRequestId: string;
    companyId: string;
    toolCallId: string;
    toolName: string;
  }): Promise<{ state: "claimed" } | { state: "settled"; resultJson: unknown }> {
    const existing = await this.prisma.agentToolReceipt.findUnique({
      where: {
        turnRequestId_toolCallId: {
          turnRequestId: args.turnRequestId,
          toolCallId: args.toolCallId,
        },
      },
      select: { state: true, resultJson: true },
    });
    if (existing?.state === "settled") return { state: "settled", resultJson: existing.resultJson };
    if (existing) return { state: "claimed" };

    await this.prisma.agentToolReceipt.create({
      data: {
        turnRequestId: args.turnRequestId,
        companyId: args.companyId,
        toolCallId: args.toolCallId,
        toolName: args.toolName,
      },
    });
    return { state: "claimed" };
  }

  @BypassTenantGuard
  async settleAgentToolReceiptUnscoped(args: {
    turnRequestId: string;
    companyId: string;
    toolCallId: string;
    resultJson: Prisma.InputJsonValue;
  }) {
    const settled = await this.prisma.agentToolReceipt.updateMany({
      where: {
        turnRequestId: args.turnRequestId,
        companyId: args.companyId,
        toolCallId: args.toolCallId,
        state: "claimed",
      },
      data: {
        state: "settled",
        resultJson: args.resultJson,
        settledAt: new Date(),
      },
    });
    if (settled.count !== 1) throw new Error("Agent tool receipt could not be settled.");
  }

  @BypassTenantGuard
  async recordAgentRunRoundUnscoped(args: {
    turnRequestId: string;
    companyId: string;
    runId: string;
    roundIndex: number;
    parts: Prisma.InputJsonValue;
    finishReason: string;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    reasoningTokens: number;
    costMicrocents: number;
    modelSpec: string;
    servingProvider: string | null;
  }) {
    const counts = [
      args.inputTokens,
      args.outputTokens,
      args.cacheReadTokens,
      args.cacheWriteTokens,
      args.reasoningTokens,
      args.costMicrocents,
      args.roundIndex,
    ];
    if (counts.some((value) => !Number.isSafeInteger(value) || value < 0))
      throw new Error("Agent run round accounting is invalid.");

    const record = {
      companyId: args.companyId,
      runId: args.runId,
      parts: args.parts,
      finishReason: args.finishReason,
      inputTokens: args.inputTokens,
      outputTokens: args.outputTokens,
      cacheReadTokens: args.cacheReadTokens,
      cacheWriteTokens: args.cacheWriteTokens,
      reasoningTokens: args.reasoningTokens,
      costMicrocents: args.costMicrocents,
      modelSpec: args.modelSpec,
      servingProvider: args.servingProvider,
    };

    await this.prisma.agentRunRound.upsert({
      where: {
        turnRequestId_roundIndex: {
          turnRequestId: args.turnRequestId,
          roundIndex: args.roundIndex,
        },
      },
      create: {
        ...record,
        turnRequestId: args.turnRequestId,
        roundIndex: args.roundIndex,
      },
      update: record,
    });
  }

  async findRunningAgentTurnForCancellation(conversationId: string) {
    return this.prisma.agentTurnRequest.findFirst({
      where: {
        conversationId,
        companyId: this.companyId,
        userId: this.userId,
        status: "running",
        cancellationRequestedAt: { not: null },
      },
      select: {
        id: true,
        conversationId: true,
        companyId: true,
        userId: true,
        runId: true,
        externalRunId: true,
      },
    });
  }

  async requestAgentTurnCancellation(args: { conversationId: string }): Promise<boolean> {
    const requested = await this.prisma.agentTurnRequest.updateMany({
      where: {
        conversationId: args.conversationId,
        companyId: this.companyId,
        userId: this.userId,
        status: "running",
        cancellationRequestedAt: null,
      },
      data: { cancellationRequestedAt: new Date() },
    });
    if (requested.count > 0) return true;

    const alreadyRequested = await this.prisma.agentTurnRequest.findFirst({
      where: {
        conversationId: args.conversationId,
        companyId: this.companyId,
        userId: this.userId,
        status: "running",
        cancellationRequestedAt: { not: null },
      },
      select: { id: true },
    });
    return Boolean(alreadyRequested);
  }

  @BypassTenantGuard
  async isAgentTurnCancellationRequestedUnscoped(args: { turnRequestId: string; companyId: string }): Promise<boolean> {
    const turn = await this.prisma.agentTurnRequest.findFirst({
      where: { id: args.turnRequestId, companyId: args.companyId },
      select: { cancellationRequestedAt: true },
    });
    return Boolean(turn?.cancellationRequestedAt);
  }

  async recordAgentTurnExternalRun(turnRequestId: string, runId: string, externalRunId: string): Promise<void> {
    await this.prisma.agentTurnRequest.updateMany({
      where: {
        id: turnRequestId,
        companyId: this.companyId,
        userId: this.userId,
        runId,
        externalRunId: null,
      },
      data: { externalRunId },
    });
  }

  async findAgentTurnExternalRun(conversationId: string): Promise<string | null> {
    const turn = await this.prisma.agentTurnRequest.findFirst({
      where: {
        conversationId,
        companyId: this.companyId,
        userId: this.userId,
        externalRunId: { not: null },
      },
      orderBy: { createdAt: "desc" },
      select: { externalRunId: true },
    });
    return turn?.externalRunId ?? null;
  }

  async findAgentTurnSurface(externalRunId: string): Promise<AgentSurface> {
    const turn = await this.prisma.agentTurnRequest.findFirst({
      where: { externalRunId, companyId: this.companyId, userId: this.userId },
      select: { id: true },
    });
    if (!turn) return "chat";
    const routineRun = await this.prisma.routineRun.findFirst({
      where: { turnRequestId: turn.id, companyId: this.companyId },
      select: { id: true },
    });
    return routineRun ? "routine" : "chat";
  }

  @BypassTenantGuard
  async extendAgentRunLeaseForSuspensionUnscoped(args: {
    companyId: string;
    userId: string;
    runId: string;
    until: Date;
  }): Promise<boolean> {
    const held = await this.prisma.agentRunLease.updateMany({
      where: {
        companyId: args.companyId,
        userId: args.userId,
        runId: args.runId,
      },
      data: { expiresAt: new Date(args.until.getTime() + AGENT_RUN_LEASE_MS) },
    });
    return held.count === 1;
  }

  @BypassTenantGuard
  async heartbeatAgentRunUnscoped(args: {
    turnRequestId: string;
    companyId: string;
    userId: string;
    runId: string;
    now?: Date;
  }): Promise<boolean> {
    const beatAt = args.now ?? new Date();
    const renewed = await this.prisma.agentRunLease.updateMany({
      where: {
        companyId: args.companyId,
        userId: args.userId,
        runId: args.runId,
      },
      data: { expiresAt: new Date(beatAt.getTime() + AGENT_RUN_LEASE_MS) },
    });
    if (renewed.count !== 1) return false;

    await this.prisma.agentTurnRequest.updateMany({
      where: {
        id: args.turnRequestId,
        companyId: args.companyId,
        userId: args.userId,
        runId: args.runId,
        status: "running",
      },
      data: { heartbeatAt: beatAt },
    });
    return true;
  }

  @BypassTenantGuard
  async markAgentTurnProviderStartedUnscoped(args: {
    turnRequestId: string;
    conversationId: string;
    companyId: string;
    userId: string;
    runId: string;
  }) {
    return this.withCompanyTransaction(args.companyId, async () => {
      const startedAt = new Date();
      const renewedLease = await this.prisma.agentRunLease.updateMany({
        where: {
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
          expiresAt: { gt: startedAt },
        },
        data: { expiresAt: new Date(startedAt.getTime() + AGENT_RUN_LEASE_MS) },
      });
      if (renewedLease.count !== 1) throw new Error("Agent run lease expired before the provider started.");

      const alreadyStarted = await this.prisma.agentTurnRequest.findFirst({
        where: {
          id: args.turnRequestId,
          conversationId: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
          status: "running",
          providerStartedAt: { not: null },
        },
        select: { id: true },
      });
      if (alreadyStarted) return true;

      const user = await this.findUserForUsageUnscoped(args.userId);
      if (!user || user.companyId !== args.companyId) return false;
      if (!user?.subscription) throw new Error("Agent credit subscription is unavailable at provider start.");
      if (user.status !== Status.active) throw new Error("Agent credit user is not an active seat at provider start.");
      const entitlement = await this.resolveCurrentAgentCreditEntitlement(user, startedAt);
      if (!entitlement) throw new Error("Agent credit entitlement is unavailable at provider start.");
      if (entitlement.blockedReason) throw new Error(`Agent credits are blocked: ${entitlement.blockedReason}.`);
      const reservation = await this.prisma.agentUsageEvent.findFirst({
        where: {
          turnRequestId: args.turnRequestId,
          companyId: args.companyId,
          userId: args.userId,
          state: "reserved",
        },
        select: { id: true, reservedMicrocents: true },
      });
      if (!reservation) throw new Error("Agent usage reservation is missing at provider start.");
      const currentEvents = await this.prisma.agentUsageEvent.findMany({
        where: {
          id: { not: reservation.id },
          companyId: args.companyId,
          userId: args.userId,
          periodStart: entitlement.start,
          periodEnd: entitlement.resetAt,
          state: { in: ["reserved", "settled", "retained"] },
        },
        select: committedUsageSelect,
      });
      const usedMicrocents = sumCommittedAgentMicrocents(currentEvents);
      const reservedMicrocents = agentMicrocentsFromStorage(reservation.reservedMicrocents, "Agent usage reservation");
      if (usedMicrocents + reservedMicrocents > entitlement.limitMicrocents)
        throw new Error("Agent credit reservation exceeds the current allowance at provider start.");

      if (!(await this.admitsHostedAiGlobalSpend({ now: startedAt }))) return false;

      const updated = await this.prisma.agentTurnRequest.updateMany({
        where: {
          id: args.turnRequestId,
          conversationId: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
          status: "running",
          providerStartedAt: null,
        },
        data: { providerStartedAt: startedAt },
      });
      if (updated.count !== 1) throw new Error("Agent turn could not be marked as provider-started.");

      const usage = await this.prisma.agentUsageEvent.updateMany({
        where: {
          id: reservation.id,
          companyId: args.companyId,
          userId: args.userId,
          state: "reserved",
          providerStartedAt: null,
        },
        data: {
          providerStartedAt: startedAt,
          planSnapshot: entitlement.plan,
          subscriptionStatusSnapshot: user.subscription.status,
          allowanceMicrocentsSnapshot: entitlement.limitMicrocents,
          periodStart: entitlement.start,
          periodEnd: entitlement.resetAt,
        },
      });
      if (usage.count !== 1) throw new Error("Agent usage reservation could not be marked as provider-started.");

      return true;
    });
  }

  @BypassTenantGuard
  async canStartNextHostedAiProviderRoundUnscoped(args: {
    turnRequestId: string;
    companyId: string;
    userId: string;
  }): Promise<boolean> {
    return this.withCompanyTransaction(args.companyId, async () => {
      const reservation = await this.prisma.agentUsageEvent.findFirst({
        where: {
          turnRequestId: args.turnRequestId,
          companyId: args.companyId,
          userId: args.userId,
          state: "reserved",
          providerStartedAt: { not: null },
        },
        select: {
          id: true,
          reservedMicrocents: true,
          periodStart: true,
          periodEnd: true,
        },
      });
      return this.admitsNextProviderRound(reservation, args);
    });
  }

  private async admitsNextProviderRound(
    reservation: { id: string; reservedMicrocents: bigint; periodStart: Date; periodEnd: Date } | null,
    args: { companyId: string; userId: string },
  ): Promise<boolean> {
    const now = new Date();
    const user = await this.findUserForUsageUnscoped(args.userId);
    if (!user || user.companyId !== args.companyId || user.status !== Status.active || !user.subscription) return false;

    const entitlement = await this.resolveCurrentAgentCreditEntitlement(user, now);
    if (!entitlement || entitlement.blockedReason) return false;

    if (
      !reservation ||
      reservation.periodStart.getTime() !== entitlement.start.getTime() ||
      reservation.periodEnd.getTime() !== entitlement.resetAt.getTime()
    )
      return false;

    const others = await this.prisma.agentUsageEvent.findMany({
      where: {
        id: { not: reservation.id },
        companyId: args.companyId,
        userId: args.userId,
        periodStart: entitlement.start,
        periodEnd: entitlement.resetAt,
        state: { in: ["reserved", "settled", "retained"] },
      },
      select: committedUsageSelect,
    });
    const committedElsewhere = sumCommittedAgentMicrocents(others);
    if (
      committedElsewhere + agentMicrocentsFromStorage(reservation.reservedMicrocents, "Agent usage reservation") >
      entitlement.limitMicrocents
    )
      return false;

    return this.admitsHostedAiGlobalSpend({ now });
  }

  @BypassTenantGuard
  async finalizeAgentTurnOrThrowUnscoped(args: {
    turnRequestId: string;
    conversationId: string;
    companyId: string;
    userId: string;
    runId: string;
    parts: Prisma.InputJsonValue;
    terminalCode: AgentTurnTerminalCode;
    stopReason: AgentTurnStopReason | null;
    affectedResources: AgentTurnRequestSnapshot["affectedResources"];
    usageSettlement: AgentUsageSettlement | null;
    classifierTrace?: AgentTurnClassifierTrace | null;
  }): Promise<FinalizedAgentTurn> {
    if (!isAgentTurnTerminalCode(args.terminalCode)) throw new Error("Agent turn terminal code is invalid.");
    if (args.stopReason !== null && !isAgentTurnStopReason(args.stopReason))
      throw new Error("Agent turn stop reason is invalid.");
    if (args.terminalCode === "completed" && args.stopReason !== null)
      throw new Error("A completed agent turn cannot have a stop reason.");
    if (args.terminalCode !== "completed" && args.stopReason === null)
      throw new Error("A non-completed agent turn requires a stop reason.");
    if (args.terminalCode === "cancelled" && args.stopReason !== "cancelled")
      throw new Error("A cancelled agent turn requires the cancelled stop reason.");

    if (args.terminalCode === "policyBreach" && args.stopReason !== "policy_breach")
      throw new Error("A policy-breach agent turn requires the policy-breach stop reason.");

    if (!areAgentTurnAffectedResources(args.affectedResources)) throw new Error("Agent turn resources are invalid.");
    if (args.classifierTrace && !isAgentTurnClassifierTrace(args.classifierTrace))
      throw new Error("Agent turn classifier trace is invalid.");
    const safeParts = clientSafeAgentMessageParts(args.parts, {
      sanitizeText: true,
      wikiBaseUrl: env.BASE_URL,
    });
    if (!hasRenderableAgentMessageParts(safeParts)) throw new Error("Agent turn canonical reply is not renderable.");

    const settlement = args.usageSettlement;
    if (
      settlement &&
      (!Number.isSafeInteger(settlement.inputTokens) ||
        settlement.inputTokens < 0 ||
        !Number.isSafeInteger(settlement.outputTokens) ||
        settlement.outputTokens < 0 ||
        !Number.isSafeInteger(settlement.cacheReadTokens) ||
        settlement.cacheReadTokens < 0 ||
        !Number.isSafeInteger(settlement.cacheWriteTokens) ||
        settlement.cacheWriteTokens < 0 ||
        !Number.isSafeInteger(settlement.costMicrocents) ||
        settlement.costMicrocents < 0 ||
        !Number.isSafeInteger(settlement.reservedMicrocents) ||
        settlement.reservedMicrocents < 1 ||
        !Number.isSafeInteger(settlement.chargedMicrocents) ||
        settlement.chargedMicrocents < 0 ||
        settlement.chargedMicrocents > settlement.reservedMicrocents ||
        settlement.state !== "settled" ||
        !settlement.model ||
        typeof settlement.policyBreach !== "boolean")
    )
      throw new Error("Agent usage settlement is invalid.");

    return this.withCompanyTransaction(args.companyId, async () => {
      const turn = await this.prisma.agentTurnRequest.findFirst({
        where: {
          id: args.turnRequestId,
          conversationId: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
          status: "running",
        },
        select: this.agentTurnSelect,
      });
      if (!turn) {
        const committed = await this.committedAgentTurnOfRun(args);
        if (committed) return committed;
        throw new Error("Agent turn is no longer active.");
      }
      if (Boolean(turn.providerStartedAt) !== Boolean(settlement))
        throw new Error("Agent usage settlement does not match provider-start evidence.");

      const lease = await this.prisma.agentRunLease.findFirst({
        where: {
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
        },
        select: { runId: true, expiresAt: true },
      });
      if (!lease) throw new Error("Agent run lease is missing.");

      const conversationRow = await this.prisma.agentConversation.findFirst({
        where: {
          id: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          archivedAt: null,
        },
        select: { updatedAt: true },
      });
      if (!conversationRow) throw new Error("Conversation not found.");
      const committedAt = new Date(Math.max(Date.now(), conversationRow.updatedAt.getTime()));

      if (settlement) {
        const settled = await this.prisma.agentUsageEvent.updateMany({
          where: {
            turnRequestId: args.turnRequestId,
            companyId: args.companyId,
            userId: args.userId,
            state: "reserved",
            reservedMicrocents: settlement.reservedMicrocents,
          },
          data: {
            state: settlement.state,
            model: settlement.model,
            inputTokens: settlement.inputTokens,
            outputTokens: settlement.outputTokens,
            cacheReadTokens: settlement.cacheReadTokens,
            cacheWriteTokens: settlement.cacheWriteTokens,
            costMicrocents: settlement.costMicrocents,
            costSource: settlement.costSource,
            chargedMicrocents: settlement.chargedMicrocents,
            policyBreach: settlement.policyBreach,
            settledAt: committedAt,
          },
        });
        if (settled.count !== 1) throw new Error("Agent usage reservation could not be settled.");
      } else {
        const released = await this.prisma.agentUsageEvent.updateMany({
          where: {
            turnRequestId: args.turnRequestId,
            companyId: args.companyId,
            userId: args.userId,
            state: "reserved",
          },
          data: {
            state: "released",
            chargedMicrocents: 0,
            settledAt: committedAt,
          },
        });
        if (released.count !== 1) throw new Error("Agent usage reservation could not be released.");
      }

      const terminalCode = settlement?.policyBreach ? "policyBreach" : args.terminalCode;
      const stopReason = settlement?.policyBreach ? "policy_breach" : args.stopReason;
      const assistantMessage = await this.prisma.agentMessage.create({
        data: {
          id: randomUUID(),
          conversationId: args.conversationId,
          companyId: args.companyId,
          turnRequestId: args.turnRequestId,
          role: AgentMessageRole.assistant,
          parts: safeParts as unknown as Prisma.InputJsonValue,
          createdAt: committedAt,
        },
      });

      const conversation = await this.prisma.agentConversation.updateMany({
        where: {
          id: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          archivedAt: null,
        },
        data: { updatedAt: committedAt },
      });
      if (conversation.count !== 1) throw new Error("Conversation not found.");

      const completed = await this.prisma.agentTurnRequest.updateMany({
        where: {
          id: args.turnRequestId,
          conversationId: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
          status: "running",
        },
        data: {
          status: "completed",
          assistantMessageId: assistantMessage.id,
          terminalCode,
          stopReason,
          affectedResources: args.affectedResources,
          terminalAt: committedAt,
          ...(args.classifierTrace
            ? {
                classifierTrace: args.classifierTrace as Prisma.InputJsonObject,
              }
            : {}),
        },
      });
      if (completed.count !== 1) throw new Error("Agent turn could not be completed.");

      const released = await this.prisma.agentRunLease.deleteMany({
        where: {
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
        },
      });
      if (released.count !== 1) throw new Error("Agent run lease could not be released.");

      return {
        assistantMessage,
        terminalCode,
        stopReason,
        affectedResources: args.affectedResources,
        costMicrocents: settlement?.costMicrocents ?? 0,
        chargedMicrocents: settlement?.chargedMicrocents ?? 0,
      };
    });
  }

  /**
   * A redelivered finalize step of the same run finds its turn already completed; it answers what the first delivery
   * committed instead of failing the turn.
   */
  private async committedAgentTurnOfRun(args: {
    turnRequestId: string;
    conversationId: string;
    companyId: string;
    userId: string;
    runId: string;
  }): Promise<FinalizedAgentTurn | null> {
    const turn = await this.prisma.agentTurnRequest.findFirst({
      where: {
        id: args.turnRequestId,
        conversationId: args.conversationId,
        companyId: args.companyId,
        userId: args.userId,
        runId: args.runId,
        status: "completed",
        assistantMessageId: { not: null },
      },
      select: { assistantMessageId: true, terminalCode: true, stopReason: true, affectedResources: true },
    });
    if (!turn?.assistantMessageId || !turn.terminalCode || !isAgentTurnTerminalCode(turn.terminalCode)) return null;
    if (!areAgentTurnAffectedResources(turn.affectedResources)) return null;
    const assistantMessage = await this.prisma.agentMessage.findFirst({
      where: { id: turn.assistantMessageId, companyId: args.companyId, conversationId: args.conversationId },
    });
    if (!assistantMessage) return null;
    const usage = await this.prisma.agentUsageEvent.findFirst({
      where: { turnRequestId: args.turnRequestId, companyId: args.companyId, userId: args.userId },
      select: { costMicrocents: true, chargedMicrocents: true },
    });
    return {
      assistantMessage,
      terminalCode: turn.terminalCode,
      stopReason: turn.stopReason,
      affectedResources: turn.affectedResources,
      costMicrocents: agentMicrocentsFromStorage(usage?.costMicrocents ?? 0, "Stored AI credit cost"),
      chargedMicrocents: agentMicrocentsFromStorage(usage?.chargedMicrocents ?? 0, "Stored AI credit charge"),
    };
  }

  @BypassTenantGuard
  async releasePreProviderAdmissionOrThrowUnscoped(args: {
    userId: string;
    companyId: string;
    runId: string;
    reservationId: string;
  }) {
    return this.withCompanyTransaction(args.companyId, async () => {
      const turn = await this.prisma.agentTurnRequest.findFirst({
        where: {
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
        },
        select: { id: true },
      });
      if (turn) return { disposition: "turn_exists" as const };

      const usage = await this.prisma.agentUsageEvent.findFirst({
        where: {
          id: args.reservationId,
          companyId: args.companyId,
          userId: args.userId,
        },
        select: { state: true, providerStartedAt: true },
      });
      if (usage && (usage.state === "settled" || usage.providerStartedAt !== null))
        throw new Error("Agent usage has provider-start evidence and cannot be released.");

      if (usage?.state === "reserved") {
        const released = await this.prisma.agentUsageEvent.updateMany({
          where: {
            id: args.reservationId,
            companyId: args.companyId,
            userId: args.userId,
            state: "reserved",
            providerStartedAt: null,
          },
          data: {
            state: "released",
            chargedMicrocents: 0,
            settledAt: new Date(),
          },
        });
        if (released.count !== 1) throw new Error("Agent usage reservation could not be released.");
      }

      await this.prisma.agentRunLease.deleteMany({
        where: {
          companyId: args.companyId,
          userId: args.userId,
          runId: args.runId,
        },
      });
      return { disposition: "released" as const };
    });
  }

  @BypassTenantGuard
  async createAssistantMessageOrThrowUnscoped(args: {
    conversationId: string;
    companyId: string;
    userId: string;
    parts: Prisma.InputJsonValue;
  }) {
    await this.withCompanyTransaction(args.companyId, async () => {
      const now = new Date();
      const updated = await this.prisma.agentConversation.updateMany({
        where: {
          id: args.conversationId,
          companyId: args.companyId,
          userId: args.userId,
          archivedAt: null,
        },
        data: { updatedAt: now },
      });
      if (updated.count !== 1) throw new Error("Conversation not found.");

      await this.prisma.agentMessage.create({
        data: {
          conversationId: args.conversationId,
          companyId: args.companyId,
          role: AgentMessageRole.assistant,
          parts: args.parts,
          createdAt: now,
        },
      });
    });
  }

  @BypassTenantGuard
  async getUserCreditUsageUnscoped(companyId: string, userId: string, periodStart: Date, periodEnd: Date) {
    const [events, recent] = await Promise.all([
      this.prisma.agentUsageEvent.findMany({
        where: {
          companyId,
          userId,
          periodStart,
          periodEnd,
          state: { in: ["reserved", "settled", "retained"] },
        },
        select: committedUsageSelect,
      }),
      this.prisma.agentUsageEvent.findFirst({
        where: {
          companyId,
          userId,
          periodStart,
          periodEnd,
          state: { in: ["settled", "retained"] },
          purpose: "turn",
        },
        orderBy: [{ settledAt: "desc" }, { id: "desc" }],
        select: { chargedMicrocents: true },
      }),
    ]);

    return {
      usedMicrocents: sumCommittedAgentMicrocents(events),
      recentTurnMicrocents: recent
        ? agentMicrocentsFromStorage(recent.chargedMicrocents, "Recent AI turn usage")
        : null,
    };
  }

  @BypassTenantGuard
  async getUserCreditAdjustmentUnscoped(companyId: string, userId: string, periodStart: Date, periodEnd: Date) {
    const rows = await this.prisma.agentCreditAdjustment.findMany({
      where: { companyId, userId, periodStart, periodEnd },
      select: { deltaMicrocents: true },
    });

    return sumAdjustmentMicrocents(rows);
  }

  @BypassTenantGuard
  async findUserForUsageUnscoped(userId: string): Promise<AgentUsageUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        companyId: true,
        status: true,
        createdAt: true,
        agentCreditActivatedAt: true,
        company: {
          select: {
            subscription: {
              select: {
                status: true,
                plan: true,
                trialEndDate: true,
                agentCreditAnchorAt: true,
                enterpriseAgentCreditsPerUser: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });
    if (!user) return null;

    return {
      id: user.id,
      companyId: user.companyId,
      status: user.status,
      createdAt: user.createdAt,
      agentCreditActivatedAt: user.agentCreditActivatedAt,
      subscription: user.company.subscription,
    };
  }

  @BypassTenantGuard
  @Transaction
  async admitsHostedAiRetrievalUnscoped(now: Date) {
    return this.admitsHostedAiGlobalSpend({ now });
  }

  @BypassTenantGuard
  async getWorkspaceCreditPoolUnscoped(companyId: string, now: Date): Promise<AgentWorkspaceCreditPool | null> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: {
        subscription: {
          select: {
            status: true,
            plan: true,
            trialEndDate: true,
            agentCreditAnchorAt: true,
            enterpriseAgentCreditsPerUser: true,
            createdAt: true,
          },
        },
        users: {
          where: { status: Status.active },
          select: { id: true, agentCreditActivatedAt: true },
        },
      },
    });
    const subscription = company?.subscription;
    if (!subscription) return null;

    const anchor = subscription.agentCreditAnchorAt ?? subscription.createdAt;
    if (anchor.getTime() > now.getTime()) return null;
    const period = agentCreditPeriodForAnchor(anchor, now);
    const adjustments = await this.prisma.$queryRaw<Array<{ userId: string; deltaMicrocents: bigint }>>`
      SELECT "userId", COALESCE(SUM("deltaMicrocents"), 0)::bigint AS "deltaMicrocents"
      FROM "AgentCreditAdjustment"
      WHERE "companyId" = ${companyId} AND "periodStart" = ${period.start} AND "periodEnd" = ${period.resetAt}
      GROUP BY "userId"
    `;
    const adjustmentByUser = new Map<string, number>();
    for (const row of adjustments) {
      const microcents = Number(row.deltaMicrocents);
      if (!Number.isSafeInteger(microcents) || BigInt(microcents) !== row.deltaMicrocents)
        throw new Error("Stored AI credit adjustment total is invalid.");
      adjustmentByUser.set(row.userId, microcents);
    }

    let limitMicrocents = 0;
    let usable = false;
    const memberLimitMicrocents: Record<string, number> = {};
    for (const user of company.users) {
      const entitlement = resolveAgentCreditEntitlement({
        appMode: env.APP_MODE,
        plan: subscription.plan,
        status: subscription.status,
        trialEndDate: subscription.trialEndDate,
        creditAnchorAt: anchor,
        enterpriseCreditsPerUser: subscription.enterpriseAgentCreditsPerUser,
        adjustmentMicrocents: adjustmentByUser.get(user.id) ?? 0,
        activeSeatAt: user.agentCreditActivatedAt,
        now,
      });
      if (entitlement.blockedReason) continue;
      usable = true;
      memberLimitMicrocents[user.id] = entitlement.limitMicrocents;
      limitMicrocents += entitlement.limitMicrocents;
      if (!Number.isSafeInteger(limitMicrocents)) throw new Error("Workspace AI credit allowance is invalid.");
    }
    const usage = await this.workspacePoolUsage(
      companyId,
      period.start,
      period.resetAt,
      Object.keys(memberLimitMicrocents),
    );

    return {
      plan: subscription.plan,
      subscriptionStatus: subscription.status,
      periodStart: period.start,
      periodEnd: period.resetAt,
      limitMicrocents,
      usedMicrocents: usage.usedMicrocents,
      unassignedMicrocents: usage.unassignedMicrocents,
      memberLimitMicrocents,
      usable,
    };
  }

  private async workspacePoolUsage(companyId: string, periodStart: Date, periodEnd: Date, memberIds: string[]) {
    const committed = Prisma.sql`CASE WHEN "state" IN ('reserved', 'retained')
      THEN "reservedMicrocents" ELSE "chargedMicrocents" END`;
    const rows = await this.prisma.$queryRaw<Array<{ memberMicrocents: bigint; workspaceMicrocents: bigint }>>`
      SELECT
        COALESCE(SUM(${committed}) FILTER (WHERE "userId" IS NOT NULL), 0)::bigint AS "memberMicrocents",
        COALESCE(SUM(${committed}) FILTER (WHERE "userId" IS NULL), 0)::bigint AS "workspaceMicrocents"
      FROM "AgentUsageEvent"
      WHERE "companyId" = ${companyId}
        AND "periodStart" = ${periodStart}
        AND "periodEnd" = ${periodEnd}
        AND "state" IN ('reserved', 'settled', 'retained')
        AND ("userId" IS NULL OR "userId" = ANY(${memberIds}::text[]))
    `;
    const row = rows[0];
    if (!row) throw new Error("Workspace AI credit usage could not be read.");
    const memberMicrocents = agentMicrocentsFromStorage(row.memberMicrocents, "Workspace AI credit usage");
    const unassignedMicrocents = agentMicrocentsFromStorage(row.workspaceMicrocents, "Workspace AI credit usage");
    const usedMicrocents = memberMicrocents + unassignedMicrocents;
    if (memberMicrocents < 0 || unassignedMicrocents < 0 || !Number.isSafeInteger(usedMicrocents))
      throw new Error("Workspace AI credit usage is invalid.");
    return { usedMicrocents, unassignedMicrocents };
  }

  private async admitsMemberCreditCommitment(args: {
    companyId: string;
    userId: string;
    memberLimitMicrocents: number;
    ownCommittedMicrocents: number;
    replacedMicrocents: number;
    requiredMicrocents: number;
    periodStart: Date;
    periodEnd: Date;
    now: Date;
    pool?: AgentWorkspaceCreditPool | null;
  }): Promise<boolean> {
    const pool =
      args.pool === undefined ? await this.getWorkspaceCreditPoolUnscoped(args.companyId, args.now) : args.pool;
    if (
      !pool ||
      pool.periodStart.getTime() !== args.periodStart.getTime() ||
      pool.periodEnd.getTime() !== args.periodEnd.getTime()
    )
      return false;
    const share = workspaceIndexingShareMicrocents({
      unassignedMicrocents: pool.unassignedMicrocents,
      memberLimitMicrocents: args.memberLimitMicrocents,
      poolLimitMicrocents: pool.limitMicrocents,
    });
    return (
      args.ownCommittedMicrocents + share + args.requiredMicrocents <= args.memberLimitMicrocents &&
      pool.usedMicrocents - args.replacedMicrocents + args.requiredMicrocents <= pool.limitMicrocents
    );
  }

  @BypassTenantGuard
  @Transaction
  async reservePlatformUsageUnscoped(args: {
    purpose: string;
    model: string;
    reservedMicrocents: number;
    now: Date;
  }): Promise<string | null> {
    if (!Number.isSafeInteger(args.reservedMicrocents) || args.reservedMicrocents < 1)
      throw new Error("Platform AI reservation is invalid.");
    if (
      !(await this.admitsHostedAiGlobalSpend({
        now: args.now,
        additionalReservedMicrocents: args.reservedMicrocents,
      }))
    )
      return null;
    const id = randomUUID();
    await this.prisma.hostedAiPlatformReservation.create({
      data: {
        id,
        purpose: args.purpose,
        model: args.model,
        reservedMicrocents: BigInt(args.reservedMicrocents),
        createdAt: args.now,
      },
      select: { id: true },
    });
    return id;
  }

  @BypassTenantGuard
  @Transaction
  async settlePlatformUsageUnscoped(args: {
    reservationId: string;
    charge: AgentRetrievalCharge | null;
    now: Date;
  }): Promise<void> {
    await this.prisma
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('customermates:hosted-ai-global-admission', 0))`;
    const reservation = await this.prisma.hostedAiPlatformReservation.findUnique({
      where: { id: args.reservationId },
      select: { purpose: true, model: true },
    });
    if (!reservation) return;
    const released = await this.prisma.hostedAiPlatformReservation.deleteMany({
      where: { id: args.reservationId },
    });
    if (released.count !== 1) throw new Error("Platform AI reservation changed before settlement.");
    const hold = await this.releaseWorkspaceHold(args.reservationId);
    if (!args.charge) return;
    if (reservation.model !== args.charge.model) throw new Error("Platform AI settlement model does not match.");
    await this.accruePlatformUsageUnscoped({
      purpose: reservation.purpose,
      charge: args.charge,
      now: args.now,
    });
    if (hold) await this.accrueWorkspacePlatformUsage(hold, args.charge, args.now);
  }

  @BypassTenantGuard
  @Transaction
  async reserveWorkspacePlatformUsageUnscoped(args: {
    companyId: string;
    purpose: string;
    model: string;
    reservedMicrocents: number;
    capMicrocents: number;
    now: Date;
  }): Promise<WorkspacePlatformReservation> {
    if (!Number.isSafeInteger(args.reservedMicrocents) || args.reservedMicrocents < 1)
      throw new Error("Platform AI reservation is invalid.");
    if (!Number.isSafeInteger(args.capMicrocents) || args.capMicrocents < 0)
      throw new Error("Platform AI workspace cap is invalid.");
    await this.prisma
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customermates:workspace-platform-spend:${args.companyId}`}, 0))`;
    const committed = await this.workspacePlatformCommitment(args.companyId, args.purpose);
    if (committed.usedMicrocents + committed.heldMicrocents + args.reservedMicrocents > args.capMicrocents)
      return { status: "cap" };
    const id = await this.reservePlatformUsageUnscoped({
      purpose: args.purpose,
      model: args.model,
      reservedMicrocents: args.reservedMicrocents,
      now: args.now,
    });
    if (!id) return { status: "unavailable" };
    await this.prisma.hostedAiPlatformWorkspaceHold.create({
      data: {
        reservationId: id,
        companyId: args.companyId,
        purpose: args.purpose,
        reservedMicrocents: BigInt(args.reservedMicrocents),
        createdAt: args.now,
      },
      select: { reservationId: true },
    });
    return { status: "reserved", id };
  }

  @BypassTenantGuard
  async getWorkspacePlatformSpendUnscoped(args: {
    companyId: string;
    purpose: string;
  }): Promise<{ usedMicrocents: number; heldMicrocents: number }> {
    return this.workspacePlatformCommitment(args.companyId, args.purpose);
  }

  private async workspacePlatformCommitment(companyId: string, purpose: string) {
    const [usage, holds] = await Promise.all([
      this.prisma.hostedAiPlatformWorkspaceUsage.findUnique({
        where: { companyId_purpose: { companyId, purpose } },
        select: { costMicrocents: true },
      }),
      this.prisma.hostedAiPlatformWorkspaceHold.aggregate({
        where: { companyId, purpose },
        _sum: { reservedMicrocents: true },
      }),
    ]);
    return {
      usedMicrocents: agentMicrocentsFromStorage(usage?.costMicrocents ?? 0n, "Platform AI workspace usage"),
      heldMicrocents: agentMicrocentsFromStorage(holds._sum.reservedMicrocents ?? 0n, "Platform AI workspace holds"),
    };
  }

  private async releaseWorkspaceHold(reservationId: string) {
    const hold = await this.prisma.hostedAiPlatformWorkspaceHold.findUnique({
      where: { reservationId },
      select: { companyId: true, purpose: true },
    });
    if (!hold) return null;
    await this.prisma.hostedAiPlatformWorkspaceHold.deleteMany({ where: { reservationId } });
    return hold;
  }

  private async accrueWorkspacePlatformUsage(
    hold: { companyId: string; purpose: string },
    charge: AgentRetrievalCharge,
    now: Date,
  ) {
    await this.prisma.hostedAiPlatformWorkspaceUsage.upsert({
      where: { companyId_purpose: { companyId: hold.companyId, purpose: hold.purpose } },
      create: {
        companyId: hold.companyId,
        purpose: hold.purpose,
        inputTokens: charge.inputTokens,
        costMicrocents: BigInt(charge.costMicrocents),
        createdAt: now,
        updatedAt: now,
      },
      update: {
        inputTokens: { increment: charge.inputTokens },
        costMicrocents: { increment: BigInt(charge.costMicrocents) },
        updatedAt: now,
      },
      select: { companyId: true },
    });
  }

  @BypassTenantGuard
  @Transaction
  async settleStalePlatformReservationsUnscoped(args: { reservedBefore: Date; now: Date }): Promise<number> {
    await this.prisma
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('customermates:hosted-ai-global-admission', 0))`;
    return this.settleStalePlatformReservations(args);
  }

  private async settleStalePlatformReservations(args: { reservedBefore: Date; now: Date }): Promise<number> {
    const reservations = await this.prisma.hostedAiPlatformReservation.findMany({
      where: { createdAt: { lt: args.reservedBefore } },
      select: {
        id: true,
        purpose: true,
        model: true,
        reservedMicrocents: true,
        createdAt: true,
      },
    });
    if (reservations.length === 0) return 0;
    const released = await this.prisma.hostedAiPlatformReservation.deleteMany({
      where: {
        id: { in: reservations.map(({ id }) => id) },
        createdAt: { lt: args.reservedBefore },
      },
    });
    if (released.count !== reservations.length)
      throw new Error("Platform AI reservations changed before stale settlement.");

    for (const reservation of reservations) {
      const charge: AgentRetrievalCharge = {
        model: reservation.model,
        inputTokens: 0,
        costMicrocents: agentMicrocentsFromStorage(reservation.reservedMicrocents, "Platform AI reservation"),
        costSource: "estimated",
      };
      await this.accruePlatformUsageUnscoped({ purpose: reservation.purpose, charge, now: reservation.createdAt });
      const hold = await this.releaseWorkspaceHold(reservation.id);
      if (hold) await this.accrueWorkspacePlatformUsage(hold, charge, args.now);
    }
    return reservations.length;
  }

  @BypassTenantGuard
  async accruePlatformUsageUnscoped(args: { purpose: string; charge: AgentRetrievalCharge; now: Date }) {
    const { purpose, charge, now } = args;
    const accrualMonth = this.retrievalAccrualMonth(now);
    await this.prisma.hostedAiPlatformUsage.upsert({
      where: { purpose_accrualMonth: { purpose, accrualMonth } },
      create: {
        id: randomUUID(),
        purpose,
        accrualMonth,
        model: charge.model,
        inputTokens: charge.inputTokens,
        costMicrocents: BigInt(charge.costMicrocents),
        createdAt: now,
        updatedAt: now,
      },
      update: {
        model: charge.model,
        inputTokens: { increment: charge.inputTokens },
        costMicrocents: { increment: BigInt(charge.costMicrocents) },
        updatedAt: now,
      },
      select: { id: true },
    });
  }

  private retrievalAccrualMonth(reservedAt: Date) {
    return new Date(Date.UTC(reservedAt.getUTCFullYear(), reservedAt.getUTCMonth(), 1));
  }

  private retrievalConflictTarget(grant: AgentRetrievalGrant) {
    return grant.userId === null
      ? Prisma.sql`("companyId", "periodStart", "periodEnd", "purpose", "accrualMonth") WHERE "userId" IS NULL`
      : Prisma.sql`("companyId", "userId", "periodStart", "periodEnd", "purpose", "accrualMonth")`;
  }

  @BypassTenantGuard
  async reserveRetrievalUsageUnscoped(args: {
    grant: AgentRetrievalGrant;
    reservedMicrocents: number;
    model: string;
    now: Date;
  }): Promise<string | null> {
    const { grant, reservedMicrocents, now } = args;
    if (!Number.isSafeInteger(reservedMicrocents) || reservedMicrocents < 1)
      throw new Error("Retrieval credit reservation is invalid.");

    return this.withCompanyTransaction(grant.companyId, async () => {
      await this.releaseStaleRetrievalReservations({
        companyId: grant.companyId,
        reservedBefore: new Date(now.getTime() - AGENT_RETRIEVAL_RESERVATION_TTL_MS),
        now,
      });
      const pool = await this.getWorkspaceCreditPoolUnscoped(grant.companyId, now);
      if (
        !pool?.usable ||
        pool.periodStart.getTime() !== grant.periodStart.getTime() ||
        pool.periodEnd.getTime() !== grant.periodEnd.getTime() ||
        pool.usedMicrocents + reservedMicrocents > pool.limitMicrocents
      )
        return null;

      if (grant.userId !== null) {
        const memberLimitMicrocents = pool.memberLimitMicrocents[grant.userId] ?? 0;
        const own = await this.prisma.agentUsageEvent.findMany({
          where: {
            companyId: grant.companyId,
            userId: grant.userId,
            periodStart: grant.periodStart,
            periodEnd: grant.periodEnd,
            state: { in: ["reserved", "settled", "retained"] },
          },
          select: committedUsageSelect,
        });
        const share = workspaceIndexingShareMicrocents({
          unassignedMicrocents: pool.unassignedMicrocents,
          memberLimitMicrocents,
          poolLimitMicrocents: pool.limitMicrocents,
        });
        if (sumCommittedAgentMicrocents(own) + share + reservedMicrocents > memberLimitMicrocents) return null;
      }

      if (
        !(await this.admitsHostedAiGlobalSpend({
          now,
          additionalReservedMicrocents: reservedMicrocents,
        }))
      )
        return null;

      const reservation = await this.prisma.agentUsageEvent.create({
        data: {
          companyId: grant.companyId,
          userId: grant.userId,
          state: "reserved",
          model: args.model,
          costSource: "estimated",
          reservedMicrocents,
          chargedMicrocents: 0,
          planSnapshot: grant.planSnapshot,
          subscriptionStatusSnapshot: grant.subscriptionStatusSnapshot,
          allowanceMicrocentsSnapshot: grant.allowanceMicrocentsSnapshot,
          periodStart: grant.periodStart,
          periodEnd: grant.periodEnd,
          providerStartedAt: now,
          purpose: grant.purpose,
          createdAt: now,
        },
        select: { id: true },
      });
      return reservation.id;
    });
  }

  @BypassTenantGuard
  async settleRetrievalUsageUnscoped(args: {
    grant: AgentRetrievalGrant;
    reservationId: string;
    reservedMicrocents: number;
    reservedAt: Date;
    charge: AgentRetrievalCharge | null;
    payer: AgentRetrievalPayer;
    now: Date;
  }): Promise<void> {
    const { grant, charge, now } = args;
    await runInTransaction(
      async () => {
        const held = await this.prisma.agentUsageEvent.deleteMany({
          where: {
            id: args.reservationId,
            companyId: grant.companyId,
            userId: grant.userId,
            purpose: grant.purpose,
            state: "reserved",
            reservedMicrocents: args.reservedMicrocents,
          },
        });
        if (held.count !== 1) throw new Error("Retrieval credit reservation could not be settled.");
        if (!charge) return;
        if (args.payer === "platform") {
          await this.accruePlatformUsageUnscoped({
            purpose: AGENT_RETRIEVAL_PLATFORM_PURPOSE,
            charge,
            now,
          });
          return;
        }

        const chargedMicrocents = Math.min(charge.costMicrocents, args.reservedMicrocents);
        await this.prisma.$executeRaw`
        INSERT INTO "AgentUsageEvent" (
          "id", "companyId", "userId", "state", "model", "inputTokens", "costMicrocents", "costSource",
          "reservedMicrocents", "chargedMicrocents", "planSnapshot",
          "subscriptionStatusSnapshot", "allowanceMicrocentsSnapshot", "periodStart",
          "periodEnd", "providerStartedAt", "settledAt", "purpose", "accrualMonth", "createdAt"
        ) VALUES (
          ${randomUUID()}, ${grant.companyId}, ${grant.userId}, 'settled', ${charge.model}, ${charge.inputTokens},
          ${charge.costMicrocents}, ${charge.costSource}::"AgentUsageCostSource", ${chargedMicrocents},
          ${chargedMicrocents}, ${grant.planSnapshot}::"SubscriptionPlan", ${grant.subscriptionStatusSnapshot}::"SubscriptionStatus",
          ${grant.allowanceMicrocentsSnapshot},
          ${grant.periodStart}, ${grant.periodEnd}, ${args.reservedAt}, ${now}, ${grant.purpose}::"AgentUsagePurpose",
          ${this.retrievalAccrualMonth(args.reservedAt)}, ${now}
        )
        ON CONFLICT ${this.retrievalConflictTarget(grant)} DO UPDATE SET
          "model" = EXCLUDED."model",
          "inputTokens" = "AgentUsageEvent"."inputTokens" + EXCLUDED."inputTokens",
          "costMicrocents" = "AgentUsageEvent"."costMicrocents" + EXCLUDED."costMicrocents",
          "reservedMicrocents" = "AgentUsageEvent"."reservedMicrocents" + EXCLUDED."reservedMicrocents",
          "chargedMicrocents" = "AgentUsageEvent"."chargedMicrocents" + EXCLUDED."chargedMicrocents",
          "costSource" = CASE
            WHEN "AgentUsageEvent"."costSource" = 'estimated' OR EXCLUDED."costSource" = 'estimated'
              THEN 'estimated'::"AgentUsageCostSource"
            ELSE 'measured'::"AgentUsageCostSource"
          END,
          "settledAt" = EXCLUDED."settledAt"
      `;
      },
      { companyId: grant.companyId, lockCompany: false },
    );
  }

  @BypassTenantGuard
  @Transaction
  async releaseStaleRetrievalReservationsUnscoped(args: { companyId?: string; reservedBefore: Date; now: Date }) {
    return this.releaseStaleRetrievalReservations(args);
  }

  private async releaseStaleRetrievalReservations(args: { companyId?: string; reservedBefore: Date; now: Date }) {
    await this.prisma
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('customermates:hosted-ai-global-admission', 0))`;
    const released = await this.prisma.$queryRaw<
      Array<{
        model: string | null;
        reservedMicrocents: bigint;
        providerStartedAt: Date | null;
        createdAt: Date;
      }>
    >`
      UPDATE "AgentUsageEvent" SET "state" = 'released', "chargedMicrocents" = 0,
        "settledAt" = ${args.now}
      WHERE "purpose" IN ('wikiRetrieval', 'wikiIndexing', 'fileIndexing', 'wikiSynthesis', 'calculationDraft', 'commandResolve', 'automationCompose')
        AND "state" = 'reserved'
        AND "createdAt" < ${args.reservedBefore}
        AND (${args.companyId ?? null}::text IS NULL OR "companyId" = ${args.companyId ?? null}::text)
      RETURNING "model", "reservedMicrocents", "providerStartedAt", "createdAt"
    `;
    for (const reservation of released) {
      if (!reservation.providerStartedAt) continue;
      await this.accruePlatformUsageUnscoped({
        purpose: AGENT_RETRIEVAL_PLATFORM_PURPOSE,
        charge: {
          model: reservation.model ?? "unknown",
          inputTokens: 0,
          costMicrocents: agentMicrocentsFromStorage(reservation.reservedMicrocents, "Retrieval AI reservation"),
          costSource: "estimated",
        },
        now: reservation.createdAt,
      });
    }
    return released.length;
  }

  private async currentTurnCreditState(companyId: string, userId: string, now: Date) {
    const user = await this.findUserForUsageUnscoped(userId);
    if (!user || user.companyId !== companyId || user.status !== Status.active || !user.subscription)
      throw new Error("Agent credit seat is unavailable.");

    const entitlement = await this.resolveCurrentAgentCreditEntitlement(user, now);
    if (!entitlement) throw new Error("Agent credit entitlement is unavailable.");

    const existing = await this.prisma.agentUsageEvent.findMany({
      where: {
        companyId,
        userId,
        periodStart: entitlement.start,
        periodEnd: entitlement.resetAt,
        state: { in: ["reserved", "settled", "retained"] },
      },
      select: committedUsageSelect,
    });
    return {
      user,
      entitlement,
      ownCommittedMicrocents: sumCommittedAgentMicrocents(existing),
    };
  }

  @BypassTenantGuard
  async reserveUsageEventUnscoped(
    event: {
      id: string;
      companyId: string;
      userId: string;
      sessionId: string;
      reservedMicrocents: number;
      planSnapshot: SubscriptionPlan;
      subscriptionStatusSnapshot: SubscriptionStatus;
      allowanceMicrocentsSnapshot: number;
      periodStart: Date;
      periodEnd: Date;
    },
    creditState?: AgentTurnCreditState,
  ) {
    const outcome = await this.reserveUsageEvent(event, creditState);
    if (outcome === "allowance") throw new Error("Agent credit reservation exceeds the current allowance.");
    return outcome === "reserved";
  }

  @BypassTenantGuard
  reserveAgentJobUsageEventUnscoped(event: AgentUsageReservationEvent): Promise<AgentUsageReservationOutcome> {
    return this.reserveUsageEvent(event);
  }

  private async reserveUsageEvent(
    event: AgentUsageReservationEvent,
    creditState?: AgentTurnCreditState,
  ): Promise<AgentUsageReservationOutcome> {
    if (!Number.isSafeInteger(event.reservedMicrocents) || event.reservedMicrocents < 1)
      throw new Error("Agent credit reservation is invalid.");

    return this.withCompanyTransaction(event.companyId, async (): Promise<AgentUsageReservationOutcome> => {
      const reservedAt = new Date();
      const preloaded =
        creditState && creditState.readIn !== null && creditState.readIn === getTransactionClient()
          ? creditState
          : null;
      const {
        user,
        entitlement,
        ownCommittedMicrocents: used,
      } = preloaded ?? (await this.currentTurnCreditState(event.companyId, event.userId, reservedAt));
      if (user.companyId !== event.companyId || user.status !== Status.active || !user.subscription)
        throw new Error("Agent credit seat is unavailable.");
      if (entitlement.blockedReason) throw new Error(`Agent credits are blocked: ${entitlement.blockedReason}.`);

      if (
        used + event.reservedMicrocents > entitlement.limitMicrocents ||
        !(await this.admitsMemberCreditCommitment({
          companyId: event.companyId,
          userId: event.userId,
          memberLimitMicrocents: entitlement.limitMicrocents,
          ownCommittedMicrocents: used,
          replacedMicrocents: 0,
          requiredMicrocents: event.reservedMicrocents,
          periodStart: entitlement.start,
          periodEnd: entitlement.resetAt,
          now: reservedAt,
          ...(preloaded ? { pool: preloaded.pool } : {}),
        }))
      )
        return "allowance";

      if (
        !(await this.admitsHostedAiGlobalSpend({
          now: reservedAt,
          additionalReservedMicrocents: event.reservedMicrocents,
        }))
      )
        return "unavailable";

      await this.prisma.agentUsageEvent.create({
        data: {
          ...event,
          planSnapshot: entitlement.plan,
          subscriptionStatusSnapshot: user.subscription.status,
          allowanceMicrocentsSnapshot: entitlement.limitMicrocents,
          periodStart: entitlement.start,
          periodEnd: entitlement.resetAt,
          state: "reserved",
          chargedMicrocents: 0,
          policyBreach: false,
        },
      });

      return "reserved";
    });
  }

  @BypassTenantGuard
  async extendUsageReservationUnscoped(args: {
    turnRequestId: string;
    companyId: string;
    userId: string;
    requiredMicrocents: number;
  }): Promise<AgentUsageReservationExtension> {
    if (!Number.isSafeInteger(args.requiredMicrocents) || args.requiredMicrocents < 1)
      throw new Error("Agent credit reservation extension is invalid.");

    return this.withCompanyTransaction(args.companyId, async () => {
      const reservation = await this.prisma.agentUsageEvent.findFirst({
        where: {
          turnRequestId: args.turnRequestId,
          companyId: args.companyId,
          userId: args.userId,
          state: "reserved",
        },
        select: {
          id: true,
          reservedMicrocents: true,
          periodStart: true,
          periodEnd: true,
          turnRequest: {
            select: {
              conversation: {
                select: {
                  creditCeilingMicrocents: true,
                  routineRuns: {
                    where: { turnRequestId: args.turnRequestId },
                    select: { id: true },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      });
      if (!reservation) return { disposition: "turn_error" };
      if (!reservation.turnRequest) return { disposition: "turn_error" };
      const conversation = reservation.turnRequest.conversation;
      const ceilingMicrocents =
        conversation.routineRuns.length > 0
          ? conversation.creditCeilingMicrocents === null
            ? null
            : agentMicrocentsFromStorage(conversation.creditCeilingMicrocents, "Routine run credit ceiling")
          : null;
      return this.extendReservedUsage(reservation, ceilingMicrocents, args);
    });
  }

  @BypassTenantGuard
  async extendAgentJobUsageReservationUnscoped(args: {
    id: string;
    companyId: string;
    userId: string;
    requiredMicrocents: number;
    ceilingMicrocents: number;
  }): Promise<AgentUsageReservationExtension> {
    if (!Number.isSafeInteger(args.requiredMicrocents) || args.requiredMicrocents < 1)
      throw new Error("Agent credit reservation extension is invalid.");
    if (!Number.isSafeInteger(args.ceilingMicrocents) || args.ceilingMicrocents < 1)
      throw new Error("Agent job credit ceiling is invalid.");

    return this.withCompanyTransaction(args.companyId, async () => {
      const reservation = await this.findReservedAgentJobUsage(args);
      if (!reservation) return { disposition: "turn_error" };
      return this.extendReservedUsage(reservation, args.ceilingMicrocents, args);
    });
  }

  private findReservedAgentJobUsage(args: { id: string; companyId: string; userId: string }) {
    if (!args.id.startsWith(AGENT_JOB_USAGE_SESSION_PREFIX)) return Promise.resolve(null);
    return this.prisma.agentUsageEvent.findFirst({
      where: {
        id: args.id,
        companyId: args.companyId,
        userId: args.userId,
        state: "reserved",
        purpose: "turn",
        turnRequestId: null,
      },
      select: {
        id: true,
        reservedMicrocents: true,
        periodStart: true,
        periodEnd: true,
        providerStartedAt: true,
      },
    });
  }

  private async extendReservedUsage(
    reservation: { id: string; reservedMicrocents: bigint; periodStart: Date; periodEnd: Date },
    ceilingMicrocents: number | null,
    args: { companyId: string; userId: string; requiredMicrocents: number },
  ): Promise<AgentUsageReservationExtension> {
    const reservedMicrocents = agentMicrocentsFromStorage(reservation.reservedMicrocents, "Agent usage reservation");
    if (
      ceilingMicrocents !== null &&
      (reservedMicrocents > ceilingMicrocents || args.requiredMicrocents > ceilingMicrocents)
    )
      return { disposition: "run_credit_limit", ceilingMicrocents };
    if (reservedMicrocents >= args.requiredMicrocents) {
      return {
        disposition: "extended",
        reservedMicrocents,
      };
    }

    const now = new Date();
    const user = await this.findUserForUsageUnscoped(args.userId);
    if (!user || user.companyId !== args.companyId || user.status !== Status.active || !user.subscription)
      return { disposition: "hosted_ai_unavailable" };
    const entitlement = await this.resolveCurrentAgentCreditEntitlement(user, now);
    if (
      !entitlement ||
      entitlement.blockedReason ||
      entitlement.start.getTime() !== reservation.periodStart.getTime() ||
      entitlement.resetAt.getTime() !== reservation.periodEnd.getTime()
    )
      return { disposition: "hosted_ai_unavailable" };

    const others = await this.prisma.agentUsageEvent.findMany({
      where: {
        companyId: args.companyId,
        userId: args.userId,
        periodStart: reservation.periodStart,
        periodEnd: reservation.periodEnd,
        state: { in: ["reserved", "settled", "retained"] },
        id: { not: reservation.id },
      },
      select: committedUsageSelect,
    });
    const committedElsewhere = sumCommittedAgentMicrocents(others);
    if (
      committedElsewhere + args.requiredMicrocents > entitlement.limitMicrocents ||
      !(await this.admitsMemberCreditCommitment({
        companyId: args.companyId,
        userId: args.userId,
        memberLimitMicrocents: entitlement.limitMicrocents,
        ownCommittedMicrocents: committedElsewhere,
        replacedMicrocents: reservedMicrocents,
        requiredMicrocents: args.requiredMicrocents,
        periodStart: reservation.periodStart,
        periodEnd: reservation.periodEnd,
        now,
      }))
    )
      return { disposition: "credit_limit" };

    if (
      !(await this.admitsHostedAiGlobalSpend({
        now,
        excludeReservationId: reservation.id,
        additionalReservedMicrocents: args.requiredMicrocents,
      }))
    )
      return { disposition: "hosted_ai_unavailable" };

    const extended = await this.prisma.agentUsageEvent.updateMany({
      where: {
        id: reservation.id,
        companyId: args.companyId,
        state: "reserved",
      },
      data: {
        reservedMicrocents: args.requiredMicrocents,
        allowanceMicrocentsSnapshot: entitlement.limitMicrocents,
        planSnapshot: entitlement.plan,
        subscriptionStatusSnapshot: user.subscription.status,
      },
    });
    return extended.count === 1
      ? {
          disposition: "extended",
          reservedMicrocents: args.requiredMicrocents,
        }
      : { disposition: "turn_error" };
  }

  @BypassTenantGuard
  async admitAgentJobProviderRoundUnscoped(args: {
    id: string;
    companyId: string;
    userId: string;
    now: Date;
  }): Promise<boolean> {
    return this.withCompanyTransaction(args.companyId, async () => {
      const reservation = await this.findReservedAgentJobUsage(args);
      if (!reservation) return false;
      if (!(await this.admitsNextProviderRound(reservation, args))) return false;
      if (reservation.providerStartedAt) return true;
      const started = await this.prisma.agentUsageEvent.updateMany({
        where: {
          id: reservation.id,
          companyId: args.companyId,
          userId: args.userId,
          state: "reserved",
          providerStartedAt: null,
        },
        data: { providerStartedAt: args.now },
      });
      return started.count === 1;
    });
  }

  @BypassTenantGuard
  async findAbandonedAgentJobUsageUnscoped(args: {
    reservedBefore: Date;
    limit: number;
  }): Promise<Array<{ id: string; companyId: string; userId: string }>> {
    const reserved = await this.prisma.agentUsageEvent.findMany({
      where: {
        state: "reserved",
        purpose: "turn",
        turnRequestId: null,
        userId: { not: null },
        id: { startsWith: AGENT_JOB_USAGE_SESSION_PREFIX },
      },
      select: { id: true, companyId: true, userId: true, createdAt: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: args.limit,
    });
    const recent = reserved.filter((usage) => usage.createdAt >= args.reservedBefore);
    const jobIds = [...new Set(recent.map((usage) => usage.id.split(":")[1]).filter(Boolean))];
    const jobs = jobIds.length
      ? await this.prisma.agentJob.findMany({
          where: { id: { in: jobIds }, status: { in: ["queued", "claimed", "running"] } },
          select: { id: true, companyId: true, attempts: true },
        })
      : [];
    const live = new Set(jobs.map((job) => `${job.companyId}:${agentJobUsageSessionId(job.id, job.attempts)}`));
    return reserved.flatMap((usage) => {
      if (usage.userId === null) return [];
      const abandoned = usage.createdAt < args.reservedBefore || !live.has(`${usage.companyId}:${usage.id}`);
      return abandoned ? [{ id: usage.id, companyId: usage.companyId, userId: usage.userId }] : [];
    });
  }

  @BypassTenantGuard
  async closeInterruptedAgentJobUsageUnscoped(args: {
    id: string;
    companyId: string;
    userId: string;
    model: string;
    now: Date;
  }): Promise<"retained" | "released" | "none"> {
    return this.withCompanyTransaction(args.companyId, async () => {
      const reservation = await this.findReservedAgentJobUsage(args);
      if (!reservation) return "none";
      const where = { id: reservation.id, companyId: args.companyId, userId: args.userId, state: "reserved" as const };
      if (!reservation.providerStartedAt) {
        const released = await this.prisma.agentUsageEvent.updateMany({
          where: { ...where, providerStartedAt: null },
          data: { state: "released", chargedMicrocents: 0, settledAt: args.now },
        });
        return released.count === 1 ? "released" : "none";
      }
      const retainedMicrocents = agentMicrocentsFromStorage(
        reservation.reservedMicrocents,
        "Interrupted agent job usage reservation",
      );
      const retained = await this.prisma.agentUsageEvent.updateMany({
        where,
        data: {
          state: "retained",
          model: args.model,
          costMicrocents: 0,
          costSource: "estimated",
          reservedMicrocents: retainedMicrocents,
          chargedMicrocents: retainedMicrocents,
          settledAt: args.now,
        },
      });
      return retained.count === 1 ? "retained" : "none";
    });
  }

  @BypassTenantGuard
  async releaseUsageReservationUnscoped(args: { id: string; companyId: string; userId: string; releasedAt: Date }) {
    const { releasedAt, ...where } = args;
    await this.prisma.agentUsageEvent.updateMany({
      where: { ...where, state: "reserved" },
      data: {
        state: "released",
        chargedMicrocents: 0,
        settledAt: releasedAt,
      },
    });
  }

  @BypassTenantGuard
  async settleUsageReservationUnscoped(args: {
    id: string;
    companyId: string;
    userId: string;
    settlement: AgentUsageSettlement;
    settledAt: Date;
  }): Promise<boolean> {
    const { settlement } = args;
    const counts = [
      settlement.inputTokens,
      settlement.outputTokens,
      settlement.cacheReadTokens,
      settlement.cacheWriteTokens,
      settlement.costMicrocents,
      settlement.chargedMicrocents,
    ];
    if (
      counts.some((count) => !Number.isSafeInteger(count) || count < 0) ||
      !Number.isSafeInteger(settlement.reservedMicrocents) ||
      settlement.reservedMicrocents < 1 ||
      settlement.chargedMicrocents > settlement.reservedMicrocents ||
      settlement.state !== "settled" ||
      !settlement.model
    )
      throw new Error("Agent usage settlement is invalid.");

    const settled = await this.prisma.agentUsageEvent.updateMany({
      where: {
        id: args.id,
        companyId: args.companyId,
        userId: args.userId,
        state: "reserved",
        reservedMicrocents: settlement.reservedMicrocents,
      },
      data: {
        state: settlement.state,
        model: settlement.model,
        inputTokens: settlement.inputTokens,
        outputTokens: settlement.outputTokens,
        cacheReadTokens: settlement.cacheReadTokens,
        cacheWriteTokens: settlement.cacheWriteTokens,
        costMicrocents: settlement.costMicrocents,
        costSource: settlement.costSource,
        chargedMicrocents: settlement.chargedMicrocents,
        policyBreach: settlement.policyBreach,
        providerStartedAt: args.settledAt,
        settledAt: args.settledAt,
      },
    });
    return settled.count === 1;
  }
}
