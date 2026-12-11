import { readAgentToolResultContext } from "./agent-activity-context";
import { describeAgentTool, type AgentActivityResource } from "./agent-activity";
import type { AgentSurface } from "./agent-surface-policy";
import type { AgentTurnStopReason, AgentTurnTerminalCode } from "./agent-turn-request";
import type { AgentActivityStatus } from "./agent-turn-transcript";

import { AgentVisibleTextStreamSanitizer } from "./agent-output-safety";
import { internalToolIdentity } from "./tool-identity";
import { isAgentToolCancellation } from "./agent-tool-cancellation";
import { agentToolProposalHref, agentToolSavedViewHref, agentToolViewProposal } from "./agent-tool-navigation";

export const AGENT_TRANSCRIPT_FORWARDED_EVENTS = [
  "activity_superseded",
  "approval_request",
  "approval_resolved",
] as const;

const AGENT_CLIENT_PASSTHROUGH_EVENTS = [
  ...AGENT_TRANSCRIPT_FORWARDED_EVENTS,
  "delta",
  "activity_result",
  "stream_checkpoint",
  "ui_command",
  "message_committed",
  "turn_done",
] as const;

type AgentClientEvent = {
  type: string;
  payload: Record<string, unknown>;
};

const TOOL_ERROR_OUTPUT_TYPES: ReadonlySet<string> = new Set(["error-text", "error-json"]);

function isAgentToolErrorOutput(output: unknown): boolean {
  if (!output || typeof output !== "object" || Array.isArray(output)) return false;
  const type = (output as { type?: unknown }).type;
  return typeof type === "string" && TOOL_ERROR_OUTPUT_TYPES.has(type);
}

export function agentToolOutcomeStatus(output: unknown): {
  status: AgentActivityStatus;
  failed: boolean;
} {
  if (isAgentToolErrorOutput(output)) return { status: "error", failed: true };
  const unwrapped = unwrapToolOutput(output);
  if (
    isAgentToolCancellation(unwrapped) ||
    (unwrapped && typeof unwrapped === "object" && (unwrapped as { type?: unknown }).type === "execution-denied")
  )
    return { status: "cancelled", failed: false };
  const failed = Boolean(unwrapped && typeof unwrapped === "object" && (unwrapped as { ok?: unknown }).ok === false);
  return { status: failed ? "error" : "done", failed };
}

export function unwrapToolOutput(output: unknown) {
  if (isAgentToolErrorOutput(output)) return output;
  return output && typeof output === "object" && "value" in output ? (output as { value: unknown }).value : output;
}

export class AgentDurableStreamReader {
  private sanitizer: AgentVisibleTextStreamSanitizer;

  constructor(
    private readonly surface: AgentSurface = "chat",
    private readonly appBaseUrl?: string,
  ) {
    this.sanitizer = new AgentVisibleTextStreamSanitizer(appBaseUrl);
  }

  private visibleDelta(text: string): AgentClientEvent | null {
    return text ? { type: "delta", payload: { text } } : null;
  }

  private finishText(): string {
    const tail = this.sanitizer.finish();
    this.sanitizer = new AgentVisibleTextStreamSanitizer(this.appBaseUrl);
    return tail;
  }

  read(chunk: unknown): AgentClientEvent | null {
    if (!chunk || typeof chunk !== "object") return null;
    const part = chunk as {
      type?: string;
      text?: string;
      toolCallId?: string;
      toolName?: string;
      input?: unknown;
      output?: unknown;
      payload?: Record<string, unknown>;
    };

    if (part.type && (AGENT_CLIENT_PASSTHROUGH_EVENTS as readonly string[]).includes(part.type) && part.payload)
      return { type: part.type, payload: part.payload ?? {} };

    if (part.type === "reset-step") {
      this.finishText();
      return { type: "stream_step_reset", payload: {} };
    }

    if (part.type === "start-step") return { type: "stream_step_start", payload: {} };

    if (part.type === "text-delta" && part.text) return this.visibleDelta(this.sanitizer.push(part.text));

    if (part.type === "text-end") return this.visibleDelta(this.finishText());

    if (part.type === "model-call-start") return { type: "progress", payload: { phase: "working" } };

    if (part.type === "tool-input-start") return { type: "progress", payload: { phase: "preparing_action" } };

    if (part.type === "tool-call" && part.toolCallId && part.toolName) {
      return {
        type: "activity",
        payload: {
          id: part.toolCallId,
          activity: describeAgentTool(internalToolIdentity(part.toolName), part.input, this.surface),
        },
      };
    }

    if (part.type === "tool-result" && part.toolCallId) {
      const { status, failed } = agentToolOutcomeStatus(part.output);
      const viewHref =
        status === "done"
          ? (agentToolSavedViewHref(part.toolName, part.output) ?? agentToolProposalHref(part.toolName, part.output))
          : null;
      const viewProposal = status === "done" ? agentToolViewProposal(part.toolName, part.output) : null;
      const context = status === "done" ? readAgentToolResultContext(part.toolName, part.output) : undefined;
      return {
        type: "activity_result",
        payload: {
          id: part.toolCallId,
          isError: failed,
          status,
          ...(viewHref ? { viewHref } : {}),
          ...(viewProposal ? { viewProposal } : {}),
          ...(viewProposal ? { viewProposed: true } : {}),
          ...(context ? { context } : {}),
        },
      };
    }

    if (part.type === "tool-error" && part.toolCallId) {
      return {
        type: "activity_result",
        payload: { id: part.toolCallId, isError: true, status: "error" },
      };
    }

    if (part.type === "tool-output-denied" && part.toolCallId) {
      return {
        type: "activity_result",
        payload: { id: part.toolCallId, isError: false, status: "cancelled" },
      };
    }

    return null;
  }
}

export type AgentTurnTerminalEvent =
  | {
      type: "message_committed";
      payload: { messageId: string };
    }
  | {
      type: "turn_done";
      payload: {
        isError: boolean;
        terminalCode: AgentTurnTerminalCode;
        stopReason: AgentTurnStopReason | null;
        assistantMessageId: string;
        affectedResources: AgentActivityResource[];
        hasSuccessfulMutation: boolean;
        numTurns: number;
        errorMessage: string | null;
        replayed: boolean;
      };
    };
