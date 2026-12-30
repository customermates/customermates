import { InMemoryTransport } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { AppErrorCode, AuthError, ForbiddenError } from "@/core/errors/app-errors";
import { ApiRateLimitExceededError } from "@/core/auth/api-rate-limit-exceeded-error";
import { WorkspacePlanRequiredError } from "@/core/auth/workspace-plan-required-error";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { createZodError } from "@/core/validation/validation.utils";
import { mcpInteractorFailure, type McpTool } from "@/features/mcp-tools/mcp-tool";
import { isModernMcpServer } from "@/features/mcp-tools/mcp-server";
import { MCP_SERVER_INFO } from "@/features/mcp-tools/server-metadata";
import {
  MODERN_MCP_META as META,
  MODERN_MCP_REVISION as REVISION,
  modernMcp as modern,
  modernMcpHeaders,
  sendMcp,
  type ModernMcpOptions,
} from "@/tests/helpers/modern-mcp-request";

const WORKSPACE = "6f1c2b9e-4d3a-4b8c-9e7f-0a1b2c3d4e5f";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
const auth = vi.hoisted(() => ({
  isMcpApiKeyValid: vi.fn(),
  isMcpBearerValid: vi.fn(),
  resolveMcpCredentialWorkspace: vi.fn(),
  authorize: vi.fn(),
  firstCall: vi.fn(),
  operator: vi.fn(),
}));
const access = vi.hoisted(() => ({ resolve: vi.fn(), defaultWorkspace: vi.fn(), isWorkspace: vi.fn() }));
const requestLimit = vi.hoisted(() => ({ countCurrentRequestTowardIntegrationLimitAs: vi.fn() }));

vi.mock("@/core/observability/server", () => sentry);
vi.mock("@/ee/subscription/integration-request-limiter", () => requestLimit);
vi.mock("@/env", () => ({ env: { BASE_URL: "http://localhost:4105" } }));
vi.mock("@/features/mcp-tools/mcp-workspace-slug", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  mcpWorkspaceSlug: () => Promise.resolve("acme"),
}));
vi.mock("@/core/validation/zod-error-map-server", () => ({
  getZodParseContext: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/core/di", () => ({
  getAuthService: () => auth,
  getMcpWorkspaceAccessService: () => access,
  getAuthorizeMcpConnectionInteractor: () => ({ invoke: auth.authorize }),
  getRecordAgentFirstCallInteractor: () => ({ invoke: auth.firstCall }),
  getOperatorAccessService: () => ({ isReadEligible: auth.operator }),
}));

import { currentMcpWorkspace } from "@/features/auth/mcp-workspace-context";

import { ACCOUNT_TOOL_CALLS_PER_MINUTE, createMcpRoute } from "../mcp-route-utils";

const SERVER_INFO_META = { "io.modelcontextprotocol/serverInfo": MCP_SERVER_INFO };

const executed = vi.fn();
const echoTool: McpTool = {
  name: "workspace_echo",
  title: "Workspace echo",
  description: "Returns the workspace the call works in.",
  inputSchema: z.object({ note: z.string().optional() }),
  outputSchema: z.object({ slug: z.string().nullable() }),
  annotations: { readOnlyHint: true },
  execute: (input: { note?: string }) => {
    executed(input);
    return { text: "echo", structuredContent: { slug: currentMcpWorkspace()?.slug ?? null } };
  },
};
const accountTool: McpTool = {
  name: "account_echo",
  title: "Account echo",
  description: "Runs for the whole account.",
  scope: "account",
  inputSchema: z.object({}),
  execute: () => "account",
};
const planTool: McpTool = {
  name: "plan_limited",
  title: "Plan limited",
  description: "Hits a plan limit.",
  inputSchema: z.object({}),
  execute: () =>
    mcpInteractorFailure(createZodError("Limit reached.", [], { error: CustomErrorCode.planRecordLimitReached })),
};
const brokenTool: McpTool = {
  name: "broken",
  title: "Broken",
  description: "Throws.",
  inputSchema: z.object({}),
  execute: () => {
    throw new Error("db-password=must-not-leak");
  },
};
const operatorTool: McpTool = { ...accountTool, name: "operator_echo", scope: undefined };

type Handler = ReturnType<typeof createMcpRoute>;

const bearer = { authorization: "Bearer account-token" };
const EARLIER_HEADERS: Array<[string, string]> = [
  ["accept", "application/json, text/event-stream"],
  ["content-type", "application/json"],
  ["x-api-key", "test"],
];

const callEcho = (handler: Handler, args: Record<string, unknown> = {}, options: ModernMcpOptions = {}) =>
  modern(handler, "tools/call", { name: "workspace_echo", arguments: args }, options);

const route = () => createMcpRoute({ test: [echoTool, planTool, brokenTool] }, [accountTool]);

