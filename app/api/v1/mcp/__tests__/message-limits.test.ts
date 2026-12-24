import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { ApiRateLimitRepo } from "@/ee/subscription/api-rate-limit.repo";
import type { McpTool } from "@/features/mcp-tools/mcp-tool";

const WORKSPACE_ID = "6f1c2b9e-4d3a-4b8c-9e7f-0a1b2c3d4e5f";
const state = vi.hoisted(() => ({
  request: {} as object,
  counted: new Map<string, number>(),
  authorize: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(state.request) }));
vi.mock("next-intl/server", () => ({ getLocale: () => Promise.resolve("en") }));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("@/env", () => ({ env: { APP_MODE: "cloud", BASE_URL: "http://localhost:4105", NODE_ENV: "test" } }));
vi.mock("@/core/di", () => ({
  getAuthService: () => ({
    isMcpApiKeyValid: () => Promise.resolve(true),
    resolveMcpCredentialWorkspace: () =>
      Promise.resolve({ credential: "apiKey", email: "member@example.test", companyId: WORKSPACE_ID }),
  }),
  getMcpWorkspaceAccessService: () => ({ isWorkspace: () => Promise.resolve(true) }),
  getAuthorizeMcpConnectionInteractor: () => ({ invoke: state.authorize }),
  getRecordAgentFirstCallInteractor: () => ({ invoke: () => Promise.resolve({ ok: true, data: { recorded: false } }) }),
}));

import { FREE_PLAN_USAGE_LIMITS } from "@/core/commercial/plan-catalog";
import { ApiRateLimitService } from "@/ee/subscription/api-rate-limit.service";
import { IntegrationRequestLimiter } from "@/ee/subscription/integration-request-limiter";

import {
  ACCOUNT_TOOL_CALLS_PER_MINUTE,
  ANONYMOUS_DISCOVERY_MESSAGES_PER_MINUTE,
  createMcpRoute,
} from "../mcp-route-utils";

const ran = vi.fn();
const workspaceTool: McpTool = {
  name: "workspace_tool",
  title: "Workspace tool",
  description: "Runs in a workspace.",
  inputSchema: z.object({}),
  execute: () => {
    ran();
    return Promise.resolve("ran");
  },
};
const accountTool: McpTool = { ...workspaceTool, name: "account_tool", scope: "account" };

const freePlanLimiter = () =>
  new IntegrationRequestLimiter(
    new ApiRateLimitService(
      {
        incrementWindowsUnscoped: (_companyId, windows, units) =>
          Promise.resolve(
            windows.map(({ window }) => {
              const count = (state.counted.get(window) ?? 0) + units;
              state.counted.set(window, count);
              return { window, count };
            }),
          ),
        pruneWindowsUnscoped: () => Promise.resolve(),
      } satisfies ApiRateLimitRepo,
      () => Promise.resolve(FREE_PLAN_USAGE_LIMITS),
    ),
  );

const messages = (count: number, method: string, params: object = {}) =>
  Array.from({ length: count }, (_, id) => ({ jsonrpc: "2.0", id, method, params }));
const toolCalls = (count: number, name = "workspace_tool") => messages(count, "tools/call", { name, arguments: {} });

