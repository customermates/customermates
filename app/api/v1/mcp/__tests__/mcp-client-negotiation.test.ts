import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_VIEW_KEY } from "@/core/data-view/data-view-keys";
import { createMockUser } from "@/tests/helpers/mock-user";
import { createMockDiModule, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

const WORKSPACE_ID = "0b7c8e9a-1d2e-4f30-8a4b-5c6d7e8f9a0b";
const mockUser = createMockUser({ displayLanguage: "de" });
const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud",
  ADDRESS_LOOKUP_URL: "",
  BASE_URL: "http://localhost:4105",
  NODE_ENV: "test",
  BETTER_AUTH_SECRET: "0".repeat(32),
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: () => Promise.resolve({ raw: (key: string) => key }) }));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/features/mcp-tools/mcp-workspace-slug", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  mcpWorkspaceSlug: () => Promise.resolve("acme"),
}));
vi.mock("@/core/di", () => ({
  ...createMockDiModule(() => mockUser),
  getAuthService: () => ({
    isMcpApiKeyValid: () => Promise.resolve(true),
    resolveMcpCredentialWorkspace: () =>
      Promise.resolve({ companyId: WORKSPACE_ID, credential: "apiKey", email: "member@example.test" }),
  }),
  getGetSubscriptionInteractor: () => ({ invoke: () => Promise.resolve({ ok: false }) }),
  getAuthorizeMcpConnectionInteractor: () => ({ invoke: () => Promise.resolve({ ok: true, data: true }) }),
  getRecordAgentFirstCallInteractor: () => ({ invoke: () => Promise.resolve({ ok: true, data: { recorded: false } }) }),
  getOperatorAccessService: () => ({ isReadEligible: () => Promise.resolve(false) }),
  getManageDataViewsInteractor: () => ({
    invoke: (input: object) => Promise.resolve({ ok: true, data: { ...input, link: VIEW_LINK } }),
  }),
}));

import { DELETE as closeDirectory, GET as openDirectory, POST as serveDirectory } from "@/app/api/mcp/directory/route";

import { DELETE as closeMain, GET as openMain, POST as serveMain } from "../route";
import { DELETE as closeWorkspace, GET as openWorkspace, POST as serveWorkspace } from "../w/[workspaceId]/route";

const VIEW_UPDATE = {
  action: "update",
  surfaceKey: "records:10000000-0000-4000-8000-000000000101",
  viewKey: ALL_VIEW_KEY,
  state: { filters: [{ field: "dealIds", operator: "hasSome" }], viewMode: "card" },
};
const VIEW_LINK = `/records/10000000-0000-4000-8000-000000000101?view=${ALL_VIEW_KEY}`;

type Serve = (request: Request) => Promise<Response>;

const atWorkspace =
  (serve: typeof serveWorkspace): Serve =>
  (request) =>
    serve(request, { params: Promise.resolve({ workspaceId: WORKSPACE_ID }) });

const ENDPOINTS: Array<[string, string, Record<string, Serve>]> = [
  ["the main address", "/api/v1/mcp", { GET: openMain, POST: serveMain, DELETE: closeMain }],
  [
    "the directory edition",
    "/api/v1/mcp/directory",
    { GET: openDirectory, POST: serveDirectory, DELETE: closeDirectory },
  ],
  [
    "a workspace's own address",
    `/api/v1/mcp/w/${WORKSPACE_ID}`,
    { GET: atWorkspace(openWorkspace), POST: atWorkspace(serveWorkspace), DELETE: atWorkspace(closeWorkspace) },
  ],
];
const CLIENTS = [
  ["negotiates by itself", "auto", "2026-07-28"],
  ["knows only the earlier handshake", "legacy", LATEST_PROTOCOL_VERSION],
] as const;

