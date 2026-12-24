export const AGENT_PROVIDERS = ["anthropic", "openai", "google"] as const;
export type AgentProviderId = (typeof AGENT_PROVIDERS)[number];

export type AgentProviderModel = {
  id: string;
  label: string;
  contextWindow: number;
};

export const AGENT_PROVIDER_MODELS: Record<AgentProviderId, readonly AgentProviderModel[]> = {
  anthropic: [
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", contextWindow: 200_000 },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", contextWindow: 200_000 },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", contextWindow: 200_000 },
    { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", contextWindow: 200_000 },
  ],
  openai: [
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", contextWindow: 1_050_000 },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", contextWindow: 1_050_000 },
    { id: "gpt-6-luna", label: "GPT-6 Luna", contextWindow: 1_050_000 },
  ],
  google: [
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", contextWindow: 1_048_576 },
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", contextWindow: 1_048_576 },
    { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite", contextWindow: 1_048_576 },
  ],
};

export const AGENT_PROVIDER_DEFAULT_MODEL: Record<AgentProviderId, string> = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-6.1-terra",
  google: "gemini-2.5-flash",
};

/** Models their provider has ended or ends in January 2027. A step or key that still names one runs on the successor. */
const AGENT_MODEL_SUCCESSORS = new Map([
  ["claude-sonnet-4-5", "claude-sonnet-5-5"],
  ["gpt-5", "gpt-6.2-sol"],
  ["gpt-5-mini", "gpt-6.1-terra"],
  ["gpt-5-nano", "gpt-6-luna"],
  ["gpt-4.1", "gpt-6-luna"],
  ["gpt-4.1-mini", "gpt-6-luna"],
]);

function currentAgentProviderModel(modelId: string): string {
  return AGENT_MODEL_SUCCESSORS.get(modelId) ?? modelId;
}

export function isAgentProvider(value: string): value is AgentProviderId {
  return (AGENT_PROVIDERS as readonly string[]).includes(value);
}

export function agentProviderModels(provider: AgentProviderId): readonly AgentProviderModel[] {
  return AGENT_PROVIDER_MODELS[provider];
}

export function agentProviderOfModel(modelId: string): AgentProviderId | null {
  const current = currentAgentProviderModel(modelId);
  return AGENT_PROVIDERS.find((provider) => isListedAgentProviderModel(provider, current)) ?? null;
}

export function isListedAgentProviderModel(provider: AgentProviderId, modelId: string): boolean {
  return AGENT_PROVIDER_MODELS[provider].some((model) => model.id === modelId);
}

export type AgentProviderModelChoice = { modelId: string; retired: string | null };

export function chooseAgentProviderModel(
  provider: AgentProviderId,
  requested: string | null | undefined,
  keyDefault: string | null | undefined,
): AgentProviderModelChoice {
  const saved = requested || keyDefault;
  if (!saved) return { modelId: AGENT_PROVIDER_DEFAULT_MODEL[provider], retired: null };
  const current = currentAgentProviderModel(saved);
  const modelId = isListedAgentProviderModel(provider, current) ? current : AGENT_PROVIDER_DEFAULT_MODEL[provider];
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
