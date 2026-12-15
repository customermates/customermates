import type { $ZodErrorTree } from "zod/v4/core";
import type { RootStore } from "@/core/stores/root.store";
import type { McpTool } from "@/features/docs/mcp-install-snippet";

import { makeAutoObservable, runInAction } from "mobx";

import { createApiKeyAction } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/actions";
import { captureApplicationError } from "@/core/errors/report-application-error";
import { API_KEY_MAX_EXPIRATION_SECONDS } from "@/features/api-key/api-key-expiration";

export const AI_CONNECTION_PROVIDERS = ["claude", "openai", "cursor", "gemini", "grok", "langdock"] as const;
export const AI_CONNECTION_APP_PROVIDERS = ["grok", "langdock"] as const;

export type AiConnectionProvider = (typeof AI_CONNECTION_PROVIDERS)[number];
export type AiConnectionAppProvider = (typeof AI_CONNECTION_APP_PROVIDERS)[number];
export type AiConnectionClaudeMethod = "account" | "local";
export type AiConnectionClaudeClient = Extract<McpTool, "claudeCode" | "claudeDesktop">;
export type AiConnectionOpenAiMethod = "chatgpt" | "codex";
type AiConnectionDirectProvider = Exclude<AiConnectionProvider, "claude" | "openai" | AiConnectionAppProvider>;

type AiConnectionRoute =
  | { screen: "providers" }
  | { screen: "claude" }
  | { screen: "openai" }
  | { screen: "other" }
  | { screen: "app"; provider: AiConnectionAppProvider }
  | { screen: "setup"; provider: AiConnectionDirectProvider };

type AiConnectionSelection = {
  route:
    | { screen: "providers" | "claude" | "openai" | "other" }
    | { screen: "app"; provider: "grok" | "langdock" }
    | { screen: "setup"; provider: "cursor" | "gemini" };
  selectedProvider: "claude" | "openai" | "cursor" | "gemini" | "grok" | "langdock" | null;
  claudeMethod: "account" | "local" | null;
  claudeClient: "claudeCode" | "claudeDesktop" | null;
  openAiMethod: "chatgpt" | "codex" | null;
  apiKeyIds: Partial<Record<"claudeCode" | "claudeDesktop" | "codex" | "cursor" | "gemini", string>>;
};

function isAppProvider(provider: AiConnectionProvider): provider is AiConnectionAppProvider {
  return (AI_CONNECTION_APP_PROVIDERS as readonly string[]).includes(provider);
}

export type AiConnectionCredential = {
  id: string;
  key: string;
  expiresAt: Date | null;
};

export type AiConnectionCreateResult =
  | { status: "created"; credential: AiConnectionCredential }
  | { status: "existing"; credential: AiConnectionCredential }
  | { status: "failed"; error?: $ZodErrorTree<unknown> }
  | { status: "ignored" };

const PROVIDER_TO_TOOL: Record<AiConnectionDirectProvider, McpTool> = {
  cursor: "cursor",
  gemini: "gemini",
};

const TOOL_LABELS: Record<McpTool, string> = {
  claudeCode: "Claude Code",
  claudeDesktop: "Claude Desktop",
  codex: "Codex",
  cursor: "Cursor",
  gemini: "Gemini",
};

export class AiConnectionStore {
  route: AiConnectionRoute = { screen: "providers" };
  selectedProvider: AiConnectionProvider | null = null;
  claudeMethod: AiConnectionClaudeMethod | null = null;
  claudeClient: AiConnectionClaudeClient | null = null;
  openAiMethod: AiConnectionOpenAiMethod | null = null;
  credentials: Partial<Record<McpTool, AiConnectionCredential>> = {};
  savedApiKeyIds: AiConnectionSelection["apiKeyIds"] = {};
  pendingTool: McpTool | null = null;
  errorTool: McpTool | null = null;
  private credentialGeneration = 0;

  constructor(public readonly rootStore: RootStore) {
    makeAutoObservable(this, { rootStore: false });
  }

  get screen(): AiConnectionRoute["screen"] {
    return this.route.screen;
  }

  get connectorProvider(): "claude" | "chatgpt" | null {
    if (this.route.screen === "claude" && this.claudeMethod === "account") return "claude";
    if (this.route.screen === "openai" && this.openAiMethod === "chatgpt") return "chatgpt";
    return null;
  }

  get selectedTool(): McpTool | null {
    if (this.route.screen === "claude" && this.claudeMethod === "local") return this.claudeClient;
    if (this.route.screen === "openai" && this.openAiMethod === "codex") return "codex";
    if (this.route.screen !== "setup") return null;
    return PROVIDER_TO_TOOL[this.route.provider];
  }

  get credential(): AiConnectionCredential | null {
    return this.selectedTool ? (this.credentials[this.selectedTool] ?? null) : null;
  }

  get apiKey(): string | null {
    return this.credential?.key ?? null;
  }

  get apiKeyExpiresAt(): Date | null {
    return this.credential?.expiresAt ?? null;
  }

  get isCreating(): boolean {
    return this.pendingTool !== null;
  }