beforeEach(() => {
  vi.resetAllMocks();
  auth.isMcpApiKeyValid.mockResolvedValue(true);
  auth.isMcpBearerValid.mockResolvedValue(true);
  auth.resolveMcpCredentialWorkspace.mockResolvedValue({
    credential: "apiKey",
    email: "member@example.com",
    companyId: WORKSPACE,
    accountWide: false,
    agentJobKey: null,
  });
  auth.authorize.mockResolvedValue({ ok: true, data: true });
  auth.firstCall.mockResolvedValue({ ok: true, data: { recorded: true } });
  auth.operator.mockResolvedValue(false);
  access.isWorkspace.mockImplementation((companyId: string, requested: string) =>
    Promise.resolve(requested === companyId),
  );
  access.resolve.mockResolvedValue({ ok: true, workspace: { companyId: WORKSPACE, slug: "acme" } });
  access.defaultWorkspace.mockResolvedValue(null);
});

describe("a client of revision 2026-07-28", () => {
  it("learns the revision, the server and only what the server does from server/discover", async () => {
    const { status, headers, reply } = await modern(route(), "server/discover");

    expect(status).toBe(200);
    expect(headers.get("content-type")).toContain("application/json");
    expect(reply.result).toMatchObject({
      resultType: "complete",
      supportedVersions: [REVISION],
      capabilities: { tools: { listChanged: false } },
      instructions: expect.any(String),
      ttlMs: 300_000,
      cacheScope: "private",
      _meta: SERVER_INFO_META,
    });
    expect(Object.keys(reply.result?.capabilities as object)).toEqual(["tools"]);
  });

  it("lists the same tools as an earlier client, without the field the revision removed", async () => {
    const handler = route();
    const { reply } = await modern(handler, "tools/list");
    const earlier = await sendMcp(handler, { jsonrpc: "2.0", id: 1, method: "tools/list" }, EARLIER_HEADERS);

    expect(earlier.reply.result?.tools?.[0]).toHaveProperty("execution");
    expect(earlier.reply.result).not.toHaveProperty("resultType");
    expect(reply.result?.tools).toEqual(
      earlier.reply.result?.tools?.map((tool) =>
        Object.fromEntries(Object.entries(tool).filter(([key]) => key !== "execution")),
      ),
    );
    expect(reply.result).toMatchObject({ resultType: "complete", ttlMs: 300_000, cacheScope: "private" });
  });

  it("gets the plan failure, the unexpected failure and a refused argument of a tool as tool errors", async () => {
    const handler = route();

    const plan = await modern(handler, "tools/call", { name: "plan_limited", arguments: {} });
    expect(plan.reply.result).toMatchObject({
      isError: true,
      _meta: { failure: { issues: [{}] }, ...SERVER_INFO_META },
    });
    const broken = await modern(handler, "tools/call", { name: "broken", arguments: {} });
    expect(broken.reply.result).toMatchObject({ isError: true, resultType: "complete" });
    expect(broken.text).not.toContain("db-password");
    expect(sentry.captureException).toHaveBeenCalledOnce();
    const refused = await callEcho(handler, { unknown: true });
    expect(refused.reply.result?.isError ?? refused.reply.error).toBeTruthy();
    expect(executed).not.toHaveBeenCalled();
  });

  it("closes a subscription at once, because no list of this server changes while it is open", async () => {
    const { status, text } = await modern(route(), "subscriptions/listen", {
      notifications: { toolsListChanged: true },
    });

    expect(status).toBe(200);
    expect(text).not.toContain('"toolsListChanged":true');
  });

  it("accepts a notification without an answer and refuses a method the revision does not have", async () => {
    expect((await modern(route(), "notifications/cancelled", { requestId: 1 }, { id: null })).status).toBe(202);
    for (const method of ["ping", "initialize", "logging/setLevel"]) {
      const { status, reply } = await modern(route(), method);
      expect(status, method).toBe(404);
      expect(reply.error?.code, method).toBe(-32601);
    }
  });
});

