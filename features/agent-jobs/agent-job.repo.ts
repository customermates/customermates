import type { AgentJobStatus, AgentRuntime, Prisma } from "@/generated/prisma";
import type { AgentJobFinishedStatus } from "./agent-job.schema";
import type { DateIdCursor } from "@/core/utils/date-id-cursor";

export type StoredAgentJob = {
  id: string;
  companyId: string;
  runtime: AgentRuntime;
  status: AgentJobStatus;
  sourceKind: string;
  sourceId: string | null;
  ruleChain: string[];
  ownerUserId: string;
  prompt: string;
  promptUntrusted: boolean;
  model: string | null;
  pinnedRunnerId: string | null;
  runnerId: string | null;
  attempts: number;
  startedAttempts: number;
  queuedAt: Date;
  claimedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  timeoutAt: Date | null;
  result: Prisma.JsonValue | null;
  transcript: Prisma.JsonValue | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costMicrocents: bigint | null;
  error: string | null;
  createdAt: Date;
};

export type StoredAgentJobSummary = Omit<StoredAgentJob, "prompt" | "promptUntrusted" | "transcript">;

export type AgentJobOutwardStanding = { promptUntrusted: boolean; runnerOutwardToolsOff: boolean };

export type AgentJobEnqueue = {
  runtime: AgentRuntime;
  sourceKind: string;
  sourceId: string | null;
  idempotencyKey: string | null;
  ruleChain: string[];
  ownerUserId: string;
  prompt: string;
  promptUntrusted: boolean;
  model: string | null;
  pinnedRunnerId: string | null;
};

export type AgentJobFilter = {
  ownerUserId?: string;
  status?: AgentJobStatus[];
  sourceKind?: string;
  sourceId?: string;
  cursor: DateIdCursor | null;
  limit: number;
};

export type AgentJobClaim = {
  companyId: string;
  runtime: AgentRuntime;
  jobId?: string;
  runnerId?: string;
  hostedLimit?: number;
  now: Date;
  timeoutAt: Date;
};

export type AgentJobFinish = {
  id: string;
  companyId: string;
  attempt?: number;
  status: AgentJobFinishedStatus;
  result: Prisma.InputJsonValue | null;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costMicrocents: number | null;
  now: Date;
};

export type AgentJobQueueEntry = {
  id: string;
  companyId: string;
  ownerUserId: string;
  runtime: AgentRuntime;
};

export type AgentJobWaitingEntry = AgentJobQueueEntry & { queuedAt: Date };

export type AgentJobRunRule = {
  runId: string;
  ruleId: string;
  name: string;
  ownerUserId: string | null;
};

export type AgentJobSweepOutcome = AgentJobQueueEntry & {
  attempts: number;
  started: boolean;
  requeued: boolean;
};

export abstract class AgentJobRepo {
  abstract enqueue(data: AgentJobEnqueue): Promise<StoredAgentJob>;
  abstract findByIdempotencyKey(idempotencyKey: string): Promise<StoredAgentJob | null>;
  abstract findPage(filter: AgentJobFilter): Promise<StoredAgentJobSummary[]>;
  abstract findOne(id: string): Promise<StoredAgentJob | null>;
  abstract findRulesOfRuns(runIds: string[]): Promise<AgentJobRunRule[]>;
  abstract findUnscoped(companyId: string, id: string): Promise<StoredAgentJob | null>;
  abstract findOutwardStandingUnscoped(companyId: string, id: string): Promise<AgentJobOutwardStanding | null>;
  abstract claimUnscoped(claim: AgentJobClaim): Promise<StoredAgentJob | null>;
  abstract startUnscoped(args: {
    id: string;
    companyId: string;
    attempt?: number;
    now: Date;
    timeoutAt: Date;
  }): Promise<boolean>;
  abstract appendEventsUnscoped(args: {
    id: string;
    companyId: string;
    attempt?: number;
    events: Prisma.InputJsonValue[];
    maxEvents: number;
  }): Promise<boolean>;
  abstract finishUnscoped(args: AgentJobFinish): Promise<boolean>;
  abstract releaseRunnerClaimUnscoped(args: {
    companyId: string;
    jobId: string;
    runnerId: string;
    attempt: number;
  }): Promise<boolean>;
  abstract discardQueuedUnscoped(args: { id: string; companyId: string; error: string; now: Date }): Promise<boolean>;
  abstract sweepTimeoutsUnscoped(args: { now: Date; limit: number }): Promise<AgentJobSweepOutcome[]>;
  abstract findStaleQueuedUnscoped(args: {
    runtimes: readonly AgentRuntime[];
    queuedBefore: Date;
    limit: number;
  }): Promise<AgentJobWaitingEntry[]>;
  abstract findOldestQueuedUnscoped(args: {
    companyId: string;
    runtimes: readonly AgentRuntime[];
  }): Promise<AgentJobQueueEntry | null>;
  abstract expireQueuedUnscoped(args: {
    jobIds: string[];
    runtimes: readonly AgentRuntime[];
    queuedBefore: Date;
    now: Date;
  }): Promise<number>;
  abstract cancelForRunnerUnscoped(args: { companyId: string; runnerId: string; now: Date }): Promise<number>;
  abstract cancelQueuedForRuleUnscoped(args: { companyId: string; ruleId: string; now: Date }): Promise<number>;
  abstract cancelQueuedOfInactiveRulesUnscoped(args: { now: Date; limit: number }): Promise<number>;
  abstract deleteFinishedBeforeUnscoped(before: Date, limit: number): Promise<number>;
}
