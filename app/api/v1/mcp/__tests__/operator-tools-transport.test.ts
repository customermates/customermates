import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OperatorActor } from "@/core/decorators/operator-context";
import type { BillingUsageLedger } from "@/ee/operator/get/get-operator-billing-usage.repo";
import type { OperatorReadEvent } from "@/ee/operator/operator-read-audit.repo";

const state = vi.hoisted(() => ({
  integrationActor: vi.fn<() => Promise<OperatorActor | null>>(),
  interactiveActor: vi.fn<() => Promise<OperatorActor | null>>(),
  ledgerReads: vi.fn<() => Promise<BillingUsageLedger>>(),
  recordRead: vi.fn<(read: OperatorReadEvent) => Promise<void>>(),
}));

vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("@/env", () => ({ env: { APP_MODE: "cloud", BASE_URL: "http://localhost:4105" } }));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve({ raw: (key: string) => `localized:${key}` }),
}));
vi.mock("@/core/di", async () => {
  const { OperatorAccessService } = await import("@/ee/operator/operator-access.service");
  const { GetOperatorBillingUsageInteractor } = await import("@/ee/operator/get/get-operator-billing-usage.interactor");
  const session = {
    session: { id: "api-key-session", expiresAt: new Date(Date.now() + 60_000) },
    user: { id: "auth-id", email: "member@example.invalid" },
  };
  const authService = {
    isMcpApiKeyValid: () => Promise.resolve(true),
    isIntegrationCredentialRequest: () => Promise.resolve(true),
    getSession: () => Promise.resolve(session),
    getInteractiveSession: () => Promise.resolve(null),
    resolveMcpCredentialWorkspace: () =>
      Promise.resolve({ credential: "apiKey", email: session.user.email, companyId: null, agentJobKey: null }),
  };
  const accessService = new OperatorAccessService(authService as never, {
    findAuthorizedActorUnscoped: state.interactiveActor,
    findAuthorizedIntegrationActorUnscoped: state.integrationActor,
  });

  return {
    getAuthService: () => authService,
    getAuthorizeMcpConnectionInteractor: () => ({ invoke: () => Promise.resolve({ ok: true, data: true }) }),
    getRecordAgentFirstCallInteractor: () => ({
      invoke: () => Promise.resolve({ ok: true, data: { recorded: false } }),
    }),
    getOperatorAccessService: () => accessService,
    getGetOperatorBillingUsageInteractor: () =>
      new GetOperatorBillingUsageInteractor(
        {
          readBillingUsageLedgerUnscoped: state.ledgerReads,
          readWorkspaceMeasurementsUnscoped: () => Promise.resolve(new Map()),
          countAccountsWithoutWorkspaceUnscoped: () => Promise.resolve({ total: 0, confirmed: 0 }),
        },
        { recordReadUnscoped: state.recordRead },
      ),
  };
});

import { createMcpRoute } from "../mcp-route-utils";
import { MCP_OPERATOR_TOOLS } from "@/features/mcp-tools/tool-registry";
import { mcpToolOutputJsonSchema } from "@/features/mcp-tools/tool-definitions";
import { listUsersTool } from "@/features/mcp-tools/workspace.mcp-tools";

const OPERATOR: OperatorActor = {
  authUserId: "auth-id",
  userId: "00000000-0000-4000-8000-000000000001",
  companyId: "00000000-0000-4000-8000-000000000002",
  email: "operator@example.invalid",
};

async function rpc(handler: (request: Request) => Promise<Response>, method: string, params?: unknown) {
  const response = await handler(
    new Request("http://localhost:4105/api/v1/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "x-api-key": "test",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
    }),
  );
  const text = await response.text();
  const data = response.headers.get("content-type")?.includes("application/json")
    ? JSON.parse(text)
    : text
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>)
        .at(-1);

  return { response, data: data as { result?: Record<string, unknown>; error?: Record<string, unknown> } };
}

async function toolNames(handler: (request: Request) => Promise<Response>) {
  const listed = await rpc(handler, "tools/list");
  return ((listed.data.result?.tools ?? []) as Array<{ name: string }>).map((tool) => tool.name);
}

function handler() {
  return createMcpRoute({ workspace: [listUsersTool] }, [], "/api/v1/mcp", undefined, MCP_OPERATOR_TOOLS);
}

beforeEach(() => {
  state.integrationActor.mockReset().mockResolvedValue(null);
  state.interactiveActor.mockReset().mockResolvedValue(null);
  state.ledgerReads.mockReset().mockResolvedValue({ workspaces: [], intervals: [], recordingStartedAt: null });
  state.recordRead.mockReset().mockResolvedValue(undefined);
});

const USAGE_ARGUMENTS = { month: "2026-09", reason: "Monthly invoice for September" };