function sender(credential: Record<string, string>, workspaceId?: string) {
  const handler = createMcpRoute({ test: [workspaceTool] }, [accountTool]);
  return async (body: unknown) => {
    state.request = {};
    return handler(
      new Request("http://localhost:4105/api/v1/mcp", {
        method: "POST",
        headers: {
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.7",
          ...credential,
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      workspaceId,
    );
  };
}

async function answers(response: Response) {
  return (await response.text()).split("\n").filter((line) => line.startsWith("data: ")).length;
}

beforeEach(() => {
  state.counted.clear();
  state.authorize.mockReset().mockImplementation(async () => {
    await freePlanLimiter().admit(WORKSPACE_ID);
    return { ok: true, data: true };
  });
  ran.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("several messages in one signed-in request", () => {
  const signedIn = { "x-api-key": "valid" };

  it("counts each tool call toward the plan's limit", async () => {
    const send = sender(signedIn);

    expect(await answers(await send(toolCalls(3)))).toBe(3);
    expect(state.counted.get("minute")).toBe(3);

    const pings = messages(2, "ping").map((ping) => ({ ...ping, id: `ping-${ping.id}` }));
    expect(await answers(await send([...toolCalls(2), ...pings]))).toBe(4);
    expect(state.counted.get("minute")).toBe(5);

    await send(messages(4, "tools/list"));
    expect(state.counted.get("minute")).toBe(5);
  });

  it("refuses all calls of a request that goes past the plan's limit", async () => {
    const send = sender(signedIn);
    state.counted.set("minute", FREE_PLAN_USAGE_LIMITS.apiRequestsPerMinute - 1);

    const refused = await send(toolCalls(2));

    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(ran).not.toHaveBeenCalled();
  });

  it.each([
    ["on their own", undefined, []],
    ["next to another message", undefined, [{ jsonrpc: "2.0", id: "ping", method: "ping" }]],
    ["at a workspace's own address", WORKSPACE_ID, []],
  ])("counts account tool calls %s toward the account's limit", async (_label, workspaceId, others) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    state.authorize.mockResolvedValue({ ok: true, data: true });
    const send = sender(signedIn, workspaceId);

    for (let sent = 0; sent < ACCOUNT_TOOL_CALLS_PER_MINUTE; sent += 10)
      await answers(await send([...toolCalls(10, "account_tool"), ...others]));
    expect(ran).toHaveBeenCalledTimes(ACCOUNT_TOOL_CALLS_PER_MINUTE);

    const refused = await send([...toolCalls(1, "account_tool"), ...others]);
    expect(refused.headers.get("retry-after")).toBe("2");
    expect(ran).toHaveBeenCalledTimes(ACCOUNT_TOOL_CALLS_PER_MINUTE);
  });

  it.each([
    ["the shared address", undefined],
    ["a workspace's own address", WORKSPACE_ID],
  ])("takes 20 messages at %s and refuses 21 before anything runs or counts", async (_label, workspaceId) => {
    const send = sender(signedIn, workspaceId);

    expect(await answers(await send(toolCalls(20)))).toBe(20);
    ran.mockClear();
    state.counted.clear();

    for (const body of [toolCalls(21), messages(21, "ping")]) {
      const refused = await send(body);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ jsonrpc: "2.0", id: null, error: { code: -32600 } });
    }
    expect(ran).not.toHaveBeenCalled();
    expect(state.counted.size).toBe(0);
  });

  it.each([
    ["the shared address", undefined],
    ["a workspace's own address", WORKSPACE_ID],
  ])("answers a body that is not JSON at %s with a parse error", async (_label, workspaceId) => {
    const send = sender(signedIn, workspaceId);

    for (const body of ["{", "", "not json"]) {
      const refused = await send(body);
      expect(refused.status).toBe(400);
      expect(refused.headers.get("content-type")).toBe("application/json");
      expect(await refused.json()).toMatchObject({ jsonrpc: "2.0", id: null, error: { code: -32700 } });
    }
    expect(state.counted.size).toBe(0);
  });
});

describe("several messages in one request without a credential", () => {
  it("takes ten and refuses eleven with a JSON-RPC error", async () => {
    const send = sender({});

    expect(await answers(await send(messages(2, "tools/list")))).toBe(2);
    expect(await answers(await send(messages(10, "ping")))).toBe(10);

    const refused = await send(messages(11, "tools/list"));
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ jsonrpc: "2.0", id: null, error: { code: -32600 } });
  });

  it("counts each message toward the limit per address", async () => {
    const send = sender({});

    for (let sent = 0; sent < ANONYMOUS_DISCOVERY_MESSAGES_PER_MINUTE; sent += 10)
      expect((await send(messages(10, "ping"))).status, `message ${sent}`).toBe(200);

    const limited = await send(messages(5, "ping"));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(1);
  });

  it("still asks for a sign-in when the body is not JSON", async () => {
    expect((await sender({})("{")).status).toBe(401);
  });
});
