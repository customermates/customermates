import { createMcpHandler } from "mcp-handler";
import { DEFAULT_MAX_REQUEST_BODY_SIZE, readRequestBody, type Tool } from "@modelcontextprotocol/server";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import * as ErrorReporter from "@/core/observability/server";
import { mcpToolDefinitions, type McpToolDefinition } from "@/features/mcp-tools/tool-definitions";

import { redactUnexpectedError } from "@/core/errors/redact-unexpected-error";
import { isModernMcpServer, registerMcpPrompt, type AnyMcpServer } from "@/features/mcp-tools/mcp-server";
import { executeMcpTool, type McpTool } from "@/features/mcp-tools/mcp-tool";
import { buildMcpServerInstructions, getStartedPrompt } from "@/features/mcp-tools/server-instructions";
import { mcpToolsForToolsets } from "@/features/mcp-tools/toolsets";
import {
  DIRECTORY_PLAN_FAILURE_CODES,
  DIRECTORY_PRICING_URL,
  directoryPlanMessage,
  directoryRateLimitMessage,
} from "@/features/mcp-tools/directory/plan-refusal";
import { MCP_GET_STARTED_PROMPT_INFO, MCP_SERVER_INFO } from "@/features/mcp-tools/server-metadata";
import { env } from "@/env";
import { AppErrorCode, AuthError, ForbiddenError } from "@/core/errors/app-errors";
import { EmailVerificationRequiredError } from "@/core/auth/email-verification-required-error";
import { WorkspacePlanRequiredError } from "@/core/auth/workspace-plan-required-error";
import { ApiRateLimitExceededError } from "@/core/auth/api-rate-limit-exceeded-error";
import { requestAddress } from "@/core/network/request-address";
import { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";
import { countCurrentRequestTowardIntegrationLimitAs } from "@/ee/subscription/integration-request-limiter";
import { MCP_ENDPOINT_PATH, mcpProtectedResourceMetadataUrl } from "@/features/auth/mcp-resource";
import { AGENT_RECORD_WRITE_TOOLS } from "@/features/onboarding-funnel/agent-record-write-tools";
import { runInCausation } from "@/core/decorators/causation-context";
import { MINUTE_MS } from "@/core/utils/date";
import { agentJobToolRefusal } from "@/features/agent-runners/agent-job-tool-gate";
import {
  agentJobRequestCausation,
  currentAgentJobRequest,
  runAsAgentJobRequest,
  type AgentJobRequest,
} from "@/features/agent-runners/agent-job-request-context";
import type { AgentJobApiKey } from "@/features/auth/auth.service";
import type { SerializedInteractorFailure } from "@/core/validation/validation.utils";
import {
  MCP_WORKSPACE_ARGUMENT,
  mcpToolInputSchema,
  withoutWorkspaceArgument,
} from "@/features/mcp-tools/mcp-workspace-argument";
import {
  currentMcpWorkspace,
  runInMcpWorkspace,
  type McpWorkspaceSelection,
} from "@/features/auth/mcp-workspace-context";

import { withJsonAnswer } from "./mcp-json-answer";
import { isModernMcpRequest, modernMcpResult, serveModernMcp } from "./mcp-modern";

const UNEXPECTED_FAILURE_MESSAGE = "The operation could not be completed because of an unexpected server error.";
const FOREIGN_TOKEN_MESSAGE = "The access token belongs to another workspace. Connect again through this MCP URL.";
const FOREIGN_API_KEY_MESSAGE =
  "This API key belongs to another workspace. Use the MCP URL of that workspace, or create an API key in this one.";

const FOREIGN_API_KEY_WORKSPACE_MESSAGE =
  "An API key always works in the workspace it was created in. Leave workspace out, pass that workspace, or connect with OAuth to work across the account's workspaces.";
const LOCKED_WORKSPACE_MESSAGE =
  "This connection uses an older workspace URL and is locked to that workspace. Leave workspace out, or connect to the account-wide URL to work in other workspaces.";
const SINGLE_WORKSPACE_TOKEN_MESSAGE =
  "This connection was approved for one workspace only. Leave workspace out to work there, or ask the user to remove the connector and connect again to approve access to the whole account.";
const MIXED_WORKSPACES_MESSAGE = "Send calls for different workspaces as separate requests.";

type RequestScope = { workspace: McpWorkspaceSelection | null; checkAccess: boolean };

const ACCOUNT_SCOPE: RequestScope = { workspace: null, checkAccess: false };
const WORKSPACE_SCOPE: RequestScope = { workspace: null, checkAccess: true };

const UNEXPECTED_FAILURE: SerializedInteractorFailure = {
  kind: "unavailable",
  issues: [{ code: "custom", path: [], message: UNEXPECTED_FAILURE_MESSAGE }],
};

function createTextContent(text: string, isError = false) {
  return {
    content: [{ type: "text" as const, text }],
    ...(isError && { isError: true }),
  };
}

const WORKSPACE_ARGUMENT = MCP_WORKSPACE_ARGUMENT;

function isPlanFailure(failure: SerializedInteractorFailure): boolean {
  return failure.issues.some(
    (issue) =>
      issue.entitlement !== undefined ||
      (issue.customCode !== undefined && DIRECTORY_PLAN_FAILURE_CODES.has(issue.customCode)),
  );
}

async function workspaceChoosePlanUrl(request: Request | null): Promise<string | null> {
  try {
    const { mcpWorkspaceSlug, mcpChoosePlanUrl } = await import("@/features/mcp-tools/mcp-workspace-slug");
    const selected = currentMcpWorkspace();
    if (selected) return mcpChoosePlanUrl(selected.slug);
    if (!request) return mcpChoosePlanUrl(await mcpWorkspaceSlug());
    const { getAuthService, getWorkspaceSlugResolver } = await import("@/core/di");
    const companyId = (await getAuthService().resolveMcpCredentialWorkspace(request.headers))?.companyId;
    const slug = companyId ? await getWorkspaceSlugResolver().slugFor(companyId) : null;
    return slug ? mcpChoosePlanUrl(slug) : null;
  } catch {
    return null;
  }
}

type PlanRefusalLink = { label: string; field: "choosePlanUrl" | "pricingUrl"; url: string };

async function planRefusalLink(request: Request | null, directory: boolean): Promise<PlanRefusalLink | null> {
  if (directory) return { label: "What each plan includes", field: "pricingUrl", url: DIRECTORY_PRICING_URL };
  const url = await workspaceChoosePlanUrl(request);
  return url ? { label: "Choose a plan", field: "choosePlanUrl", url } : null;
}

function neutralPlanRefusal(failure: SerializedInteractorFailure) {
  const issues = failure.issues.map((issue) => {
    const message = directoryPlanMessage(issue);
    return message ? { ...issue, message } : issue;
  });
  const text = [...new Set(issues.map((issue) => issue.message))].join(" ");
  return { text, failure: { ...failure, issues } };
}

function planRefusalFields(link: PlanRefusalLink | null): Record<string, string> {
  return link ? { [link.field]: link.url } : {};
}

async function recordAgentConnected(toolName: string): Promise<void> {
  if (!AGENT_RECORD_WRITE_TOOLS.has(toolName)) return;
  try {
    const { getRecordAgentConnectedInteractor } = await import("@/core/di");
    await getRecordAgentConnectedInteractor().invoke();
  } catch (error) {
    ErrorReporter.captureException(redactUnexpectedError(error, "The agent connection could not be recorded."));
  }
}

async function countAgentJobToolCall(keyId: string, limit: number): Promise<boolean> {
  const { getAuthService } = await import("@/core/di");
  return getAuthService().countApiKeyRequest(keyId, limit);
}

async function admitAgentJobKey(key: AgentJobApiKey): Promise<AgentJobRequest | null> {
  const { getAdmitAgentJobCredentialInteractor } = await import("@/core/di");
  return getAdmitAgentJobCredentialInteractor().invoke(key);
}

async function recordAgentFirstCall(): Promise<void> {
  if (env.APP_MODE === "demo") return;
  try {
    const { getRecordAgentFirstCallInteractor } = await import("@/core/di");
    await getRecordAgentFirstCallInteractor().invoke();
  } catch (error) {
    ErrorReporter.captureException(redactUnexpectedError(error, "The first agent call could not be recorded."));
  }
}

async function callTool(tool: McpTool, rawArgs: unknown[], directory: boolean) {
  try {
    const args = withoutWorkspaceArgument(rawArgs);
    const job = currentAgentJobRequest();
    const refused = job ? await agentJobToolRefusal(job, tool, args[0], countAgentJobToolCall) : null;
    const result =
      refused ??
      (job
        ? await runInCausation(agentJobRequestCausation(job), () => executeMcpTool(tool, args))
        : await executeMcpTool(tool, args));
    if (!result.ok) {
      const plan = isPlanFailure(result.failure);
      const link = plan ? await planRefusalLink(null, directory) : null;
      const refusal =
        plan && directory ? neutralPlanRefusal(result.failure) : { text: result.result, failure: result.failure };
      return {
        ...createTextContent(link ? `${refusal.text}\n${link.label}: ${link.url}` : refusal.text, true),
        _meta: { failure: refusal.failure, ...planRefusalFields(link) },
      };
    }
    await recordAgentConnected(tool.name);
    return {
      ...createTextContent(result.result),
      ...(result.structuredContent ? { structuredContent: result.structuredContent } : {}),
    };
  } catch (error) {
    ErrorReporter.captureException(redactUnexpectedError(error, "The MCP tool could not be completed."));
    return {
      ...createTextContent(`Error: ${UNEXPECTED_FAILURE_MESSAGE}`, true),
      _meta: { failure: UNEXPECTED_FAILURE },
    };
  }
}

function modernToolDefinition(definition: McpToolDefinition): Tool {
  const { name, title, description, annotations, inputSchema, outputSchema } = definition;
  return {
    name,
    title,
    description,
    inputSchema: inputSchema as Tool["inputSchema"],
    ...(annotations ? { annotations } : {}),
    ...(outputSchema ? { outputSchema } : {}),
  };
}

function registerAllTools(server: AnyMcpServer, tools: McpTool[], directory: boolean) {
  for (const tool of tools) {
    const config = {
      title: tool.title,
      description: tool.description,
      inputSchema: mcpToolInputSchema(tool),
      ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
      annotations: tool.annotations,
    };
    if (isModernMcpServer(server)) {
      server.registerTool(tool.name, config, (args: unknown, context) =>
        callTool(tool, [args, { requestId: context.mcpReq.id }], directory),
      );
    } else server.registerTool(tool.name, config, (...rawArgs: unknown[]) => callTool(tool, rawArgs, directory));
  }
  if (tools.length === 0) return;
  const definitions = mcpToolDefinitions(tools);
  if (isModernMcpServer(server)) {
    const modernDefinitions = definitions.map(modernToolDefinition);
    server.server.setRequestHandler("tools/list", () => ({ tools: modernDefinitions }));
  } else server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: definitions }));
}