describe("operator MCP tools", () => {
  it("keeps get_operator_usage out of tools/list for a caller who is not a platform operator", async () => {
    const names = await toolNames(handler());

    expect(names).toContain("list_users");
    expect(names).not.toContain("get_operator_usage");
  });

  it("refuses a direct call from a non-operator because the tool is not registered for them", async () => {
    const called = await rpc(handler(), "tools/call", { name: "get_operator_usage", arguments: USAGE_ARGUMENTS });

    expect(called.data.result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: expect.stringContaining("Tool get_operator_usage not found") }],
    });
    expect(state.ledgerReads).not.toHaveBeenCalled();
  });

  it("lists the tool for a platform operator and serves the usage through the shared interactor", async () => {
    state.integrationActor.mockResolvedValue(OPERATOR);
    const route = handler();

    expect(await toolNames(route)).toContain("get_operator_usage");

    const called = await rpc(route, "tools/call", { name: "get_operator_usage", arguments: USAGE_ARGUMENTS });

    expect(called.data.result?.isError).toBeUndefined();
    expect(called.data.result?.structuredContent).toMatchObject({ month: "2026-09", workspaces: [] });
    expect(state.ledgerReads).toHaveBeenCalledOnce();
  });

  it("tells workspaces of one owner apart by companyId, label and ownerEmail in the output schema and result", async () => {
    state.integrationActor.mockResolvedValue(OPERATOR);
    const owned = (companyId: string) => ({
      companyId,
      workspaceLabel: `owner@example.invalid · ${companyId.slice(0, 8)}`,
      ownerEmail: "owner@example.invalid",
      ownerFirstName: "Olivia",
      ownerLanguage: "en" as const,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      deletedAt: null,
      seatsRecordedFrom: null,
      channelsRecordedFrom: null,
      activeSeats: 1,
      connectedChannels: 0,
      subscription: null,
    });
    state.ledgerReads.mockResolvedValue({
      workspaces: [owned("10000000-0000-4000-8000-000000000001"), owned("20000000-0000-4000-8000-000000000002")],
      intervals: [],
      recordingStartedAt: null,
    });
    const route = handler();

    const listed = await rpc(route, "tools/list");
    const tool = (listed.data.result?.tools as Array<{ name: string; outputSchema?: unknown }>).find(
      (entry) => entry.name === "get_operator_usage",
    );
    expect(tool?.outputSchema).toMatchObject({ properties: { workspaces: { type: "array" } } });
    expect(mcpToolOutputJsonSchema(MCP_OPERATOR_TOOLS[0])).toMatchObject({
      properties: {
        workspaces: {
          items: {
            properties: {
              companyId: { type: "string" },
              workspaceLabel: { type: "string" },
              ownerEmail: { anyOf: [{ type: "string" }, { type: "null" }] },
            },
            required: expect.arrayContaining(["companyId", "workspaceLabel", "ownerEmail"]),
          },
        },
      },
    });

    const called = await rpc(route, "tools/call", { name: "get_operator_usage", arguments: USAGE_ARGUMENTS });
    const workspaces = (called.data.result?.structuredContent as { workspaces: Record<string, unknown>[] }).workspaces;
    expect(
      workspaces.map(({ companyId, workspaceLabel, ownerEmail }) => ({ companyId, workspaceLabel, ownerEmail })),
    ).toEqual([
      {
        companyId: "10000000-0000-4000-8000-000000000001",
        workspaceLabel: "owner@example.invalid · 10000000",
        ownerEmail: "owner@example.invalid",
      },
      {
        companyId: "20000000-0000-4000-8000-000000000002",
        workspaceLabel: "owner@example.invalid · 20000000",
        ownerEmail: "owner@example.invalid",
      },
    ]);
    expect(workspaces[0]).toMatchObject({ ownerFirstName: "Olivia", ownerLanguage: "en" });
  });

  it("rejects the call server-side with the operator guard when access is revoked after listing", async () => {
    state.integrationActor.mockResolvedValueOnce(OPERATOR).mockResolvedValue(null);
    const route = handler();

    expect(await toolNames(route)).toContain("get_operator_usage");

    state.integrationActor.mockResolvedValueOnce(OPERATOR).mockResolvedValue(null);
    const called = await rpc(route, "tools/call", { name: "get_operator_usage", arguments: USAGE_ARGUMENTS });

    expect(called.data.result).toMatchObject({
      isError: true,
      _meta: { failure: { kind: "authorization" } },
    });
    expect(state.ledgerReads).not.toHaveBeenCalled();
  });

  it("still records the read event when an existing caller sends no reason", async () => {
    state.integrationActor.mockResolvedValue(OPERATOR);

    await rpc(handler(), "tools/call", { name: "get_operator_usage", arguments: { month: "2026-09" } });

    expect(state.recordRead).toHaveBeenCalledOnce();
    expect(state.recordRead).toHaveBeenCalledWith(expect.objectContaining({ action: "operator.billing_usage.read" }));
  });

  it("records one read event with the stated reason for every usage call", async () => {
    state.integrationActor.mockResolvedValue(OPERATOR);
    const route = handler();

    await rpc(route, "tools/call", { name: "get_operator_usage", arguments: USAGE_ARGUMENTS });

    expect(state.recordRead).toHaveBeenCalledOnce();
    expect(state.recordRead).toHaveBeenCalledWith({
      action: "operator.billing_usage.read",
      targetCompanyId: null,
      reason: "Monthly invoice for September",
      metadata: { month: "2026-09" },
    });
  });

  it("returns no usage when the read event cannot be written", async () => {
    state.integrationActor.mockResolvedValue(OPERATOR);
    state.recordRead.mockRejectedValue(new Error("audit store unavailable"));

    const called = await rpc(handler(), "tools/call", { name: "get_operator_usage", arguments: USAGE_ARGUMENTS });

    expect(called.data.result?.isError).toBe(true);
    expect(called.data.result?.structuredContent).toBeUndefined();
  });

  it("never exposes a write path in the operator toolset", () => {
    for (const tool of MCP_OPERATOR_TOOLS) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(tool.name).toMatch(/^get_/);
    }
  });
});