describe("a request that does not follow revision 2026-07-28", () => {
  it.each([
    ["the version header is missing", { headers: { "mcp-protocol-version": undefined } }],
    ["the version header names another version", { headers: { "mcp-protocol-version": "2025-11-25" } }],
    ["the method header is missing", { headers: { "mcp-method": undefined } }],
    ["the method header names another method", { headers: { "mcp-method": "tools/list" } }],
    ["the name header is missing", { headers: { "mcp-name": undefined } }],
    ["the name header names another tool", { headers: { "mcp-name": "account_echo" } }],
  ])("is refused with a header mismatch and not reported when %s", async (_label, options: ModernMcpOptions) => {
    const { status, reply } = await callEcho(route(), {}, { ...options, id: 9 });

    expect(status).toBe(400);
    expect(reply).toMatchObject({ id: 9, error: { code: -32020 } });
    expect(executed).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it.each(["2027-01-01", "2025-11-25", "next"])(
    "learns the served revision when it names version %s",
    async (version) => {
      const { status, reply } = await modern(
        route(),
        "server/discover",
        {},
        {
          headers: { "mcp-protocol-version": version },
          meta: { ...META, "io.modelcontextprotocol/protocolVersion": version },
        },
      );

      expect(status).toBe(400);
      expect(reply.error).toMatchObject({ code: -32022, data: { supported: [REVISION], requested: version } });
    },
  );

  it("is refused without the fields every request carries", async () => {
    const withoutMeta = await callEcho(route(), {}, { meta: null });
    expect(withoutMeta.status).toBe(400);
    expect(withoutMeta.reply.error?.code).toBe(-32602);

    const withoutCapabilities = await callEcho(
      route(),
      {},
      { meta: { "io.modelcontextprotocol/protocolVersion": REVISION } },
    );
    expect(withoutCapabilities.status).toBe(400);
    expect(withoutCapabilities.reply.error?.code).toBe(-32602);
    expect(executed).not.toHaveBeenCalled();
  });

  it("is refused as a batch", async () => {
    const message = { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } };

    const { status, reply } = await sendMcp(route(), [message, message], modernMcpHeaders("tools/list", {}, {}));

    expect(status).toBe(400);
    expect(reply.error?.code).toBe(-32600);
  });

  it("leaves the earlier handshake alone, whatever version its header names", async () => {
    const { status, text } = await sendMcp(
      route(),
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "earlier", version: "1" } },
      },
      modernMcpHeaders("initialize", {}, {}),
    );

    expect(status).toBe(200);
    expect(text).toContain('"protocolVersion":"2025-11-25"');
  });
});

