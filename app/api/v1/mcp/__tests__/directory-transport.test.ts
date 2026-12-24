import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { createMockDiModule, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();
const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud" as "cloud" | "self-hosted",
  ADDRESS_LOOKUP_URL: "",
  BASE_URL: "http://localhost:4105",
  NODE_ENV: "test",
  BETTER_AUTH_SECRET: "0".repeat(32),
}));
const auth = vi.hoisted(() => ({ valid: true }));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve({ raw: (key: string) => key }),
}));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/di", () => ({
  ...createMockDiModule(() => mockUser),
  getAuthService: () => ({
    isMcpApiKeyValid: () => Promise.resolve(auth.valid),
    resolveMcpCredentialWorkspace: () =>
      Promise.resolve({ companyId: WORKSPACE_ID, credential: "apiKey", email: "member@example.test" }),
  }),
  getAuthorizeMcpConnectionInteractor: () => ({ invoke: () => Promise.resolve({ ok: true, data: true }) }),
  getRecordAgentFirstCallInteractor: () => ({ invoke: () => Promise.resolve({ ok: true, data: { recorded: false } }) }),
  getOperatorAccessService: () => ({ isReadEligible: () => Promise.resolve(true) }),
  getMcpWorkspaceAccessService: () => ({ isWorkspace: () => Promise.resolve(true) }),
}));

const WORKSPACE_ID = "0b7c8e9a-1d2e-4f30-8a4b-5c6d7e8f9a0b";

const PERSONAL_ACCOUNT_TOOLS = [
  "send_chat_message",
  "get_social_posts",
  "get_social_post_engagement",
  "get_social_profile",
  "manage_social_relations",
  "publish_social_post",
  "comment_on_social_post",
  "linkedin_search_sales_leads",
  "linkedin_search_sales_companies",
  "linkedin_get_sales_search_parameters",
  "linkedin_manage_sales_lists",
];

type Tool = { name: string; description: string; inputSchema: { properties?: Record<string, { enum?: string[] }> } };
type RpcReply = { result?: Record<string, unknown>; error?: { message: string } };

function requestBody(method: string, id: number, params?: Record<string, unknown>) {
  return {
    jsonrpc: "2.0",
    id,
    method,
    params:
      method === "initialize"
        ? {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "directory-transport-test", version: "1" },
          }
        : (params ?? {}),
  };
}

type Handler = (request: Request) => Response | Promise<Response>;