  get hasError(): boolean {
    return this.selectedTool !== null && this.errorTool === this.selectedTool;
  }

  get canFinish(): boolean {
    if (this.isCreating) return false;
    if (this.connectorProvider || this.route.screen === "other" || this.route.screen === "app") return true;
    return this.selectedTool !== null && (this.credential !== null || this.hasSavedApiKey);
  }

  get hasSavedApiKey(): boolean {
    return this.selectedTool !== null && Boolean(this.savedApiKeyIds[this.selectedTool]);
  }

  get selection(): AiConnectionSelection {
    return {
      route: { ...this.route },
      selectedProvider: this.selectedProvider,
      claudeMethod: this.claudeMethod,
      claudeClient: this.claudeClient,
      openAiMethod: this.openAiMethod,
      apiKeyIds: {
        ...this.savedApiKeyIds,
        ...Object.fromEntries(Object.entries(this.credentials).map(([tool, credential]) => [tool, credential.id])),
      },
    };
  }

  restoreSelection = (selection: AiConnectionSelection) => {
    this.route = selection.route;
    this.selectedProvider = selection.selectedProvider;
    this.claudeMethod = selection.claudeMethod;
    this.claudeClient = selection.claudeClient;
    this.openAiMethod = selection.openAiMethod;
    this.savedApiKeyIds = selection.apiKeyIds;
  };

  forgetApiKeyIds = (ids: string[]) => {
    if (!ids.length) return;
    const forgotten = new Set(ids);
    this.savedApiKeyIds = Object.fromEntries(
      Object.entries(this.savedApiKeyIds).filter(([, id]) => !forgotten.has(id)),
    ) as AiConnectionSelection["apiKeyIds"];
    this.credentials = Object.fromEntries(
      Object.entries(this.credentials).filter(([, credential]) => !forgotten.has(credential.id)),
    ) as AiConnectionStore["credentials"];
  };

  reset = (force = false) => {
    if (this.isCreating && !force) return;
    this.credentialGeneration += 1;
    this.pendingTool = null;

    this.route = { screen: "providers" };
    this.selectedProvider = null;
    this.claudeMethod = null;
    this.claudeClient = null;
    this.openAiMethod = null;
    this.credentials = {};
    this.savedApiKeyIds = {};
    this.errorTool = null;
  };

  selectProvider = (provider: AiConnectionProvider) => {
    if (this.isCreating) return;

    this.selectedProvider = provider;
    this.errorTool = null;
    this.route =
      provider === "claude"
        ? { screen: "claude" }
        : provider === "openai"
          ? { screen: "openai" }
          : isAppProvider(provider)
            ? { screen: "app", provider }
            : { screen: "setup", provider };
  };

  selectOtherClient = () => {
    if (this.isCreating) return;

    this.selectedProvider = null;
    this.errorTool = null;
    this.route = { screen: "other" };
  };

  selectClaudeMethod = (method: AiConnectionClaudeMethod) => {
    if (this.isCreating || this.route.screen !== "claude") return;

    this.claudeMethod = method;
    this.errorTool = null;
  };

  selectClaudeClient = (client: AiConnectionClaudeClient) => {
    if (this.isCreating || this.route.screen !== "claude" || this.claudeMethod !== "local") return;

    this.claudeClient = client;
    this.errorTool = null;
  };

  selectOpenAiMethod = (method: AiConnectionOpenAiMethod) => {
    if (this.isCreating || this.route.screen !== "openai") return;

    this.openAiMethod = method;
    this.errorTool = null;
  };

  backToProviders = () => {
    if (this.isCreating) return;

    this.errorTool = null;
    this.route = { screen: "providers" };
  };

  createApiKey = async (): Promise<AiConnectionCreateResult> => {
    const tool = this.selectedTool;
    if (!tool || this.pendingTool !== null) return { status: "ignored" };

    const existing = this.credentials[tool];
    if (existing) return { status: "existing", credential: existing };

    this.pendingTool = tool;
    this.errorTool = null;
    const generation = this.credentialGeneration;

    try {
      const res = await createApiKeyAction({
        name: TOOL_LABELS[tool],
        expiresIn: API_KEY_MAX_EXPIRATION_SECONDS,
      });
      if (generation !== this.credentialGeneration) return { status: "ignored" };

      if (!res.ok) {
        runInAction(() => {
          this.errorTool = tool;
        });
        return { status: "failed", error: res.error };
      }

      const credential = {
        id: res.data.id,
        key: res.data.key,
        expiresAt: res.data.expiresAt,
      };
      runInAction(() => {
        this.credentials = { ...this.credentials, [tool]: credential };
      });
      return { status: "created", credential };
    } catch (error) {
      captureApplicationError(error);
      if (generation !== this.credentialGeneration) return { status: "ignored" };
      runInAction(() => {
        this.errorTool = tool;
      });
      return { status: "failed" };
    } finally {
      runInAction(() => {
        if (generation === this.credentialGeneration && this.pendingTool === tool) this.pendingTool = null;
      });
    }
  };
}