async function connect(
  path: string,
  serve: Record<string, Serve>,
  mode: "auto" | "legacy",
  headers: Record<string, string>,
) {
  const sent: string[] = [];
  let previous: Promise<unknown> = Promise.resolve();
  const client = new Client({ name: "negotiation-test", version: "1" }, { versionNegotiation: { mode } });
  const transport = new StreamableHTTPClientTransport(new URL(`http://localhost:4105${path}`), {
    requestInit: { headers },
    fetch: (url, init) => {
      const request = new Request(url, init);
      const answer = previous.then(async () => {
        if (request.method === "POST") sent.push(((await request.clone().json()) as { method: string }).method);
        return serve[request.method](request);
      });
      previous = answer.catch(() => undefined);
      return answer;
    },
  });
  await client.connect(transport);
  return { client, sent };
}

describe.each(ENDPOINTS)("the official client at %s", (_label, path, serve) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(CLIENTS)(
    "works through tools, prompts, resources and completion when it %s",
    async (_client, mode, version) => {
      const { client, sent } = await connect(path, serve, mode, { "x-api-key": "test" });

      expect(client.getNegotiatedProtocolVersion()).toBe(version);
      expect(sent[0]).toBe(mode === "auto" ? "server/discover" : "initialize");
      expect(sent.includes("initialize")).toBe(mode === "legacy");
      expect(client.getServerVersion()?.name).toBe("Customermates");
      expect(client.getInstructions()).toContain("get_workspace_context");
      expect(client.getServerCapabilities()).toMatchObject({ tools: {}, prompts: {}, resources: {}, completions: {} });

      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toContain("query_crm_records");
      const { prompts } = await client.listPrompts();
      expect(prompts.map((prompt) => prompt.name)).toEqual(["get-started", "setup-from-template"]);
      const { resources } = await client.listResources();
      expect(resources.find((resource) => resource.uri === "templates://client-tracker")?.title).toBe(
        "Kundenverwaltung",
      );
      const { resourceTemplates } = await client.listResourceTemplates();
      expect(resourceTemplates).toHaveLength(3);

      const template = await client.readResource({ uri: "templates://client-tracker" });
      expect(JSON.stringify(template.contents)).toContain("Kundenverwaltung");
      const prompt = await client.getPrompt({
        name: "setup-from-template",
        arguments: { template: "client-tracker", workspace: "acme" },
      });
      expect(JSON.stringify(prompt.messages)).toContain("acme");
      const unknownTemplate = {
        code: mode === "auto" ? -32602 : -32603,
        message: expect.stringContaining("This template is not available in this workspace."),
      };
      await expect(client.readResource({ uri: "templates://nope" })).rejects.toMatchObject(unknownTemplate);
      await expect(
        client.getPrompt({ name: "setup-from-template", arguments: { template: "nope" } }),
      ).rejects.toMatchObject(unknownTemplate);
      const byPrompt = await client.complete({
        ref: { type: "ref/prompt", name: "setup-from-template" },
        argument: { name: "template", value: "client-t" },
      });
      expect(byPrompt.completion.values).toEqual(["client-tracker"]);
      const byResource = await client.complete({
        ref: { type: "ref/resource", uri: "templates://{slug}" },
        argument: { name: "slug", value: "sales-p" },
      });
      expect(byResource.completion.values).toEqual(["sales-pipeline"]);

      const called = await client.callTool({ name: "manage_data_views", arguments: VIEW_UPDATE });
      expect(called.isError).toBeFalsy();
      expect(called.structuredContent).toEqual({ ...VIEW_UPDATE, link: `http://localhost:4105/w/acme${VIEW_LINK}` });
      await client.close();
    },
    60_000,
  );
});

describe.each(ENDPOINTS.slice(0, 2))("the official client without a sign-in at %s", (_label, path, serve) => {
  it.each(CLIENTS)(
    "reads the lists and is sent to the sign-in for a call when it %s",
    async (_client, mode, version) => {
      const { client } = await connect(path, serve, mode, {});

      expect(client.getNegotiatedProtocolVersion()).toBe(version);
      expect((await client.listTools()).tools.length).toBeGreaterThan(10);
      await expect(client.callTool({ name: "search_docs", arguments: { query: "import" } })).rejects.toThrow();
      await client.close();
    },
    60_000,
  );
});