async function rpc(
  handler: Handler,
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = { "x-api-key": "test" },
): Promise<{ status: number; reply?: RpcReply; response: Response }> {
  const response = await handler(
    new Request(`http://localhost:4105${path}`, {
      method: "POST",
      headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
  if (response.status !== 200) return { status: response.status, response };
  const text = await response.text();
  const reply = response.headers.get("content-type")?.includes("application/json")
    ? (JSON.parse(text) as RpcReply)
    : text
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => JSON.parse(line.slice(6)) as RpcReply)
        .at(-1);
  return { status: response.status, reply, response };
}

async function listedTools(handler: Handler, path: string): Promise<Tool[]> {
  const { reply, response } = await rpc(handler, path, requestBody("tools/list", 2));
  expect(response.headers.get("content-type")).toBe("application/json");
  return (reply?.result?.tools ?? []) as Tool[];
}

describe("the directory edition MCP endpoint", () => {
  beforeEach(() => {
    vi.resetModules();
    mockEnv.APP_MODE = "cloud";
    auth.valid = true;
  });

  it("lists no chat, social, LinkedIn or WhatsApp tool and no operator tool", async () => {
    const { POST } = await import("@/app/api/mcp/directory/route");

    const names = (await listedTools(POST, "/api/v1/mcp/directory")).map((tool) => tool.name);

    expect(names).toEqual(
      expect.arrayContaining([
        "query_crm_records",
        "send_email",
        "save_message_draft",
        "manage_webhooks",
        "manage_team",
      ]),
    );
    for (const name of PERSONAL_ACCOUNT_TOOLS) expect(names, name).not.toContain(name);
    expect(names).not.toContain("get_operator_usage");
  }, 60_000);

  it("serves the same edition when the public URL arrives rewritten to the handler's own path", async () => {
    const { POST } = await import("@/app/api/mcp/directory/route");

    const names = (await listedTools(POST, "/api/mcp/directory")).map((tool) => tool.name);

    expect(names).toContain("send_email");
    expect(names).not.toContain("send_chat_message");
  }, 60_000);

  it("offers only email channels for connecting an account", async () => {
    const { POST } = await import("@/app/api/mcp/directory/route");

    const connect = (await listedTools(POST, "/api/v1/mcp/directory")).find(
      (tool) => tool.name === "connect_messaging_account",
    );

    expect(connect?.inputSchema.properties?.channel?.enum).toEqual(["google", "outlook", "imap"]);
  }, 60_000);

  it("describes the email limit and the held actions on the listed tools", async () => {
    const { POST } = await import("@/app/api/mcp/directory/route");
    const tools = await listedTools(POST, "/api/v1/mcp/directory");
    const byName = (name: string) => tools.find((tool) => tool.name === name);

    expect(byName("send_email")?.description).toContain("at most 10 recipients");
    for (const name of [
      "manage_webhooks",
      "manage_data_views",
      "manage_connected_accounts",
      "manage_routines",
      "manage_rules",
      "schedule_meeting",
      "manage_team",
    ]) {
      expect(byName(name)?.description, name).toContain("confirmationToken");
      expect(byName(name)?.inputSchema.properties, name).toHaveProperty("confirmationToken");
    }
  }, 60_000);

  it("tells the client which actions the server holds and does not claim nothing is gated", async () => {
    const { POST } = await import("@/app/api/mcp/directory/route");

    const { reply } = await rpc(POST, "/api/v1/mcp/directory", requestBody("initialize", 1));
    const instructions = String(reply?.result?.instructions);

    expect(reply?.result?.serverInfo).toMatchObject({ name: "Customermates" });
    expect(instructions).toContain("This connection holds a few actions on the server");
    expect(instructions).not.toContain("Nothing here is gated");
    for (const absent of ["send_chat_message", "publish_social_post", "linkedin_manage_sales_lists", "social, docs"])
      expect(instructions, absent).not.toContain(absent);
  }, 60_000);

  it("refuses ?toolsets=social as an unknown toolset", async () => {
    const { POST } = await import("@/app/api/mcp/directory/route");

    const { status, response } = await rpc(POST, "/api/v1/mcp/directory?toolsets=social", requestBody("tools/list", 2));

    expect(status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_toolsets", unknown: ["social"] });
  }, 60_000);

  it("points an unauthenticated client to the edition's own protected resource metadata", async () => {
    auth.valid = false;
    const { POST } = await import("@/app/api/mcp/directory/route");

    const { status, response } = await rpc(POST, "/api/v1/mcp/directory", requestBody("tools/call", 3), {
      "x-api-key": "stale",
    });

    expect(status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      'Bearer resource_metadata="http://localhost:4105/.well-known/oauth-protected-resource/api/v1/mcp/directory"',
    );
  }, 60_000);

  it("does not exist on a self-hosted instance", async () => {
    mockEnv.APP_MODE = "self-hosted";
    const { POST } = await import("@/app/api/mcp/directory/route");

    const { status } = await rpc(POST, "/api/v1/mcp/directory", requestBody("tools/list", 2));

    expect(status).toBe(404);
  });

  it("leaves the default endpoint with every tool, the default send_email and the default instructions", async () => {
    const { POST } = await import("../route");
    const tools = await listedTools(POST, "/api/v1/mcp");
    const names = tools.map((tool) => tool.name);

    expect(names).toEqual(expect.arrayContaining(PERSONAL_ACCOUNT_TOOLS));
    expect(tools.find((tool) => tool.name === "send_email")?.description).not.toContain("at most 10 recipients");
    for (const name of ["manage_webhooks", "manage_routines", "manage_rules", "schedule_meeting", "manage_team"]) {
      expect(tools.find((tool) => tool.name === name)?.inputSchema.properties, name).not.toHaveProperty(
        "confirmationToken",
      );
    }
    const { reply } = await rpc(POST, "/api/v1/mcp", requestBody("initialize", 1));
    expect(String(reply?.result?.instructions)).toContain("Nothing here is gated");
  }, 60_000);
});
