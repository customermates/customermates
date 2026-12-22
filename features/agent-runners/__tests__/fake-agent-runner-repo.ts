import type {
  AgentRunnerHeartbeat,
  AgentRunnerLiveJob,
  AgentRunnerLookup,
  AgentRunnerOwner,
  AgentRunnerSettings,
  AgentRunnerWaitingOwner,
  StoredAgentRunner,
} from "../agent-runner.repo";

import { Status } from "@/generated/prisma";

import { AgentRunnerRepo, agentRunnerOwnerKey } from "../agent-runner.repo";
import { generateAgentRunnerToken, hashAgentRunnerToken } from "../agent-runner-token";

import { COMPANY_ID, OWNER_ID, RUNNER_ID } from "./agent-runner-fixtures";

type StoredWithHash = AgentRunnerLookup & { tokenHash: string };

export class FakeAgentRunnerRepo extends AgentRunnerRepo {
  runners = new Map<string, StoredWithHash>();
  heartbeats: Array<{ id: string } & AgentRunnerHeartbeat> = [];
  touched: Array<{ id: string; at: Date }> = [];
  waiting: AgentRunnerWaitingOwner[] = [];
  waitingQueries: Date[] = [];
  claimable: string[] = [];
  claimableQueries: Array<{ companyId: string; ownerUserId: string; runnerId: string; limit: number }> = [];
  liveJobs: AgentRunnerLiveJob[] = [];

  addRunner(overrides: Partial<AgentRunnerLookup> = {}): { token: string; runner: AgentRunnerLookup } {
    const token = generateAgentRunnerToken();
    const runner: AgentRunnerLookup = {
      id: RUNNER_ID,
      name: "Office laptop",
      machine: null,
      clients: [],
      maxJobMinutes: 10,
      outwardToolsOff: false,
      lastSeenAt: null,
      revokedAt: null,
      createdById: OWNER_ID,
      createdAt: new Date("2026-11-16T10:00:00.000Z"),
      companyId: COMPANY_ID,
      company: { deletingAt: null },
      createdBy: { status: Status.active, pausedByPlanAt: null },
      ...overrides,
    };
    this.runners.set(runner.id, { ...runner, tokenHash: hashAgentRunnerToken(token) });
    return { token, runner };
  }

  markRevoked(id: string, at: Date): void {
    const runner = this.runners.get(id);
    if (runner) runner.revokedAt = at;
  }

  listRunners(): Promise<StoredAgentRunner[]> {
    return Promise.resolve([...this.runners.values()].filter((runner) => runner.companyId === COMPANY_ID));
  }

  createRunner(data: { name: string; tokenHash: string; maxJobMinutes?: number }): Promise<StoredAgentRunner> {
    const runner: StoredWithHash = {
      id: RUNNER_ID,
      name: data.name,
      machine: null,
      clients: [],
      maxJobMinutes: data.maxJobMinutes ?? 10,
      outwardToolsOff: false,
      lastSeenAt: null,
      revokedAt: null,
      createdById: OWNER_ID,
      createdAt: new Date("2026-11-16T10:00:00.000Z"),
      companyId: COMPANY_ID,
      company: { deletingAt: null },
      createdBy: { status: Status.active, pausedByPlanAt: null },
      tokenHash: data.tokenHash,
    };
    this.runners.set(runner.id, runner);
    return Promise.resolve(runner);
  }

  findRunner(id: string): Promise<Pick<StoredAgentRunner, "id" | "revokedAt" | "createdById"> | null> {
    const runner = this.runners.get(id);
    if (!runner || runner.companyId !== COMPANY_ID) return Promise.resolve(null);
    return Promise.resolve({ id: runner.id, revokedAt: runner.revokedAt, createdById: runner.createdById });
  }

  updateRunnerSettings(id: string, settings: AgentRunnerSettings): Promise<StoredAgentRunner | null> {
    const runner = this.runners.get(id);
    if (!runner || runner.companyId !== COMPANY_ID || runner.revokedAt) return Promise.resolve(null);
    runner.maxJobMinutes = settings.maxJobMinutes ?? runner.maxJobMinutes;
    runner.outwardToolsOff = settings.outwardToolsOff ?? runner.outwardToolsOff;
    return Promise.resolve(runner);
  }

  findLongestJobMinutesUnscoped(owners: AgentRunnerOwner[], seenSince: Date): Promise<Map<string, number>> {
    const longest = new Map<string, number>();
    for (const runner of this.runners.values()) {
      if (runner.revokedAt || !runner.lastSeenAt || runner.lastSeenAt < seenSince) continue;
      if (!owners.some((owner) => owner.companyId === runner.companyId && owner.userId === runner.createdById))
        continue;
      const key = agentRunnerOwnerKey(runner.companyId, runner.createdById);
      longest.set(key, Math.max(longest.get(key) ?? 0, runner.maxJobMinutes));
    }
    return Promise.resolve(longest);
  }

  revokeRunnerUnscoped(args: { companyId: string; id: string; at: Date }): Promise<boolean> {
    const runner = this.runners.get(args.id);
    if (!runner || runner.companyId !== args.companyId || runner.revokedAt) return Promise.resolve(false);
    runner.revokedAt = args.at;
    return Promise.resolve(true);
  }

  findUnrevokedRunnerIdsOfUnscoped(args: { companyId: string; createdById: string }): Promise<string[]> {
    return Promise.resolve(
      [...this.runners.values()]
        .filter(
          (runner) =>
            runner.companyId === args.companyId && runner.createdById === args.createdById && !runner.revokedAt,
        )
        .map((runner) => runner.id),
    );
  }

  findRunnerByTokenHashUnscoped(tokenHash: string): Promise<AgentRunnerLookup | null> {
    return Promise.resolve([...this.runners.values()].find((runner) => runner.tokenHash === tokenHash) ?? null);
  }

  recordHeartbeatUnscoped(id: string, heartbeat: AgentRunnerHeartbeat): Promise<void> {
    this.heartbeats.push({ id, ...heartbeat });
    return Promise.resolve();
  }

  touchRunnerUnscoped(id: string, at: Date): Promise<void> {
    this.touched.push({ id, at });
    return Promise.resolve();
  }

  findClaimableJobIdsUnscoped(args: {
    companyId: string;
    ownerUserId: string;
    runnerId: string;
    limit: number;
  }): Promise<string[]> {
    this.claimableQueries.push(args);
    return Promise.resolve(this.claimable.slice(0, args.limit));
  }

  findLiveJobsOfRunnerUnscoped(): Promise<AgentRunnerLiveJob[]> {
    return Promise.resolve(this.liveJobs);
  }

  findWaitingOwnersUnscoped(args: { seenSince: Date }): Promise<AgentRunnerWaitingOwner[]> {
    this.waitingQueries.push(args.seenSince);
    return Promise.resolve(this.waiting);
  }
}
