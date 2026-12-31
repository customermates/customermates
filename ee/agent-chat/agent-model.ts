import { lowestModelPromptTierBoundary, resolveModelPricing, type ModelInferenceRegion } from "./model-pricing";

export const AGENT_PROVIDER_FRAMING_OVERHEAD_TOKENS = 2_500;
export const AGENT_CONTEXT_BYTES_PER_TOKEN = 3;
export const AGENT_MIN_BYTES_PER_PROVIDER_TOKEN = 2;

export const AGENT_REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh"] as const;

type AgentReasoningEffort = (typeof AGENT_REASONING_EFFORTS)[number];

export type AgentModelEntry = {
  modelId: string;
  servingProvider: string;
  inferenceRegion: ModelInferenceRegion | null;
  maxOutputTokens: number;
  maxContextTokens: number;
  maxToolResultChars: number;
  reasoningEffort?: AgentReasoningEffort;
  timeoutMs?: number;
};

export function agentModelWorstCasePromptTokens(entry: AgentModelEntry) {
  const maxSerializedBytes = entry.maxContextTokens * AGENT_CONTEXT_BYTES_PER_TOKEN;
  const serializedTokenCeiling = Math.ceil(maxSerializedBytes / AGENT_MIN_BYTES_PER_PROVIDER_TOKEN);
  return serializedTokenCeiling + AGENT_PROVIDER_FRAMING_OVERHEAD_TOKENS;
}

export function isAgentModelWithinBudgetEnvelope(entry: AgentModelEntry) {
  const boundary = lowestModelPromptTierBoundary(entry.modelId, entry.servingProvider, entry.inferenceRegion);
  return boundary === null || agentModelWorstCasePromptTokens(entry) < boundary;
}

const MODELS_CHECKED_FOR_ZERO_DATA_RETENTION: ReadonlySet<string> = new Set([
  "anthropic/claude-haiku-5.5",
  "anthropic/claude-sonnet-5.6",
]);

const MODELS_THAT_ALWAYS_THINK: ReadonlySet<string> = new Set(["anthropic/claude-sonnet-5.6"]);
const MODELS_THAT_REJECT_EDITED_THINKING_HISTORY: ReadonlySet<string> = new Set(["anthropic/claude-sonnet-5.6"]);
const MODELS_THAT_CONFIRM_OUTBOUND_MESSAGES: ReadonlySet<string> = new Set(["anthropic/claude-sonnet-5.6"]);
const THINKING_EFFORTS: ReadonlySet<string> = new Set(["low", "medium", "high", "xhigh"]);

function assertZeroDataRetention(label: string, modelId: string) {
  if (MODELS_CHECKED_FOR_ZERO_DATA_RETENTION.has(modelId)) return;

  throw new Error(
    `Agent model "${label}" uses "${modelId}", which was not checked for zero data retention. The privacy policy promises it for Mate, and Anthropic keeps the prompts of its Covered Models for at least 30 days on every platform (https://support.claude.com/en/articles/15425695-covered-models, read on 2026-12-30). Read that page again before you add the model.`,
  );
}

export function agentModelAlwaysThinks(modelId: string) {
  return MODELS_THAT_ALWAYS_THINK.has(modelId);
}

export function agentModelRejectsEditedThinkingHistory(modelId: string) {
  return MODELS_THAT_REJECT_EDITED_THINKING_HISTORY.has(modelId);
}

export function agentModelConfirmsOutboundMessages(modelId: string) {
  return MODELS_THAT_CONFIRM_OUTBOUND_MESSAGES.has(modelId);
}

function assertThinkingEffort(label: string, entry: AgentModelEntry) {
  if (!agentModelAlwaysThinks(entry.modelId)) return;
  if (entry.reasoningEffort && THINKING_EFFORTS.has(entry.reasoningEffort)) return;

  throw new Error(
    `Agent model "${label}" uses "${entry.modelId}", which rejects a request that turns thinking off. Give the entry a reasoning effort of low or higher.`,
  );
}

function admissionEnvelope(entry: AgentModelEntry) {
  return [
    entry.modelId.split("/")[0],
    entry.servingProvider,
    entry.inferenceRegion,
    entry.maxContextTokens,
    entry.maxToolResultChars,
  ].join("|");
}

export function assertSameAdmissionEnvelope(label: string, entry: AgentModelEntry, base: AgentModelEntry) {
  if (admissionEnvelope(entry) === admissionEnvelope(base)) return;

  throw new Error(
    `Agent model "${label}" must share its provider, region, context size and tool result size with the model it falls back to, because one request is measured once and may run on either.`,
  );
}

export function assertServableEntry(label: string, entry: AgentModelEntry) {
  assertZeroDataRetention(label, entry.modelId);
  assertThinkingEffort(label, entry);
  resolveModelPricing(
    entry.modelId,
    agentModelWorstCasePromptTokens(entry),
    entry.servingProvider,
    entry.inferenceRegion,
  );
  if (!isAgentModelWithinBudgetEnvelope(entry)) {
    throw new Error(
      `Agent model "${label}" reserves ${agentModelWorstCasePromptTokens(entry)} prompt tokens, which crosses a pricing tier boundary of "${entry.modelId}". Lower its context envelope or price every tier it can reach.`,
    );
  }
}