export type McpRouteOptions = {
  edition?: "directory";
  resourceMetadataUrl?: (baseUrl: string) => string;
};

function registerPrompts(server: AnyMcpServer, tools: McpTool[], offeredToolNames: ReadonlySet<string>) {
  const names = new Set(tools.map((tool) => tool.name));
  if (!names.has("get_workspace_context") || !names.has("discover_record_types")) return;
  registerMcpPrompt(server, { ...MCP_GET_STARTED_PROMPT_INFO, read: () => getStartedPrompt(offeredToolNames) });
}

export const ANONYMOUS_DISCOVERY_MESSAGES_PER_MINUTE = 120;

export const ACCOUNT_TOOL_CALLS_PER_MINUTE = 30;

const ANONYMOUS_MESSAGES_PER_REQUEST = 10;
const MESSAGES_PER_REQUEST = 20;

function toolResultAnswer(toolCall: McpToolCallInfo, result: Record<string, unknown>, headers: Record<string, string>) {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: toolCall.singleToolCallId,
      result: toolCall.modern ? modernMcpResult(result) : result,
    }),
    { status: 200, headers },
  );
}

function accountToolsRateLimited(retryAfterSeconds: number, toolCall: McpToolCallInfo) {
  const message = `Too many workspace listing or creation calls for this account. Retry in ${retryAfterSeconds} seconds.`;
  const headers = {
    "Content-Type": "application/json",
    "Retry-After": String(retryAfterSeconds),
    "Access-Control-Expose-Headers": "Retry-After",
    "Access-Control-Allow-Origin": "*",
  };
  if (toolCall.singleToolCallId !== null) {
    return toolResultAnswer(
      toolCall,
      {
        ...createTextContent(message, true),
        structuredContent: { error: "rate_limited", retryAfterSeconds },
      },
      headers,
    );
  }
  return new Response(JSON.stringify({ error: "rate_limited", message, retryAfterSeconds }), { status: 429, headers });
}

