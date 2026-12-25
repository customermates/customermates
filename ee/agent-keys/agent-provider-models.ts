import { offeredModel } from "@/features/automation-rules/agent-runtime-availability";

export const AGENT_PROVIDERS = ["anthropic", "openai", "google"] as const;
export type AgentProviderId = (typeof AGENT_PROVIDERS)[number];

export type AgentProviderModel = {
  id: string;
  label: string;
  contextWindow: number;
  replaces?: readonly string[];
};

export const AGENT_PROVIDER_MODELS: Record<AgentProviderId, readonly AgentProviderModel[]> = {
  anthropic: [
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", contextWindow: 200_000, replaces: ["claude-sonnet-4-5"] },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", contextWindow: 200_000 },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", contextWindow: 200_000 },
    { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", contextWindow: 200_000 },
  ],
  openai: [
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", contextWindow: 1_050_000, replaces: ["gpt-5"] },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", contextWindow: 1_050_000, replaces: ["gpt-5-mini"] },
    {
      id: "gpt-6-luna",
      label: "GPT-6 Luna",
      contextWindow: 1_050_000,
      replaces: ["gpt-5-nano", "gpt-4.1", "gpt-4.1-mini"],
    },
  ],
  google: [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", contextWindow: 1_048_576, replaces: ["gemini-2.5-pro"] },
    {
      id: "gemini-3.5-flash-lite",
      label: "Gemini 3.5 Flash-Lite",
      contextWindow: 1_048_576,
      replaces: ["gemini-2.5-flash"],
    },
    { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite", contextWindow: 1_048_576 },
  ],
};

export const AGENT_PROVIDER_DEFAULT_MODEL: Record<AgentProviderId, string> = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-6.1-terra",
  google: "gemini-3.5-flash-lite",
};

export function isAgentProvider(value: string): value is AgentProviderId {
  return (AGENT_PROVIDERS as readonly string[]).includes(value);
}

export function agentProviderModels(provider: AgentProviderId): readonly AgentProviderModel[] {
  return AGENT_PROVIDER_MODELS[provider];
}

export function agentProviderOfModel(modelId: string): AgentProviderId | null {
  return AGENT_PROVIDERS.find((provider) => offeredModel(AGENT_PROVIDER_MODELS[provider], modelId)) ?? null;
}

export type AgentProviderModelChoice = { modelId: string; retired: string | null };

export function chooseAgentProviderModel(
  provider: AgentProviderId,
  requested: string | null | undefined,
  keyDefault: string | null | undefined,
): AgentProviderModelChoice {
  const saved = requested || keyDefault;
  if (!saved) return { modelId: AGENT_PROVIDER_DEFAULT_MODEL[provider], retired: null };
  const modelId = offeredModel(AGENT_PROVIDER_MODELS[provider], saved)?.id ?? AGENT_PROVIDER_DEFAULT_MODEL[provider];
  return { modelId, retired: modelId === saved ? null : saved };
}

export type AgentStepProvider =
  | { ok: true; provider: AgentProviderId }
  | { ok: false; reason: "modelUnavailable" | "modelRequired" | "noKey" };

export function agentStepProvider(
  keyProviders: readonly AgentProviderId[],
  requested: string | null | undefined,
): AgentStepProvider {
  if (requested) {
    const provider = agentProviderOfModel(requested);
    if (!provider) return { ok: false, reason: "modelUnavailable" };
    return keyProviders.includes(provider) ? { ok: true, provider } : { ok: false, reason: "noKey" };
  }
  if (keyProviders.length === 0) return { ok: false, reason: "noKey" };
  if (keyProviders.length > 1) return { ok: false, reason: "modelRequired" };
  return { ok: true, provider: keyProviders[0] };
}