describe("the checks around the handler for revision 2026-07-28", () => {
  it("counts a tool call and records the first call as for an earlier client", async () => {
    await modern(route(), "tools/list");
    expect(requestLimit.countCurrentRequestTowardIntegrationLimitAs).toHaveBeenLastCalledWith(0);
    await callEcho(route());
    expect(requestLimit.countCurrentRequestTowardIntegrationLimitAs).toHaveBeenLastCalledWith(1);
    expect(auth.firstCall).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new AuthError("no"), 401, "unauthorized"],
    [new ForbiddenError("no", AppErrorCode.permissionDenied), 403, "insufficient_permissions"],
    [new ForbiddenError("no", AppErrorCode.inactiveUser), 403, "inactive_user"],
    [new WorkspacePlanRequiredError(), 403, "plan_required"],
  ])("refuses the caller for %s before a tool runs", async (error, status, code) => {
    auth.authorize.mockRejectedValue(error);

    const refused = await callEcho(route());

    expect(refused.status).toBe(status);
    expect(refused.reply.error).toBe(code);
    expect(executed).not.toHaveBeenCalled();
  });

  it("answers the plan's request limit as a complete tool result, and with 429 where no tool was called", async () => {
    const upgrade = { plan: "Starter", price: "€12", url: "http://localhost:4105/dashboard" };
    auth.authorize.mockRejectedValue(new ApiRateLimitExceededError("minute", 30, 20, upgrade));

    const call = await callEcho(route(), {}, { id: 7 });
    expect(call.status).toBe(200);
    expect(call.headers.get("retry-after")).toBe("20");
    expect(call.reply).toMatchObject({
      id: 7,
      result: {
        isError: true,
        resultType: "complete",
        structuredContent: { error: "rate_limited", limit: 30 },
        _meta: SERVER_INFO_META,
      },
    });
    expect((await modern(route(), "tools/list")).status).toBe(429);
  });

  it("limits the account tools together with earlier clients", async () => {
    const handler = route();
    const accountCall = { name: "account_echo", arguments: {} };
    for (let sent = 0; sent < ACCOUNT_TOOL_CALLS_PER_MINUTE; sent += 1)
      expect((await modern(handler, "tools/call", accountCall)).reply.result?.isError).toBeUndefined();

    expect((await modern(handler, "tools/call", accountCall)).reply.result).toMatchObject({
      isError: true,
      resultType: "complete",
      structuredContent: { error: "rate_limited" },
    });
  });

  it("runs a call in the named workspace and hides the argument from the tool", async () => {
    auth.resolveMcpCredentialWorkspace.mockResolvedValue({
      credential: "bearer",
      email: "member@example.com",
      companyId: null,
      accountWide: true,
      agentJobKey: null,
    });

    const { reply } = await callEcho(route(), { workspace: "acme", note: "x" }, { credential: bearer });

    expect(access.resolve).toHaveBeenCalledWith("member@example.com", "acme");
    expect(reply.result?.isError).toBeUndefined();
    expect(executed).toHaveBeenCalledWith({ note: "x" });
  });

  it("refuses a foreign workspace as a complete tool result, and a read without a workspace as an error", async () => {
    const foreign = await callEcho(route(), { workspace: "elsewhere" }, { id: 3 });
    expect(foreign.reply).toMatchObject({
      id: 3,
      result: {
        isError: true,
        resultType: "complete",
        _meta: { failure: { kind: "validation" }, ...SERVER_INFO_META },
      },
    });
    const locked = await callEcho(route(), { workspace: "elsewhere" }, { workspaceId: WORKSPACE });
    expect(locked.reply.result).toMatchObject({ isError: true, resultType: "complete" });

    auth.resolveMcpCredentialWorkspace.mockResolvedValue({
      credential: "bearer",
      email: "member@example.com",
      companyId: null,
      accountWide: true,
      agentJobKey: null,
    });
    access.resolve.mockResolvedValue({ ok: false, message: "Name a workspace." });
    const read = await modern(
      route(),
      "resources/read",
      { uri: "customermates://wiki/catalog?page=1" },
      { credential: bearer, id: "read-1" },
    );
    expect(read.status).toBe(400);
    expect(read.reply).toEqual({ jsonrpc: "2.0", id: "read-1", error: { code: -32602, message: "Name a workspace." } });
    expect(executed).not.toHaveBeenCalled();
  });

  it("serves a workspace's own address to its credential and refuses the key of another workspace", async () => {
    expect((await callEcho(route(), {}, { workspaceId: WORKSPACE })).reply.result?.isError).toBeUndefined();
    const other = "0b7d6c5a-2e1f-4a3b-8c9d-1e2f3a4b5c6d";
    expect((await callEcho(route(), {}, { workspaceId: other })).status).toBe(403);
    expect(executed).toHaveBeenCalledOnce();
  });

  it("lists operator tools only for an operator", async () => {
    const handler = createMcpRoute({ test: [echoTool] }, [], undefined, undefined, [operatorTool]);
    const names = async () => (await modern(handler, "tools/list")).reply.result?.tools?.map((tool) => tool.name);

    expect(await names()).toEqual(["workspace_echo"]);
    const refused = await modern(handler, "tools/call", { name: "operator_echo", arguments: {} });
    expect(refused.reply.error?.code).toBe(-32602);
    auth.operator.mockResolvedValue(true);
    expect(await names()).toEqual(["workspace_echo", "operator_echo"]);
  });

  it.each([
    ["an earlier client", undefined, false],
    ["an earlier client at a workspace's own address", WORKSPACE, false],
    ["a client of the revision", undefined, true],
    ["a client of the revision at a workspace's own address", WORKSPACE, true],
  ])("refuses a body above 4 MiB of %s with the same answer", async (_label, workspaceId, isModern) => {
    const params = { name: "workspace_echo", arguments: { note: "a".repeat(4 * 1024 * 1024) } };
    const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params };

    const refused = isModern
      ? await modern(route(), "tools/call", params, { workspaceId })
      : await sendMcp(route(), body, EARLIER_HEADERS, workspaceId);

    expect(refused.status).toBe(413);
    expect([...refused.headers]).toEqual([["content-type", "application/json"]]);
    expect(refused.text).toBe(
      '{"jsonrpc":"2.0","error":{"code":-32000,"message":"Payload Too Large: Request body must not exceed 4194304 bytes"},"id":null}',
    );
    expect(executed).not.toHaveBeenCalled();
  });

  it.each<[string, Parameters<typeof createMcpRoute>[3]]>([
    [
      "a server that cannot be set up",
      () => {
        throw new Error("db-password=must-not-leak");
      },
    ],
    [
      "a failure of the library itself",
      (server) => {
        if (isModernMcpServer(server))
          queueMicrotask(() => void server.connect(InMemoryTransport.createLinkedPair()[0]));
      },
    ],
  ])("reports %s once, without the cause and without telling the client why", async (_label, registerFeatures) => {
    const handler = createMcpRoute({ test: [echoTool] }, [], undefined, registerFeatures);

    const { status, reply, text } = await modern(handler, "tools/call", {
      name: "workspace_echo",
      arguments: { note: "a private note" },
    });

    expect(status).toBe(500);
    expect(reply.error).toEqual({ code: -32603, message: "Internal server error" });
    expect(text).not.toContain("db-password");
    expect(sentry.captureException).toHaveBeenCalledOnce();
    const reported = sentry.captureException.mock.calls[0]?.[0] as Error;
    expect(reported.message).toBe("The MCP request could not be served.");
    expect(reported.stack).not.toMatch(/db-password|a private note/);
  });
});