function discoveryRateLimited(retryAfterSeconds: number) {
  return new Response(
    JSON.stringify({
      error: "rate_limited",
      message: "Too many requests without sign-in. Retry later or connect with a credential.",
      retryAfterSeconds,
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfterSeconds),
        "Access-Control-Expose-Headers": "Retry-After",
        "Access-Control-Allow-Origin": "*",
      },
    },
  );
}

function unauthorizedChallenge(resourceMetadataUrl: string) {
  return new Response(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl}"`,
      "Access-Control-Expose-Headers": "WWW-Authenticate",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

function foreignTokenChallenge(resourceMetadataUrl: string) {
  return new Response(JSON.stringify({ error: "invalid_token", message: FOREIGN_TOKEN_MESSAGE }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer error="invalid_token", error_description="${FOREIGN_TOKEN_MESSAGE}", resource_metadata="${resourceMetadataUrl}"`,
      "Access-Control-Expose-Headers": "WWW-Authenticate",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

function foreignApiKey() {
  return new Response(JSON.stringify({ error: "workspace_mismatch", message: FOREIGN_API_KEY_MESSAGE }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

function credentialHeaders(request: Request): { apiKey: boolean; bearer: boolean } {
  return {
    apiKey: request.headers.has("x-api-key"),
    bearer: (request.headers.get("authorization") ?? "").toLowerCase().startsWith("bearer "),
  };
}

async function isMcpRequestAuthorized(request: Request): Promise<boolean> {
  const { apiKey: hasApiKey, bearer: hasBearer } = credentialHeaders(request);
  if (!hasApiKey && !hasBearer) return false;

  const { getAuthService } = await import("@/core/di");

  return hasApiKey
    ? getAuthService().isMcpApiKeyValid(request.headers)
    : getAuthService().isMcpBearerValid(request.headers);
}

type WorkspaceCredential = { refusal: Response } | { refusal: null; email: string; agentJobKey: AgentJobApiKey | null };

async function workspaceCredential(
  request: Request,
  workspaceId: string,
  resourceMetadataUrl: string,
): Promise<WorkspaceCredential> {
  const { apiKey, bearer } = credentialHeaders(request);
  if (!apiKey && !bearer) return { refusal: unauthorizedChallenge(resourceMetadataUrl) };

  const { getAuthService } = await import("@/core/di");
  const bound = await getAuthService().resolveMcpCredentialWorkspace(request.headers);
  if (!bound) return { refusal: unauthorizedChallenge(resourceMetadataUrl) };
  if (bound.companyId === workspaceId)
    return { refusal: null, email: bound.email, agentJobKey: bound.agentJobKey ?? null };

  return {
    refusal: bound.credential === "bearer" ? foreignTokenChallenge(resourceMetadataUrl) : foreignApiKey(),
  };
}

function insufficientPermissions() {
  return new Response(
    JSON.stringify({
      error: "insufficient_permissions",
      message:
        "Connecting through MCP requires Read access All on API & Webhooks for your role. Ask a workspace admin to grant it.",
      requiredPermission: { resource: "api", action: "readAll" },
    }),
    {
      status: 403,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    },
  );
}

function planRequired(message: string, link: PlanRefusalLink | null) {
  return new Response(JSON.stringify({ error: "plan_required", message, ...planRefusalFields(link) }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

type McpRpcCall = { method?: unknown; id?: unknown; params?: unknown };

type McpToolCallTarget = { name: string | null; workspace: string | null };

type ModernMcpCall = { id: string | number | null; body: unknown };

type McpToolCallInfo = {
  toolCall: boolean;
  singleToolCallId: string | number | null;
  calls: McpToolCallTarget[];
  promptWorkspace: string | null;
  methods: string[];
  invalidJson: boolean;
  modern?: ModernMcpCall;
};

type McpAudience = {
  toolsetKey: string;
  caller: "anonymous" | "member" | "operator";
  modern?: { body: unknown };
};

function toolCallTarget(call: McpRpcCall): McpToolCallTarget {
  const params = typeof call.params === "object" && call.params !== null ? call.params : {};
  const name = "name" in params && typeof params.name === "string" ? params.name : null;
  const args = "arguments" in params && typeof params.arguments === "object" ? params.arguments : null;
  const workspace =
    args && WORKSPACE_ARGUMENT in args && typeof args[WORKSPACE_ARGUMENT] === "string"
      ? args[WORKSPACE_ARGUMENT].trim() || null
      : null;
  return { name, workspace };
}

async function readRpcBody(request: Request): Promise<{ body: unknown; messages: unknown[] } | null> {
  if (request.method !== "POST") return null;
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return null;
  }
  return { body, messages: Array.isArray(body) ? body : [body] };
}

function isRpcCall(message: unknown): message is McpRpcCall {
  return typeof message === "object" && message !== null;
}

function rpcId(message: unknown): string | number | null {
  return isRpcCall(message) && (typeof message.id === "string" || typeof message.id === "number") ? message.id : null;
}

export const PUBLIC_DISCOVERY_METHODS: ReadonlySet<unknown> = new Set([
  "initialize",
  "notifications/initialized",
  "ping",
  "server/discover",
  "tools/list",
  "prompts/list",
  "resources/list",
  "resources/templates/list",
]);

async function readPublicDiscovery(request: Request): Promise<{ body: unknown; messages: number } | null> {
  const rpc = await readRpcBody(request);
  if (!rpc || rpc.messages.length === 0) return null;
  const isPublic = rpc.messages.every((message) => isRpcCall(message) && PUBLIC_DISCOVERY_METHODS.has(message.method));
  return isPublic ? { body: rpc.body, messages: rpc.messages.length } : null;
}

function rpcRefusal(code: number, message: string, id: string | number | null = null) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id }), {
    status: 400,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

function tooManyMessages(limit: number) {
  return rpcRefusal(
    -32600,
    `Invalid Request: One request may hold at most ${limit} messages. Send the rest separately.`,
  );
}

async function bodySizeRefusal(request: Request): Promise<Response | null> {
  const { tooLarge } = await readRequestBody(request.clone());
  if (!tooLarge) return null;
  const message = `Payload Too Large: Request body must not exceed ${DEFAULT_MAX_REQUEST_BODY_SIZE} bytes`;
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status: 413 });
}

export async function readMcpToolCall(request: Request): Promise<McpToolCallInfo> {
  const rpc = await readRpcBody(request);
  if (!rpc) {
    return {
      toolCall: false,
      singleToolCallId: null,
      calls: [],
      promptWorkspace: null,
      methods: [],
      invalidJson: request.method === "POST",
    };
  }
  const { body, messages } = rpc;
  const calls = messages.filter(isRpcCall);
  const toolCalls = calls.filter((call) => call.method === "tools/call");
  const only = calls.length === 1 ? toolCalls[0] : undefined;
  const promptCall = calls.find((call) => call.method === "prompts/get");
  return {
    toolCall: toolCalls.length > 0,
    singleToolCallId: rpcId(only),
    calls: toolCalls.map(toolCallTarget),
    promptWorkspace: promptCall ? toolCallTarget(promptCall).workspace : null,
    methods: messages.map((message) =>
      isRpcCall(message) && typeof message.method === "string" ? message.method : "",
    ),
    invalidJson: false,
    ...((await isModernMcpRequest(request, body)) ? { modern: { id: rpcId(body), body } } : {}),
  };
}

function signedInMessagesRefusal(toolCall: McpToolCallInfo): Response | null {
  if (toolCall.invalidJson) return rpcRefusal(-32700, "Parse error: Invalid JSON");
  return toolCall.methods.length > MESSAGES_PER_REQUEST ? tooManyMessages(MESSAGES_PER_REQUEST) : null;
}

const RATE_LIMIT_HEADERS = (error: ApiRateLimitExceededError) => ({
  "Content-Type": "application/json",
  "Retry-After": String(error.retryAfterSeconds),
  "Access-Control-Expose-Headers": "Retry-After",
  "Access-Control-Allow-Origin": "*",
});

function rateLimitUpgrade(error: ApiRateLimitExceededError) {
  return { plan: error.upgrade.plan.toLowerCase(), price: error.upgrade.price, url: error.upgrade.url };
}

function rateLimitOffer(error: ApiRateLimitExceededError, link: PlanRefusalLink | null, directory: boolean) {
  return {
    message: directory ? directoryRateLimitMessage(error.window, error.limit, error.retryAfterSeconds) : error.message,
    fields: { ...(directory ? {} : { upgrade: rateLimitUpgrade(error) }), ...planRefusalFields(link) },
  };
}

function rateLimitedToolResult(
  error: ApiRateLimitExceededError,
  toolCall: McpToolCallInfo,
  link: PlanRefusalLink | null,
  directory: boolean,
) {
  const offer = rateLimitOffer(error, link, directory);
  const structuredContent = {
    error: "rate_limited",
    plan: "free",
    window: error.window,
    limit: error.limit,
    retryAfterSeconds: error.retryAfterSeconds,
    ...offer.fields,
  };
  return toolResultAnswer(
    toolCall,
    { ...createTextContent(offer.message, true), structuredContent },
    RATE_LIMIT_HEADERS(error),
  );
}

function rateLimited(
  error: ApiRateLimitExceededError,
  toolCall: McpToolCallInfo,
  link: PlanRefusalLink | null,
  directory: boolean,
) {
  if (toolCall.singleToolCallId !== null) return rateLimitedToolResult(error, toolCall, link, directory);
  const offer = rateLimitOffer(error, link, directory);
  const body = { error: "rate_limited", message: offer.message, plan: "free", ...offer.fields };
  return new Response(JSON.stringify(body), { status: 429, headers: RATE_LIMIT_HEADERS(error) });
}

function toolCallRefusal(message: string, toolCall: McpToolCallInfo) {
  const failure: SerializedInteractorFailure = {
    kind: "validation",
    issues: [{ code: "custom", path: [WORKSPACE_ARGUMENT], message }],
  };
  if (toolCall.singleToolCallId !== null) {
    return toolResultAnswer(
      toolCall,
      { ...createTextContent(message, true), _meta: { failure } },
      { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    );
  }
  if (toolCall.modern) return rpcRefusal(-32602, message, toolCall.modern.id);
  return new Response(JSON.stringify({ error: "workspace_required", message }), {
    status: 400,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

function inactiveUser(message: string) {
  return new Response(JSON.stringify({ error: "inactive_user", message }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

function emailNotVerified(message: string) {
  return new Response(JSON.stringify({ error: "email_not_verified", message }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

async function mcpAccessRefusal(
  resourceMetadataUrl: string,
  toolCall: McpToolCallInfo,
  request: Request,
  directory: boolean,
): Promise<Response | null> {
  const { getAuthorizeMcpConnectionInteractor } = await import("@/core/di");
  try {
    await getAuthorizeMcpConnectionInteractor().invoke();
    return null;
  } catch (error) {
    if (error instanceof AuthError) return unauthorizedChallenge(resourceMetadataUrl);
    if (error instanceof WorkspacePlanRequiredError)
      return planRequired(error.message, await planRefusalLink(request, directory));
    if (error instanceof ApiRateLimitExceededError)
      return rateLimited(error, toolCall, await planRefusalLink(request, directory), directory);
    if (error instanceof ForbiddenError && error.code === AppErrorCode.permissionDenied)
      return insufficientPermissions();
    if (error instanceof EmailVerificationRequiredError) return emailNotVerified(error.message);
    if (error instanceof ForbiddenError && error.code === AppErrorCode.inactiveUser) return inactiveUser(error.message);
    throw error;
  }
}

async function isOperatorRequest(operatorTools: McpTool[]): Promise<boolean> {
  if (operatorTools.length === 0) return false;
  const { getOperatorAccessService } = await import("@/core/di");

  return getOperatorAccessService().isReadEligible();
}

function resolveToolsetKey(request: Request, knownKeys: string[]): { key: string } | { unknown: string[] } {
  const raw = new URL(request.url).searchParams.get("toolsets");
  if (!raw) return { key: "" };

  const requested = raw
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);
  const unknown = requested.filter((key) => !knownKeys.includes(key));
  if (unknown.length) return { unknown };
  if (requested.length === 0) return { key: "" };

  return { key: [...new Set(requested)].sort().join(",") };
}

function unknownToolsets(unknown: string[], knownKeys: string[]) {
  return new Response(
    JSON.stringify({
      error: "invalid_toolsets",
      message: `Unknown toolsets: ${unknown.join(", ")}. Valid toolsets: ${knownKeys.join(", ")}.`,
      unknown,
      validToolsets: knownKeys,
    }),
    {
      status: 400,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    },
  );
}

export async function atEndpoint(request: Request, endpoint: string): Promise<Request> {
  const url = new URL(request.url);
  url.pathname = endpoint;
  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  return new Request(url, {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
    ...(hasBody ? { body: await request.arrayBuffer() } : {}),
  });
}

export function createMcpRoute(
  toolGroups: Record<string, McpTool[]>,
  alwaysOn: McpTool[] = [],
  endpoint = MCP_ENDPOINT_PATH,
  registerFeatures?: (server: AnyMcpServer, tools: McpTool[], signedIn: boolean) => void,
  operatorTools: McpTool[] = [],
  options: McpRouteOptions = {},
) {
  const directory = options.edition === "directory";
  const knownKeys = Object.keys(toolGroups);
  const offeredToolNames = new Set([...Object.values(toolGroups).flat(), ...alwaysOn].map((tool) => tool.name));
  const offeredToolsetKeys = knownKeys.filter((key) => toolGroups[key].length > 0);
  const toolsets = new Map<string, { tools: McpTool[]; instructions: string }>();

  function toolsetFor(toolsetKey: string, operator: boolean) {
    const cacheKey = operator ? `${toolsetKey}#operator` : toolsetKey;
    const existing = toolsets.get(cacheKey);
    if (existing) return existing;

    const activeKeys = toolsetKey === "" ? knownKeys : toolsetKey.split(",");
    const tools = [...mcpToolsForToolsets(toolGroups, activeKeys, alwaysOn), ...(operator ? operatorTools : [])];
    const toolset = {
      tools,
      instructions: buildMcpServerInstructions(
        tools.map((tool) => tool.name),
        {
          plans: env.APP_MODE !== "self-hosted",
          offeredToolNames,
          toolsetKeys: offeredToolsetKeys,
          ...(options.edition ? { edition: options.edition } : {}),
        },
      ),
    };
    toolsets.set(cacheKey, toolset);
    return toolset;
  }

  async function answerByRevision(
    request: Request,
    { toolsetKey, caller, modern }: McpAudience,
    answerEarlier: (handle: (request: Request) => Promise<Response>) => Promise<Response>,
  ) {
    const tooLarge = await bodySizeRefusal(request);
    if (tooLarge) return tooLarge;
    const { tools, instructions } = toolsetFor(toolsetKey, caller === "operator");
    const register = (server: AnyMcpServer) => {
      registerAllTools(server, tools, directory);
      registerPrompts(server, tools, offeredToolNames);
      registerFeatures?.(server, tools, caller !== "anonymous");
    };
    if (modern) return serveModernMcp(request, modern.body, instructions, register);
    return answerEarlier(
      createMcpHandler(register, { serverInfo: MCP_SERVER_INFO, instructions }, { streamableHttpEndpoint: endpoint }),
    );
  }

  const discoveryLimiter = new TokenBucketRateLimiter(ANONYMOUS_DISCOVERY_MESSAGES_PER_MINUTE, MINUTE_MS);
  const accountToolLimiter = new TokenBucketRateLimiter(ACCOUNT_TOOL_CALLS_PER_MINUTE, MINUTE_MS);

  async function anonymousDiscovery(request: Request, body: unknown, messages: number) {
    if (messages > ANONYMOUS_MESSAGES_PER_REQUEST) return tooManyMessages(ANONYMOUS_MESSAGES_PER_REQUEST);
    const address = requestAddress(request);
    const admission = address ? discoveryLimiter.admit(address, messages) : null;
    if (admission && !admission.allowed) return discoveryRateLimited(admission.retryAfterSeconds);
    const toolsets = resolveToolsetKey(request, knownKeys);
    if ("unknown" in toolsets) return unknownToolsets(toolsets.unknown, knownKeys);
    const modern = (await isModernMcpRequest(request, body)) ? { body } : undefined;
    return answerByRevision(request, { toolsetKey: toolsets.key, caller: "anonymous", modern }, (handle) =>
      withJsonAnswer(request, handle, PUBLIC_DISCOVERY_METHODS),
    );
  }

  const accountToolNames = new Set(
    [...Object.values(toolGroups).flat(), ...alwaysOn, ...operatorTools]
      .filter((tool) => tool.scope === "account")
      .map((tool) => tool.name),
  );

  function accountToolsRefusal(email: string, toolCall: McpToolCallInfo): Response | null {
    const calls = toolCall.calls.filter((call) => call.name !== null && accountToolNames.has(call.name)).length;
    if (calls === 0) return null;
    const admission = accountToolLimiter.admit(email.toLowerCase(), calls);
    return admission.allowed ? null : accountToolsRateLimited(admission.retryAfterSeconds, toolCall);
  }

  function requestedWorkspaces(toolCall: McpToolCallInfo) {
    const workspaceCalls = toolCall.calls.filter((call) => call.name === null || !accountToolNames.has(call.name));
    const named = new Set(workspaceCalls.map((call) => call.workspace));
    const requested = [...named].filter((value): value is string => value !== null);
    const accountOnly =
      toolCall.methods.length > 0 &&
      toolCall.methods.length === toolCall.calls.length &&
      toolCall.toolCall &&
      workspaceCalls.length === 0;
    const readsWorkspace =
      workspaceCalls.length > 0 ||
      toolCall.methods.some((method) => method.startsWith("resources/") || method.startsWith("prompts/"));
    return { accountOnly, requested, mixed: named.size > 1, readsWorkspace };
  }

  async function accountScope(
    request: Request,
    toolCall: McpToolCallInfo,
    resourceMetadataUrl: string,
  ): Promise<{ refusal: Response } | { scope: RequestScope; agentJobKey: AgentJobApiKey | null }> {
    const { accountOnly, requested, mixed, readsWorkspace } = requestedWorkspaces(toolCall);
    if (mixed) return { refusal: toolCallRefusal(MIXED_WORKSPACES_MESSAGE, toolCall) };

    const di = await import("@/core/di");
    const bound = await di.getAuthService().resolveMcpCredentialWorkspace(request.headers);
    if (!bound) return { refusal: unauthorizedChallenge(resourceMetadataUrl) };

    const limited = accountToolsRefusal(bound.email, toolCall);
    if (limited) return { refusal: limited };
    if (accountOnly) return { scope: ACCOUNT_SCOPE, agentJobKey: null };

    if (bound.credential === "apiKey" || !bound.accountWide) {
      const own =
        requested.length === 0 ||
        (bound.companyId !== null &&
          (await di.getMcpWorkspaceAccessService().isWorkspace(bound.companyId, requested[0])));
      if (own) return { scope: WORKSPACE_SCOPE, agentJobKey: bound.agentJobKey };
      const message =
        bound.credential === "apiKey" ? FOREIGN_API_KEY_WORKSPACE_MESSAGE : SINGLE_WORKSPACE_TOKEN_MESSAGE;
      return { refusal: toolCallRefusal(message, toolCall) };
    }

    const access = di.getMcpWorkspaceAccessService();
    if (!toolCall.toolCall) {
      if (toolCall.promptWorkspace) {
        const prompted = await access.resolve(bound.email, toolCall.promptWorkspace);
        if (!prompted.ok) return { refusal: toolCallRefusal(prompted.message, toolCall) };
        return { scope: { workspace: prompted.workspace, checkAccess: true }, agentJobKey: null };
      }
      const workspace = await access.defaultWorkspace(bound.email, bound.companyId);
      if (workspace) return { scope: { workspace, checkAccess: true }, agentJobKey: null };
      if (!readsWorkspace) return { scope: ACCOUNT_SCOPE, agentJobKey: null };
      const unresolved = await access.resolve(bound.email, null);
      if (unresolved.ok) return { scope: { workspace: unresolved.workspace, checkAccess: true }, agentJobKey: null };
      return { refusal: toolCallRefusal(unresolved.message, toolCall) };
    }

    const resolution = await access.resolve(bound.email, requested[0] ?? null);
    if (!resolution.ok) return { refusal: toolCallRefusal(resolution.message, toolCall) };
    return { scope: { workspace: resolution.workspace, checkAccess: true }, agentJobKey: null };
  }

  async function lockedWorkspaceRefusal(workspaceId: string, toolCall: McpToolCallInfo): Promise<Response | null> {
    const { requested } = requestedWorkspaces(toolCall);
    if (requested.length > 1) return toolCallRefusal(MIXED_WORKSPACES_MESSAGE, toolCall);
    if (requested.length === 0) return null;

    const { getMcpWorkspaceAccessService } = await import("@/core/di");
    return (await getMcpWorkspaceAccessService().isWorkspace(workspaceId, requested[0]))
      ? null
      : toolCallRefusal(LOCKED_WORKSPACE_MESSAGE, toolCall);
  }

  async function serve(
    request: Request,
    workspaceId: string | undefined,
    resourceMetadataUrl: string,
    toolCall: McpToolCallInfo,
    scope: RequestScope = WORKSPACE_SCOPE,
  ) {
    const run = async () => {
      await countCurrentRequestTowardIntegrationLimitAs(toolCall.calls.length);
      if (scope.checkAccess) {
        const refused = await mcpAccessRefusal(resourceMetadataUrl, toolCall, request, directory);
        if (refused) return refused;
        await recordAgentFirstCall();
      }
      const toolsets = resolveToolsetKey(request, knownKeys);
      if ("unknown" in toolsets) return unknownToolsets(toolsets.unknown, knownKeys);
      const caller = (await isOperatorRequest(operatorTools)) ? "operator" : "member";
      const audience = { toolsetKey: toolsets.key, caller, modern: toolCall.modern } as const;
      return answerByRevision(request, audience, async (handle) => {
        const target = workspaceId ? await atEndpoint(request, endpoint) : request;
        return toolCall.toolCall ? handle(target) : withJsonAnswer(target, handle);
      });
    };
    return scope.workspace ? runInMcpWorkspace(scope.workspace, run) : run();
  }

  return async (request: Request, workspaceId?: string) => {
    const resourceMetadataUrl = options.resourceMetadataUrl
      ? options.resourceMetadataUrl(env.BASE_URL)
      : mcpProtectedResourceMetadataUrl(env.BASE_URL, workspaceId);
    if (!workspaceId) {
      if (!(await isMcpRequestAuthorized(request))) {
        const unsigned = !request.headers.has("x-api-key") && !request.headers.has("authorization");
        const discovery = unsigned ? await readPublicDiscovery(request) : null;
        return discovery
          ? anonymousDiscovery(request, discovery.body, discovery.messages)
          : unauthorizedChallenge(resourceMetadataUrl);
      }
      const toolCall = await readMcpToolCall(request);
      const refused = signedInMessagesRefusal(toolCall);
      if (refused) return refused;
      const account = await accountScope(request, toolCall, resourceMetadataUrl);
      if ("refusal" in account) return account.refusal;
      if (!account.agentJobKey) return serve(request, workspaceId, resourceMetadataUrl, toolCall, account.scope);

      const accountJob = await admitAgentJobKey(account.agentJobKey);
      if (!accountJob) return unauthorizedChallenge(resourceMetadataUrl);
      return runAsAgentJobRequest(accountJob, () =>
        serve(request, workspaceId, resourceMetadataUrl, toolCall, account.scope),
      );
    }
    const credential = await workspaceCredential(request, workspaceId, resourceMetadataUrl);
    if (credential.refusal) return credential.refusal;
    const toolCall = await readMcpToolCall(request);
    const refused = signedInMessagesRefusal(toolCall);
    if (refused) return refused;
    const locked = await lockedWorkspaceRefusal(workspaceId, toolCall);
    if (locked) return locked;
    const limited = accountToolsRefusal(credential.email, toolCall);
    if (limited) return limited;
    if (!credential.agentJobKey) return serve(request, workspaceId, resourceMetadataUrl, toolCall);

    const job = await admitAgentJobKey(credential.agentJobKey);
    if (!job) return unauthorizedChallenge(resourceMetadataUrl);
    return runAsAgentJobRequest(job, () => serve(request, workspaceId, resourceMetadataUrl, toolCall));
  };
}
