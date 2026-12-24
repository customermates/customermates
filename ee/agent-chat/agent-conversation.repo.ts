import type {
  AgentApprovalDecision,
  AgentConversation,
  AgentConversationOrigin,
  AgentMessage,
  AgentTurnRequest,
} from "@/generated/prisma";

import type { AgentContextAttachment } from "./agent-context";
import type { AgentConversationPage } from "./agent-history";
import type { AgentSurface } from "./agent-surface-policy";
import type { AgentTurnRequestSnapshot } from "./agent-turn-request";

export type AgentTurnReplay = {
  snapshot: AgentTurnRequestSnapshot;
  userMessageParts: unknown;
  assistantMessage: { id: string; parts: unknown; createdAt: Date } | null;
};

export type AgentTurnAdmissionArgs = {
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

type AgentMessageTurn = Pick<
  AgentTurnRequest,
  "clientRequestId" | "status" | "assistantMessageId" | "terminalCode" | "stopReason"
>;

type RunningAgentTurn = Pick<
  AgentTurnRequest,
  "id" | "conversationId" | "companyId" | "userId" | "runId" | "externalRunId"
>;

export abstract class AgentConversationRepo {
  abstract findMyConversation(): Promise<{ id: string } | null>;
  abstract findConversation(id: string): Promise<AgentConversation | null>;
  abstract findInteractiveConversation(id: string, retryTurnRequestId?: string): Promise<AgentConversation | null>;
  abstract listConversationPage(args: {
    archived: boolean;
    cursor?: string | null;
    limit?: number;
  }): Promise<AgentConversationPage>;
  abstract listMessagePage(
    conversationId: string,
    before?: string | null,
  ): Promise<{ messages: Array<AgentMessage & { turnRequest: AgentMessageTurn | null }>; nextCursor: string | null }>;
  abstract listRecentMessages(conversationId: string, limit: number): Promise<AgentMessage[]>;
  abstract getSuggestionSignals(): Promise<{
    routines: boolean;
    wiki: boolean;
    widgets: boolean;
    connectedAccounts: boolean;
  }>;
  abstract createAgentConversationForRun(args: {
    conversationId: string;
    title: string | null;
    modelKey?: string | null;
    now: Date;
    origin?: AgentConversationOrigin;
    creditCeilingMicrocents?: number | null;
  }): Promise<void>;
  abstract deleteUnusedAgentConversation(conversationId: string): Promise<void>;
  abstract archiveConversation(id: string): Promise<boolean>;
  abstract restoreConversation(id: string): Promise<boolean>;
  abstract deleteArchivedConversation(id: string): Promise<boolean>;
  abstract resolvePendingApprovalRequest(args: {
    conversationId: string;
    requestId: string;
    decision: AgentApprovalDecision;
  }): Promise<{ toolName: string; resolved: true } | null>;
  abstract recordUiCommandResult(args: {
    conversationId: string;
    commandId: string;
    name: string;
    ok: boolean;
    result: string;
  }): Promise<void>;
  abstract hasRunningTurn(conversationId: string): Promise<boolean>;
  abstract normalizeExpiredAgentRunLease(now: Date, model: string): Promise<void>;
  abstract claimAgentRunLease(args: {
    conversationId: string;
    runId: string;
    expiresAt: Date;
    now: Date;
  }): Promise<"claimed" | "conversationBusy" | "atUserLimit">;
  abstract findAgentTurnRequestForAdmission(
    clientRequestId: string,
    now: Date,
    model: string,
  ): Promise<AgentTurnReplay | null>;
  abstract admitAgentTurnOrThrow(
    args: AgentTurnAdmissionArgs,
  ): Promise<{ conversationId: string; userMessageId: string; recentMessages: AgentMessage[] }>;
  abstract releasePreProviderAdmissionOrThrowUnscoped(args: {
    userId: string;
    companyId: string;
    runId: string;
    reservationId: string;
  }): Promise<{ disposition: "turn_exists" | "released" }>;
  abstract recordAgentTurnExternalRun(turnRequestId: string, runId: string, externalRunId: string): Promise<void>;
  abstract findAgentTurnExternalRun(conversationId: string): Promise<string | null>;
  abstract findAgentTurnSurface(externalRunId: string): Promise<AgentSurface>;
  abstract requestAgentTurnCancellation(args: { conversationId: string }): Promise<boolean>;
  abstract findRunningAgentTurnForCancellation(conversationId: string): Promise<RunningAgentTurn | null>;
  abstract reconcileInterruptedAgentTurnUnscoped(args: {
    turnRequestId: string;
    conversationId: string;
    companyId: string;
    userId: string;
    runId: string;
    externalRunId?: string;
    failureMessage?: string;
  }): Promise<{ reconciled: boolean }>;
}
