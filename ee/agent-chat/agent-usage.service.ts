import type { AgentUsageRepo, AgentUsageReservationExtension, AgentUsageReservationOutcome } from "./agent-usage.repo";
import type { AgentUsageSettlement } from "./agent-usage-settlement";
import { z } from "zod";

import { Status, SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

import { env } from "@/env";
import type { Data } from "@/core/validation/validation.utils";
import { getTransactionClient } from "@/core/decorators/transaction-context";

import {
  AGENT_RETRIEVAL_RESERVATION_TTL_MS,
  type AgentCreditEntitlement,
  agentMicrocentsToCredits,
  agentUsageMultiplier,
  hostedAdvancedChatEntitled,
  memberCreditHeadroomMicrocents,
  resolveAgentCreditEntitlement,
  workspaceIndexingShareMicrocents,
} from "./agent-credit-policy";
import { agentRoundWorstCaseMicrocents, resolveAgentTurnBudget, type AgentTurnBudget } from "./agent-budget-policy";
import type { AgentModelEntry } from "./model-catalog";

export type AgentRetrievalPayer = "grant" | "platform";

export type AgentWorkspaceCreditPool = {
  plan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  periodStart: Date;
  periodEnd: Date;
  limitMicrocents: number;
  usedMicrocents: number;
  unassignedMicrocents: number;
  memberLimitMicrocents: Record<string, number>;
  usable: boolean;
};

type AgentRetrievalRefusal = "credits" | "unavailable";

type AgentRetrievalReservation = {
  id: string;
  grant: AgentRetrievalGrant;
  reservedMicrocents: number;
  reservedAt: Date;
};

export type WorkspaceIndexingPurpose = "wikiIndexing" | "fileIndexing";

export type AgentRetrievalGrant = {
  purpose:
    | "wikiRetrieval"
    | WorkspaceIndexingPurpose
    | "wikiSynthesis"
    | "calculationDraft"
    | "commandResolve"
    | "automationCompose";
  companyId: string;
  userId: string | null;
  planSnapshot: SubscriptionPlan;
  subscriptionStatusSnapshot: SubscriptionStatus;
  allowanceMicrocentsSnapshot: number;
  periodStart: Date;
  periodEnd: Date;
};

export type PlatformRetrievalPurpose = "docsIndexing" | "commandCatalogIndexing";
export type PlatformWorkspacePurpose = "workspaceSetup" | "workspaceSetupBuild" | "wikiReindex";
export type WorkspacePlatformReservation = { status: "reserved"; id: string } | { status: "cap" | "unavailable" };

export type AgentRetrievalCharge = {
  model: string;
  inputTokens: number;
  costMicrocents: number;
  costSource: "measured" | "estimated";
};

const AgentUsageBlockedReasonSchema = z.enum([
  "self_hosted",
  "subscription_unavailable",
  "credits_exhausted",
  "configuration_unavailable",
]);

export const AgentUsageSummarySchema = z.object({
  creditsUsed: z.number(),
  creditsRemaining: z.number(),
  creditsLimit: z.number(),
  usedPct: z.number(),
  plan: z.enum(SubscriptionPlan).nullable(),
  periodStart: z.date(),
  resetAt: z.date(),
  recentTurnCredits: z.number().nullable(),
  usageMultiplier: z.number().nullable(),
  blockedReason: AgentUsageBlockedReasonSchema.nullable(),
});

type AgentUsageSummary = Data<typeof AgentUsageSummarySchema>;

export const AgentUsageViewSchema = z.object({
  hasAllowance: z.boolean(),
  usedPct: z.number(),
  multiplier: z.number().nullable(),
  plan: z.enum(SubscriptionPlan).nullable(),
  resetAt: z.date(),
  recentTurnPct: z.number().nullable(),
  blockedReason: AgentUsageBlockedReasonSchema.nullable(),
});

export type AgentUsageView = Data<typeof AgentUsageViewSchema>;

function allowanceSharePct(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  const pct = Math.min(100, (part / whole) * 100);
  return Math.max(0.01, Math.round(pct * 100) / 100);
}

export function toAgentUsageView(summary: AgentUsageSummary): AgentUsageView {
  const hasAllowance = summary.creditsLimit > 0;
  return {
    hasAllowance,
    usedPct: allowanceSharePct(summary.creditsUsed, summary.creditsLimit),
    multiplier: summary.usageMultiplier,
    plan: summary.plan,
    resetAt: summary.resetAt,
    recentTurnPct:
      summary.recentTurnCredits === null || !hasAllowance
        ? null
        : allowanceSharePct(summary.recentTurnCredits, summary.creditsLimit),
    blockedReason: summary.blockedReason,
  };
}

type AgentTurnCreditReservation = {
  reservedMicrocents: number;
  planSnapshot: SubscriptionPlan;
  subscriptionStatusSnapshot: SubscriptionStatus;
  allowanceMicrocentsSnapshot: number;
  periodStart: Date;
  periodEnd: Date;
  budget: AgentTurnBudget;
  standardByUsage?: boolean;
};

type AgentUsageUser = NonNullable<Awaited<ReturnType<AgentUsageRepo["findUserForUsageUnscoped"]>>>;

export type AgentTurnCreditState = {
  readIn: unknown;
  user: AgentUsageUser;
  entitlement: AgentCreditEntitlement;
  ownCommittedMicrocents: number;
  pool: AgentWorkspaceCreditPool | null;
};

type ResolvedUsageState = {
  user: AgentUsageUser;
  summary: AgentUsageSummary;
  remainingMicrocents: number;
  limitMicrocents: number;
  creditState: AgentTurnCreditState | null;
};

function usagePct(used: number, limit: number) {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

function isWorkspaceIndexing(purpose: AgentRetrievalGrant["purpose"]) {
  return purpose === "wikiIndexing" || purpose === "fileIndexing";
}

function assertMicrocentCount(value: number, description: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${description} is invalid.`);
}

export class AgentUsageService {
  constructor(private repo: AgentUsageRepo) {}

  private async resolveUsageState(userId: string, now: Date): Promise<ResolvedUsageState> {
    const user = await this.repo.findUserForUsageUnscoped(userId);
    if (!user) throw new Error("User not found for agent usage.");

    const subscription = user.subscription;
    if (!subscription) {
      const period = resolveAgentCreditEntitlement({
        appMode: env.APP_MODE,
        plan: SubscriptionPlan.starter,
        status: SubscriptionStatus.cancelled,
        trialEndDate: null,
        creditAnchorAt: user.createdAt,
        enterpriseCreditsPerUser: null,
        activeSeatAt: user.agentCreditActivatedAt,
        now,
      });
      return {
        user,
        remainingMicrocents: 0,
        limitMicrocents: 0,
        creditState: null,
        summary: {
          creditsUsed: 0,
          creditsRemaining: 0,
          creditsLimit: 0,
          usedPct: 0,
          plan: null,
          periodStart: period.start,
          resetAt: period.resetAt,
          recentTurnCredits: null,
          usageMultiplier: null,
          blockedReason: "subscription_unavailable",
        },
      };
    }
    const entitlementInput = {
      appMode: env.APP_MODE,
      plan: subscription.plan,
      status: subscription.status,
      trialEndDate: subscription.trialEndDate,
      currentPeriodEnd: subscription.currentPeriodEnd,
      creditAnchorAt: subscription.agentCreditAnchorAt ?? subscription.createdAt,
      enterpriseCreditsPerUser: subscription.enterpriseAgentCreditsPerUser,
      activeSeatAt: user.agentCreditActivatedAt,
      now,
    } as const;
    const baseEntitlement = resolveAgentCreditEntitlement(entitlementInput);
    const [usage, adjustmentMicrocents, pool] = await Promise.all([
      this.repo.getUserCreditUsageUnscoped(user.companyId, userId, baseEntitlement.start, baseEntitlement.resetAt),
      this.repo.getUserCreditAdjustmentUnscoped(user.companyId, userId, baseEntitlement.start, baseEntitlement.resetAt),
      this.repo.getWorkspaceCreditPoolUnscoped(user.companyId, now),
    ]);
    const entitlement = resolveAgentCreditEntitlement({
      ...entitlementInput,
      adjustmentMicrocents,
    });
    assertMicrocentCount(usage.usedMicrocents, "Stored AI credit usage");
    if (usage.recentTurnMicrocents !== null) assertMicrocentCount(usage.recentTurnMicrocents, "Recent AI turn usage");

    const activeSeat = user.status === Status.active;
    const limitMicrocents = activeSeat ? entitlement.limitMicrocents : 0;
    const samePeriod =
      pool !== null &&
      pool.periodStart.getTime() === entitlement.start.getTime() &&
      pool.periodEnd.getTime() === entitlement.resetAt.getTime();
    const indexingShareMicrocents = samePeriod
      ? workspaceIndexingShareMicrocents({
          unassignedMicrocents: pool.unassignedMicrocents,
          memberLimitMicrocents: limitMicrocents,
          poolLimitMicrocents: pool.limitMicrocents,
        })
      : 0;
    const usedMicrocents = usage.usedMicrocents + indexingShareMicrocents;
    const remainingMicrocents = memberCreditHeadroomMicrocents({
      memberLimitMicrocents: limitMicrocents,
      memberUsedMicrocents: usedMicrocents,
      poolLimitMicrocents: samePeriod ? pool.limitMicrocents : limitMicrocents,
      poolUsedMicrocents: samePeriod ? pool.usedMicrocents : usedMicrocents,
    });
    const publicEntitlementBlock =
      entitlement.blockedReason === "enterprise_allowance_missing"
        ? ("configuration_unavailable" as const)
        : entitlement.blockedReason;
    const blockedReason = activeSeat
      ? (publicEntitlementBlock ?? (remainingMicrocents === 0 ? ("credits_exhausted" as const) : null))
      : ("subscription_unavailable" as const);

    return {
      user,
      remainingMicrocents,
      limitMicrocents,
      creditState: {
        readIn: getTransactionClient() ?? null,
        user,
        entitlement,
        ownCommittedMicrocents: usage.usedMicrocents,
        pool,
      },
      summary: {
        creditsUsed: agentMicrocentsToCredits(usedMicrocents),
        creditsRemaining: agentMicrocentsToCredits(remainingMicrocents),
        creditsLimit: agentMicrocentsToCredits(limitMicrocents),
        usedPct: usagePct(usedMicrocents, limitMicrocents),
        plan: entitlement.plan,
        periodStart: entitlement.start,
        resetAt: entitlement.resetAt,
        recentTurnCredits:
          usage.recentTurnMicrocents === null ? null : agentMicrocentsToCredits(usage.recentTurnMicrocents),
        usageMultiplier: agentUsageMultiplier(entitlementInput),
        blockedReason,
      },
    };
  }

  async getUsageSummary(userId: string, now = new Date()): Promise<AgentUsageSummary> {
    return (await this.resolveUsageState(userId, now)).summary;
  }

  async prepareTurn(
    userId: string,
    now: Date,
    options: {
      model: AgentModelEntry;
      advancedModel?: AgentModelEntry | null;
      requiredContextBytes?: number;
      creditCeilingMicrocents?: number | null;
      webSearchReserveMicrocents?: number;
    },
  ): Promise<{
    summary: AgentUsageSummary;
    reservation: AgentTurnCreditReservation | null;
    creditState?: AgentTurnCreditState;
  }> {
    const state = await this.resolveUsageState(userId, now);
    if (state.summary.blockedReason) return { summary: state.summary, reservation: null };
    if (!state.user.subscription || !state.summary.plan) {
      return {
        summary: {
          ...state.summary,
          blockedReason: "configuration_unavailable",
        },
        reservation: null,
      };
    }

    const availableMicrocents =
      options.creditCeilingMicrocents != null
        ? Math.min(state.remainingMicrocents, options.creditCeilingMicrocents)
        : state.remainingMicrocents;
    const advancedModel =
      options.advancedModel &&
      hostedAdvancedChatEntitled({
        appMode: env.APP_MODE,
        plan: state.user.subscription.plan,
        status: state.user.subscription.status,
        trialEndDate: state.user.subscription.trialEndDate,
        currentPeriodEnd: state.user.subscription.currentPeriodEnd,
        now,
      })
        ? options.advancedModel
        : null;
    const advancedBudget = advancedModel
      ? resolveAgentTurnBudget({
          model: advancedModel,
          availableMicrocents,
          requiredContextBytes: options.requiredContextBytes,
          webSearchReserveMicrocents: options.webSearchReserveMicrocents,
          requireFullReservation: true,
        })
      : null;
    const budget =
      advancedBudget ??
      resolveAgentTurnBudget({
        model: options.model,
        availableMicrocents,
        requiredContextBytes: options.requiredContextBytes,
        webSearchReserveMicrocents: options.webSearchReserveMicrocents,
      });
    if (!budget) {
      return {
        summary: {
          ...state.summary,
          blockedReason:
            availableMicrocents < agentRoundWorstCaseMicrocents(options.model)
              ? "credits_exhausted"
              : "configuration_unavailable",
        },
        reservation: null,
      };
    }

    return {
      summary: state.summary,
      reservation: {
        reservedMicrocents: budget.reservedMicrocents,
        planSnapshot: state.summary.plan,
        subscriptionStatusSnapshot: state.user.subscription.status,
        allowanceMicrocentsSnapshot: state.limitMicrocents,
        periodStart: state.summary.periodStart,
        periodEnd: state.summary.resetAt,
        budget,
        standardByUsage: advancedModel !== null && advancedBudget === null,
      },
      ...(state.creditState ? { creditState: state.creditState } : {}),
    };
  }

  async prepareRetrieval(
    userId: string,
    now = new Date(),
    purpose:
      | "wikiRetrieval"
      | "wikiSynthesis"
      | "calculationDraft"
      | "commandResolve"
      | "automationCompose" = "wikiRetrieval",
  ): Promise<AgentRetrievalGrant | null> {
    const state = await this.resolveUsageState(userId, now);
    if (state.summary.blockedReason || !state.user.subscription || !state.summary.plan) return null;
    if (!(await this.repo.admitsHostedAiRetrievalUnscoped(now))) return null;
    return {
      purpose,
      companyId: state.user.companyId,
      userId: state.user.id,
      planSnapshot: state.summary.plan,
      subscriptionStatusSnapshot: state.user.subscription.status,
      allowanceMicrocentsSnapshot: state.limitMicrocents,
      periodStart: state.summary.periodStart,
      periodEnd: state.summary.resetAt,
    };
  }

  async retrievalRefusal(
    userId: string,
    worstCaseMicrocents: number,
    now = new Date(),
  ): Promise<AgentRetrievalRefusal> {
    const state = await this.resolveUsageState(userId, now);
    if (state.summary.blockedReason === "credits_exhausted") return "credits";
    if (state.summary.blockedReason || !state.user.subscription || !state.summary.plan) return "unavailable";
    if (!(await this.repo.admitsHostedAiRetrievalUnscoped(now))) return "unavailable";
    return state.remainingMicrocents < Math.max(1, worstCaseMicrocents) ? "credits" : "unavailable";
  }

  async prepareWorkspaceIndexing(
    companyId: string,
    purpose: WorkspaceIndexingPurpose = "wikiIndexing",
    now = new Date(),
  ): Promise<AgentRetrievalGrant | null> {
    if (env.APP_MODE === "self-hosted") return null;
    const pool = await this.repo.getWorkspaceCreditPoolUnscoped(companyId, now);
    if (!pool?.usable) return null;
    assertMicrocentCount(pool.limitMicrocents, "Workspace AI credit allowance");
    assertMicrocentCount(pool.usedMicrocents, "Workspace AI credit usage");
    if (pool.usedMicrocents >= pool.limitMicrocents) return null;
    if (!(await this.repo.admitsHostedAiRetrievalUnscoped(now))) return null;
    return {
      purpose,
      companyId,
      userId: null,
      planSnapshot: pool.plan,
      subscriptionStatusSnapshot: pool.subscriptionStatus,
      allowanceMicrocentsSnapshot: pool.limitMicrocents,
      periodStart: pool.periodStart,
      periodEnd: pool.periodEnd,
    };
  }

  async admitsPlatformRetrieval(now = new Date()): Promise<boolean> {
    if (env.APP_MODE === "self-hosted") return false;
    return this.repo.admitsHostedAiRetrievalUnscoped(now);
  }

  async accruePlatformUsage(args: { purpose: PlatformRetrievalPurpose; charge: AgentRetrievalCharge; now?: Date }) {
    assertMicrocentCount(args.charge.costMicrocents, "Platform AI cost");
    assertMicrocentCount(args.charge.inputTokens, "Platform AI input tokens");
    if (args.charge.costMicrocents === 0 && args.charge.inputTokens === 0) return;
    await this.repo.accruePlatformUsageUnscoped({
      purpose: args.purpose,
      charge: args.charge,
      now: args.now ?? new Date(),
    });
  }

  async reservePlatformRetrieval(args: {
    purpose: PlatformRetrievalPurpose;
    model: string;
    worstCaseMicrocents: number;
    now?: Date;
  }): Promise<string | null> {
    assertMicrocentCount(args.worstCaseMicrocents, "Platform AI reservation");
    if (env.APP_MODE === "self-hosted" || env.APP_MODE === "demo") return null;
    return this.repo.reservePlatformUsageUnscoped({
      purpose: args.purpose,
      model: args.model,
      reservedMicrocents: Math.max(1, args.worstCaseMicrocents),
      now: args.now ?? new Date(),
    });
  }

  async reserveWorkspacePlatform(args: {
    companyId: string;
    purpose: PlatformWorkspacePurpose;
    model: string;
    worstCaseMicrocents: number;
    capMicrocents: number;
    now?: Date;
  }): Promise<WorkspacePlatformReservation> {
    assertMicrocentCount(args.worstCaseMicrocents, "Platform AI reservation");
    if (env.APP_MODE === "self-hosted" || env.APP_MODE === "demo") return { status: "unavailable" };
    return this.repo.reserveWorkspacePlatformUsageUnscoped({
      companyId: args.companyId,
      purpose: args.purpose,
      model: args.model,
      reservedMicrocents: Math.max(1, args.worstCaseMicrocents),
      capMicrocents: args.capMicrocents,
      now: args.now ?? new Date(),
    });
  }

  async workspacePlatformSpend(args: {
    companyId: string;
    purpose: PlatformWorkspacePurpose;
  }): Promise<{ usedMicrocents: number; heldMicrocents: number }> {
    return this.repo.getWorkspacePlatformSpendUnscoped(args);
  }

  async settlePlatformRetrieval(args: {
    reservationId: string;
    charge: AgentRetrievalCharge | null;
    now?: Date;
  }): Promise<void> {
    if (args.charge) {
      assertMicrocentCount(args.charge.costMicrocents, "Platform AI cost");
      assertMicrocentCount(args.charge.inputTokens, "Platform AI input tokens");
    }
    await this.repo.settlePlatformUsageUnscoped({
      ...args,
      now: args.now ?? new Date(),
    });
  }

  async reserveRetrieval(args: {
    grant: AgentRetrievalGrant;
    worstCaseMicrocents: number;
    model: string;
    now?: Date;
  }): Promise<AgentRetrievalReservation | null> {
    assertMicrocentCount(args.worstCaseMicrocents, "Retrieval reservation");
    if (isWorkspaceIndexing(args.grant.purpose) !== (args.grant.userId === null))
      throw new Error("Retrieval grant payer is invalid.");
    const reservedMicrocents = Math.max(1, args.worstCaseMicrocents);
    const reservedAt = args.now ?? new Date();
    const id = await this.repo.reserveRetrievalUsageUnscoped({
      grant: args.grant,
      reservedMicrocents,
      model: args.model,
      now: reservedAt,
    });
    return id ? { id, grant: args.grant, reservedMicrocents, reservedAt } : null;
  }

  async settleRetrieval(args: {
    reservation: AgentRetrievalReservation;
    charge: AgentRetrievalCharge | null;
    payer?: AgentRetrievalPayer;
    now?: Date;
  }) {
    if (args.charge) {
      assertMicrocentCount(args.charge.costMicrocents, "Retrieval cost");
      assertMicrocentCount(args.charge.inputTokens, "Retrieval input tokens");
    }
    await this.repo.settleRetrievalUsageUnscoped({
      grant: args.reservation.grant,
      reservationId: args.reservation.id,
      reservedMicrocents: args.reservation.reservedMicrocents,
      reservedAt: args.reservation.reservedAt,
      charge: args.charge,
      payer: args.payer ?? "grant",
      now: args.now ?? new Date(),
    });
  }

  async releaseStaleRetrievalReservations(now = new Date()): Promise<number> {
    return this.repo.releaseStaleRetrievalReservationsUnscoped({
      reservedBefore: new Date(now.getTime() - AGENT_RETRIEVAL_RESERVATION_TTL_MS),
      now,
    });
  }

  async settleStalePlatformReservations(now = new Date()): Promise<number> {
    return this.repo.settleStalePlatformReservationsUnscoped({
      reservedBefore: new Date(now.getTime() - AGENT_RETRIEVAL_RESERVATION_TTL_MS),
      now,
    });
  }

  async reserveUsage(args: {
    reservationId: string;
    companyId: string;
    userId: string;
    reservation: AgentTurnCreditReservation;
    creditState?: AgentTurnCreditState;
  }): Promise<boolean> {
    const event = {
      id: args.reservationId,
      companyId: args.companyId,
      userId: args.userId,
      sessionId: args.reservationId,
      reservedMicrocents: args.reservation.reservedMicrocents,
      planSnapshot: args.reservation.planSnapshot,
      subscriptionStatusSnapshot: args.reservation.subscriptionStatusSnapshot,
      allowanceMicrocentsSnapshot: args.reservation.allowanceMicrocentsSnapshot,
      periodStart: args.reservation.periodStart,
      periodEnd: args.reservation.periodEnd,
    };
    return args.creditState
      ? this.repo.reserveUsageEventUnscoped(event, args.creditState)
      : this.repo.reserveUsageEventUnscoped(event);
  }

  async reserveAgentJobUsage(args: {
    reservationId: string;
    companyId: string;
    userId: string;
    reservation: AgentTurnCreditReservation;
  }): Promise<AgentUsageReservationOutcome> {
    return this.repo.reserveAgentJobUsageEventUnscoped({
      id: args.reservationId,
      companyId: args.companyId,
      userId: args.userId,
      sessionId: args.reservationId,
      reservedMicrocents: args.reservation.reservedMicrocents,
      planSnapshot: args.reservation.planSnapshot,
      subscriptionStatusSnapshot: args.reservation.subscriptionStatusSnapshot,
      allowanceMicrocentsSnapshot: args.reservation.allowanceMicrocentsSnapshot,
      periodStart: args.reservation.periodStart,
      periodEnd: args.reservation.periodEnd,
    });
  }

  async settleReservation(args: {
    reservationId: string;
    companyId: string;
    userId: string;
    settlement: AgentUsageSettlement;
    now?: Date;
  }): Promise<boolean> {
    return this.repo.settleUsageReservationUnscoped({
      id: args.reservationId,
      companyId: args.companyId,
      userId: args.userId,
      settlement: args.settlement,
      settledAt: args.now ?? new Date(),
    });
  }

  async extendAgentJobReservation(args: {
    reservationId: string;
    companyId: string;
    userId: string;
    requiredMicrocents: number;
    ceilingMicrocents: number;
  }): Promise<AgentUsageReservationExtension> {
    return this.repo.extendAgentJobUsageReservationUnscoped({
      id: args.reservationId,
      companyId: args.companyId,
      userId: args.userId,
      requiredMicrocents: args.requiredMicrocents,
      ceilingMicrocents: args.ceilingMicrocents,
    });
  }

  async admitAgentJobProviderRound(args: {
    reservationId: string;
    companyId: string;
    userId: string;
    now?: Date;
  }): Promise<boolean> {
    return this.repo.admitAgentJobProviderRoundUnscoped({
      id: args.reservationId,
      companyId: args.companyId,
      userId: args.userId,
      now: args.now ?? new Date(),
    });
  }

  async closeInterruptedAgentJobReservation(args: {
    reservationId: string;
    companyId: string;
    userId: string;
    model: string;
    now?: Date;
  }): Promise<"retained" | "released" | "none"> {
    return this.repo.closeInterruptedAgentJobUsageUnscoped({
      id: args.reservationId,
      companyId: args.companyId,
      userId: args.userId,
      model: args.model,
      now: args.now ?? new Date(),
    });
  }

  async findAbandonedAgentJobReservations(args: {
    reservedBefore: Date;
    limit: number;
  }): Promise<Array<{ reservationId: string; companyId: string; userId: string }>> {
    const abandoned = await this.repo.findAbandonedAgentJobUsageUnscoped(args);
    return abandoned.map(({ id, companyId, userId }) => ({ reservationId: id, companyId, userId }));
  }

  async releaseReservation(args: { reservationId: string; companyId: string; userId: string; now?: Date }) {
    await this.repo.releaseUsageReservationUnscoped({
      id: args.reservationId,
      companyId: args.companyId,
      userId: args.userId,
      releasedAt: args.now ?? new Date(),
    });
  }
}
