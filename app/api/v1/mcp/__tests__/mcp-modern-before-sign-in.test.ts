import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { McpTool } from "@/features/mcp-tools/mcp-tool";

import { modernMcp, sendMcp } from "@/tests/helpers/modern-mcp-request";

const WORKSPACE = "6f1c2b9e-4d3a-4b8c-9e7f-0a1b2c3d4e5f";

const auth = vi.hoisted(() => ({
  isMcpApiKeyValid: vi.fn(),
  resolveMcpCredentialWorkspace: vi.fn(),
  authorize: vi.fn(),
}));

vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("@/env", () => ({ env: { BASE_URL: "http://localhost:4105" } }));
vi.mock("@/core/di", () => ({
  getAuthService: () => auth,
  getAuthorizeMcpConnectionInteractor: () => ({ invoke: auth.authorize }),
}));

import { ANONYMOUS_DISCOVERY_MESSAGES_PER_MINUTE, createMcpRoute, PUBLIC_DISCOVERY_METHODS } from "../mcp-route-utils";

const executed = vi.fn();
const echoTool: McpTool = {
  name: "workspace_echo",
  title: "Workspace echo",
  description: "Must not run before the sign-in.",
  inputSchema: z.object({}),
  execute: () => {
    executed();
    return "echo";
  },
};

const route = () => createMcpRoute({ test: [echoTool] });

const anonymous = { credential: {} };

describe("revision 2026-07-28 before sign-in", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("opens exactly the lists an earlier client may read, without asking the auth services", async () => {
    for (const method of ["server/discover", "tools/list"]) {
      expect(PUBLIC_DISCOVERY_METHODS.has(method)).toBe(true);
      expect((await modernMcp(route(), method, {}, anonymous)).status, method).toBe(200);
    }
    expect(auth.isMcpApiKeyValid).not.toHaveBeenCalled();
    expect(auth.authorize).not.toHaveBeenCalled();
  });

  it.each([
    ["tools/call", { name: "workspace_echo", arguments: {} }],
    ["resources/read", { uri: "customermates://wiki/catalog?page=1" }],
    ["prompts/get", { name: "get-started" }],
    ["completion/complete", { ref: { type: "ref/prompt", name: "get-started" }, argument: { name: "a", value: "" } }],
    ["subscriptions/listen", { notifications: {} }],
  ])("keeps %s behind the sign-in, also under the header of an open method", async (method, params) => {
    for (const headers of [{}, { "mcp-method": "tools/list", "mcp-name": undefined }]) {
      const refused = await modernMcp(route(), method, params, { ...anonymous, headers });
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toContain("resource_metadata=");
    }
    expect(executed).not.toHaveBeenCalled();
  });

  it("challenges a wrong credential, and any request at a workspace's own address", async () => {
    auth.isMcpApiKeyValid.mockResolvedValue(false);
    expect((await modernMcp(route(), "tools/list")).status).toBe(401);
    expect((await modernMcp(route(), "server/discover", {}, { ...anonymous, workspaceId: WORKSPACE })).status).toBe(
      401,
    );
  });

  it("refuses an open list above 4 MiB as for an earlier client", async () => {
    const params = { note: "a".repeat(4 * 1024 * 1024) };
    const earlier = Object.entries({
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    });
    const body = { jsonrpc: "2.0", id: 1, method: "tools/list", params };

    const refused = await modernMcp(route(), "tools/list", params, anonymous);

    expect(refused.status).toBe(413);
    expect(refused.reply).toEqual((await sendMcp(route(), body, earlier)).reply);
  });

  it("shares the limit per address with earlier clients", async () => {
    const handler = route();
    const address = { "x-forwarded-for": "203.0.113.9", "x-real-ip": "203.0.113.9" };
    const earlier = Object.entries({
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      ...address,
    });
    const batch = Array.from({ length: 10 }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" }));
    for (let sent = 0; sent < ANONYMOUS_DISCOVERY_MESSAGES_PER_MINUTE; sent += batch.length)
      expect((await sendMcp(handler, batch, earlier)).status).toBe(200);

    const limited = await modernMcp(handler, "tools/list", {}, { ...anonymous, headers: address });

    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).not.toBeNull();
  });
});
