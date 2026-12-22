import type { Locale, Status } from "@/generated/prisma";
import type { AgentRunnerClient } from "./agent-runner.schema";

export type StoredAgentRunner = {
  id: string;
  name: string;
  machine: string | null;
  clients: unknown;
  maxJobMinutes: number;
  outwardToolsOff: boolean;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  createdById: string;
  createdAt: Date;
};

export type AgentRunnerSettings = Partial<Pick<StoredAgentRunner, "maxJobMinutes" | "outwardToolsOff">>;

export type AgentRunnerLookup = StoredAgentRunner & {
  companyId: string;
  company: { deletingAt: Date | null };
  createdBy: { status: Status; pausedByPlanAt: Date | null };
};

export type AgentRunnerWaitingOwner = {
  companyId: string;
  userId: string;
  displayLanguage: Locale | null;
  lastSeenAt: Date | null;
};

export type AgentRunnerHeartbeat = { machine: string | undefined; clients: AgentRunnerClient[]; at: Date };

export type AgentRunnerLiveJob = { id: string; attempts: number };

export type AgentRunnerOwner = { companyId: string; userId: string };

export function agentRunnerOwnerKey(companyId: string, userId: string): string {
  return `${companyId}:${userId}`;
}

export abstract class AgentRunnerRepo {
  abstract listRunners(): Promise<StoredAgentRunner[]>;
  abstract createRunner(data: { name: string; tokenHash: string; maxJobMinutes?: number }): Promise<StoredAgentRunner>;
  abstract updateRunnerSettings(id: string, settings: AgentRunnerSettings): Promise<StoredAgentRunner | null>;
  abstract findLongestJobMinutesUnscoped(owners: AgentRunnerOwner[], seenSince: Date): Promise<Map<string, number>>;
  abstract findRunner(id: string): Promise<Pick<StoredAgentRunner, "id" | "revokedAt" | "createdById"> | null>;
  abstract revokeRunnerUnscoped(args: { companyId: string; id: string; at: Date }): Promise<boolean>;
  abstract findUnrevokedRunnerIdsOfUnscoped(args: { companyId: string; createdById: string }): Promise<string[]>;
  abstract findRunnerByTokenHashUnscoped(tokenHash: string): Promise<AgentRunnerLookup | null>;
  abstract recordHeartbeatUnscoped(id: string, heartbeat: AgentRunnerHeartbeat): Promise<void>;
  abstract touchRunnerUnscoped(id: string, at: Date): Promise<void>;
  abstract findClaimableJobIdsUnscoped(args: {
    companyId: string;
    ownerUserId: string;
    runnerId: string;
    limit: number;
  }): Promise<string[]>;
  abstract findLiveJobsOfRunnerUnscoped(args: { companyId: string; runnerId: string }): Promise<AgentRunnerLiveJob[]>;
  abstract findWaitingOwnersUnscoped(args: { seenSince: Date }): Promise<AgentRunnerWaitingOwner[]>;
}
