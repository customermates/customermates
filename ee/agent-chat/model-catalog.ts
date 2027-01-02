import type { AgentModelEntry } from "./agent-model";

import { MINUTE_MS } from "@/core/utils/date";

import { assertSameAdmissionEnvelope, assertServableEntry } from "./agent-model";

export {
  AGENT_PROVIDER_FRAMING_OVERHEAD_TOKENS,
  AGENT_CONTEXT_BYTES_PER_TOKEN,
  AGENT_MIN_BYTES_PER_PROVIDER_TOKEN,
  agentModelWorstCasePromptTokens,
  isAgentModelWithinBudgetEnvelope,
} from "./agent-model";
export type { AgentModelEntry } from "./agent-model";

export const SHIPPED_AGENT_MODEL_KEY = "balanced";

const HAIKU = {
  modelId: "anthropic/claude-haiku-5.5",
  servingProvider: "vertexAnthropic",
  inferenceRegion: "eu",
  maxOutputTokens: 8192,
  maxContextTokens: 65_000,
  maxToolResultChars: 6000,
} as const satisfies Omit<AgentModelEntry, "reasoningEffort">;

const SONNET = {
  ...HAIKU,
  modelId: "anthropic/claude-sonnet-5.6",
} as const satisfies Omit<AgentModelEntry, "reasoningEffort">;

export const AGENT_MODELS = {
  chat: { ...HAIKU, reasoningEffort: "medium" },
  chatAdvanced: { ...SONNET, reasoningEffort: "low" },
  routine: { ...HAIKU, reasoningEffort: "medium" },
  wikiSynthesis: {
    ...HAIKU,
    maxOutputTokens: 16_384,
    reasoningEffort: "none",
  },
  wikiSummary: { ...HAIKU, maxOutputTokens: 512, reasoningEffort: "none" },
  setupDrafting: { ...HAIKU, reasoningEffort: "none" },
  setupPlanning: { ...SONNET, maxOutputTokens: 16_384, reasoningEffort: "low", timeoutMs: 3 * MINUTE_MS },
} as const satisfies Record<string, AgentModelEntry>;

type AgentModelPurpose = keyof typeof AGENT_MODELS;
type AgentTurnModelPurpose = Extract<AgentModelPurpose, "chat" | "routine">;

for (const [purpose, entry] of Object.entries(AGENT_MODELS)) assertServableEntry(purpose, entry);
assertSameAdmissionEnvelope("chatAdvanced", AGENT_MODELS.chatAdvanced, AGENT_MODELS.chat);

export function isAgentModelKey(value: string): boolean {
  return value === SHIPPED_AGENT_MODEL_KEY;
}

export function resolveAgentModel(key?: string | null, purpose: AgentTurnModelPurpose = "chat"): AgentModelEntry {
  if (key == null || key === SHIPPED_AGENT_MODEL_KEY) return AGENT_MODELS[purpose];
  throw new Error(`Unknown agent model "${key}".`);
}

export function resolveAdvancedAgentModel(
  key?: string | null,
  purpose: AgentTurnModelPurpose = "chat",
): AgentModelEntry | null {
  if (key != null && key !== SHIPPED_AGENT_MODEL_KEY) throw new Error(`Unknown agent model "${key}".`);
  return purpose === "chat" ? AGENT_MODELS.chatAdvanced : null;
}
