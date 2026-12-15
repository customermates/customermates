import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

const calls = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), setup: vi.fn(), status: vi.fn() }));

vi.mock("@/core/di", () => ({
  getListAccountWorkspacesInteractor: () => ({ invoke: calls.list }),
  getCreateWorkspaceInteractor: () => ({ invokeForAgent: calls.create }),
  getStartAgentWorkspaceSetupInteractor: () => ({ invoke: calls.setup }),
  getGetWorkspaceSetupStatusInteractor: () => ({ invoke: calls.status }),
}));

import { createZodError } from "@/core/validation/validation.utils";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { mcpToolResultText } from "@/features/mcp-tools/mcp-tool";
import { mcpToolInputSchema } from "@/features/mcp-tools/mcp-workspace-argument";
import { ALL_MCP_TOOLS, mcpAlwaysOnToolsForAppMode } from "@/features/mcp-tools/tool-registry";

import {
  createWorkspaceTool,
  directoryCreateWorkspaceTool,
  directoryListWorkspacesTool,
  getWorkspaceSetupStatusTool,
  listWorkspacesTool,
} from "../account-workspace.mcp-tools";

describe("account workspace MCP tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("are account tools without the per-call workspace argument, offered whatever toolset is chosen", () => {
    for (const tool of [listWorkspacesTool, createWorkspaceTool]) {
      expect(tool.scope).toBe("account");
      expect(Object.keys((mcpToolInputSchema(tool) as z.ZodObject).shape)).not.toContain("workspace");
    }
    expect(ALL_MCP_TOOLS).toEqual(expect.arrayContaining([listWorkspacesTool, createWorkspaceTool]));
    expect(mcpAlwaysOnToolsForAppMode("cloud")).toEqual(
      expect.arrayContaining([listWorkspacesTool, createWorkspaceTool]),
    );
    expect(mcpAlwaysOnToolsForAppMode("self-hosted")).toContain(listWorkspacesTool);
    expect(mcpAlwaysOnToolsForAppMode("self-hosted")).not.toContain(createWorkspaceTool);
    expect(mcpAlwaysOnToolsForAppMode("self-hosted")).not.toContain(getWorkspaceSetupStatusTool);
    expect(Object.keys((mcpToolInputSchema(getWorkspaceSetupStatusTool) as z.ZodObject).shape)).toEqual(["workspace"]);
  });

  it("returns the account's workspaces with their plan facts", async () => {
    const data = {
      canCreateWorkspace: true,
      workspaces: [
        {
          name: "Acme",
          slug: "acme",
          companyId: "company-a",
          role: "Admin",
          isAdmin: true,
          setUp: true,
          records: 3,
          usable: true,
          unavailableReason: null,
          unavailableExplanation: null,
          plan: {
            plan: "pro",
            onFreePlan: false,
            trialDaysLeft: 6,
            lostOnFree: [],
            keepsItRunning: null,
            choosePlanUrl: "https://app.example/w/acme/settings/billing",
          },
        },
      ],
    };
    calls.list.mockResolvedValue({ ok: true, data });

    const result = await listWorkspacesTool.execute();

    expect(result).toMatchObject({ structuredContent: data });
    expect(listWorkspacesTool.outputSchema.safeParse(data).success).toBe(true);
    expect(mcpToolResultText(result)).toContain("choosePlanUrl");
  });

  it("creates a workspace with name, team size and language and returns its slug", async () => {
    calls.create.mockResolvedValue({ ok: true, data: { companyId: "company-n", slug: "new-co", trial: true } });
    const input = createWorkspaceTool.inputSchema.parse({ name: " New Co ", teamSize: "small", displayLanguage: "de" });

    const result = await createWorkspaceTool.execute(input);

    expect(calls.create).toHaveBeenCalledWith({ name: "New Co", teamSize: "small", displayLanguage: "de" });
    expect(result).toMatchObject({ structuredContent: { slug: "new-co", trial: true, setup: null } });
    expect(calls.setup).not.toHaveBeenCalled();
  });

  it("starts the Mate setup of the new workspace from a description and the answers the agent knows", async () => {
    calls.create.mockResolvedValue({ ok: true, data: { companyId: "company-n", slug: "new-co", trial: true } });
    calls.setup.mockResolvedValue({ ok: true, data: { setupId: "setup-1", status: "planning" } });
    const input = createWorkspaceTool.inputSchema.parse({
      name: "Alpine Studio",
      teamSize: "solo",
      displayLanguage: "de",
      description: "We design websites for small hotels.",
      workWith: "clients",
      pricing: "fixedPrice",
      exampleRecords: false,
    });

    const result = await createWorkspaceTool.execute(input);

    expect(calls.setup).toHaveBeenCalledWith({
      companyId: "company-n",
      description: "We design websites for small hotels.",
      teamSize: "solo",
      locale: "de",
      workWith: "clients",
      pricing: "fixedPrice",
      exampleRecords: false,
    });
    expect(result).toMatchObject({
      structuredContent: { slug: "new-co", setup: { status: "planning", setupId: "setup-1", reason: null } },
    });
    expect(
      createWorkspaceTool.outputSchema.safeParse((result as { structuredContent: unknown }).structuredContent).success,
    ).toBe(true);
  });

  it("keeps the new workspace and names the reason when the setup cannot start", async () => {
    calls.create.mockResolvedValue({ ok: true, data: { companyId: "company-n", slug: "new-co", trial: false } });
    calls.setup.mockResolvedValue({
      ok: false,
      error: createZodError("Mate is not included in this plan.", [], { error: CustomErrorCode.permissionDenied }),
    });

    const result = await createWorkspaceTool.execute(
      createWorkspaceTool.inputSchema.parse({ name: "Second", teamSize: "solo", description: "A bakery." }),
    );

    expect(result).toMatchObject({
      structuredContent: { slug: "new-co", setup: { status: "notStarted", setupId: null } },
    });
    expect(JSON.stringify(result)).toContain("Mate is not included in this plan.");
  });

  it("explains a second workspace without a plan as a missing plan for Mate, with the link to choose one", async () => {
    calls.create.mockResolvedValue({ ok: true, data: { companyId: "company-n", slug: "second-co", trial: false } });
    calls.setup.mockResolvedValue({
      ok: false,
      error: createZodError("Connecting channels requires an active subscription.", [], {
        entitlement: "paidSubscriptionRequired",
      }),
    });

    const result = await createWorkspaceTool.execute(
      createWorkspaceTool.inputSchema.parse({ name: "Second", teamSize: "solo", description: "A bakery." }),
    );

    const content = createWorkspaceTool.outputSchema.parse(
      (result as { structuredContent: unknown }).structuredContent,
    );
    expect(content.choosePlanUrl).toMatch(/\/w\/second-co\/settings\/billing$/);
    expect(content.setup?.reason).toContain("no active plan and no trial, so Mate cannot build it");
    expect(content.setup?.reason).toContain(content.choosePlanUrl);
    expect(content.setup?.reason).not.toMatch(/Validation error|channels|✖/);
  });

  it("returns no plan link for a workspace that starts with the trial", async () => {
    calls.create.mockResolvedValue({ ok: true, data: { companyId: "company-n", slug: "new-co", trial: true } });

    const result = await createWorkspaceTool.execute(
      createWorkspaceTool.inputSchema.parse({ name: "New", teamSize: "solo" }),
    );

    expect(result).toMatchObject({ structuredContent: { trial: true, choosePlanUrl: null } });
  });

  it("starts no setup when the workspace itself could not be created", async () => {
    calls.create.mockResolvedValue({
      ok: false,
      error: createZodError("Email not verified.", [], { error: CustomErrorCode.emailNotVerified }),
    });

    const result = await createWorkspaceTool.execute(
      createWorkspaceTool.inputSchema.parse({ name: "X", teamSize: "solo", description: "A bakery." }),
    );

    expect(result).toMatchObject({
      failure: { issues: [expect.objectContaining({ customCode: "emailNotVerified" })] },
    });
    expect(calls.setup).not.toHaveBeenCalled();
  });

  it("reads a planned setup without starting anything and stays marked read-only", async () => {
    calls.status.mockResolvedValue({
      ok: true,
      data: {
        available: true,
        setup: {
          status: "planned",
          plan: { status: "completed", error: null },
          currentPhase: null,
          phases: [],
          knowledgeBase: null,
          finishedAt: null,
        },
      },
    });

    const result = await getWorkspaceSetupStatusTool.execute();

    expect(result).toMatchObject({ structuredContent: { status: "planned", phases: [] } });
    expect(calls.status).toHaveBeenCalledExactlyOnceWith();
    expect(calls.setup).not.toHaveBeenCalled();
    expect(getWorkspaceSetupStatusTool.annotations.readOnlyHint).toBe(true);
  });

  it("passes failed phases of the build through with their errors", async () => {
    calls.status.mockResolvedValue({
      ok: true,
      data: {
        available: true,
        setup: {
          status: "failed",
          plan: { status: "completed", error: null },
          currentPhase: null,
          phases: [
            { key: "dataModel", status: "failed", error: "spendCap", attempts: 2, startedAt: null, finishedAt: null },
          ],
          knowledgeBase: null,
          finishedAt: null,
        },
      },
    });

    expect(await getWorkspaceSetupStatusTool.execute()).toMatchObject({
      structuredContent: { status: "failed", phases: [{ phase: "dataModel", status: "failed", error: "spendCap" }] },
    });
  });

  it("reports the setup progress in a compact form", async () => {
    calls.status.mockResolvedValue({
      ok: true,
      data: {
        available: true,
        setup: {
          status: "building",
          plan: { status: "completed", error: null },
          currentPhase: "views",
          phases: [
            { key: "dataModel", status: "completed", error: null, attempts: 1, startedAt: null, finishedAt: null },
            { key: "views", status: "running", error: null, attempts: 1, startedAt: null, finishedAt: null },
          ],
          knowledgeBase: { pagesPlanned: 4, pagesWritten: 1 },
          finishedAt: null,
        },
      },
    });

    const result = await getWorkspaceSetupStatusTool.execute();

    expect(result).toMatchObject({
      structuredContent: {
        available: true,
        reason: null,
        status: "building",
        currentPhase: "views",
        phases: [
          { phase: "dataModel", status: "completed", error: null },
          { phase: "views", status: "running", error: null },
        ],
      },
    });

    calls.status.mockResolvedValue({ ok: true, data: { available: false, reason: "configured", setup: null } });
    expect(await getWorkspaceSetupStatusTool.execute()).toMatchObject({
      structuredContent: { available: false, reason: "configured", status: null, phases: [] },
    });
  });

  it("refuses an unknown team size before anything is created", () => {
    expect(createWorkspaceTool.inputSchema.safeParse({ name: "X", teamSize: "huge" }).success).toBe(false);
  });

  it("returns the typed refusal of the creation as a tool failure", async () => {
    calls.create.mockResolvedValue({
      ok: false,
      error: createZodError("You can create up to 3 workspaces in 24 hours.", [], {
        error: CustomErrorCode.workspaceDailyLimitReached,
        kind: "rate_limit",
      }),
    });

    const result = await createWorkspaceTool.execute(
      createWorkspaceTool.inputSchema.parse({ name: "X", teamSize: "solo" }),
    );

    expect(result).toMatchObject({
      failure: { issues: [expect.objectContaining({ customCode: CustomErrorCode.workspaceDailyLimitReached })] },
    });
  });
});

describe("account workspace MCP tools in the directory edition", () => {
  const PROMOTION = /trialDaysLeft|keepsItRunning|lostOnFree|choosePlanUrl|settings\/billing/u;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists workspaces with the plan id and free-plan flag only", async () => {
    const plan = {
      plan: "pro",
      onFreePlan: false,
      trialDaysLeft: 2,
      lostOnFree: [{ kind: "routines", count: 1 }],
      keepsItRunning: "pro",
      choosePlanUrl: "https://app.example/w/acme/settings/billing",
    };
    const workspace = {
      name: "Acme",
      slug: "acme",
      companyId: "company-a",
      role: "Admin",
      isAdmin: true,
      setUp: true,
      records: 3,
      usable: true,
      unavailableReason: null,
      unavailableExplanation: null,
    };
    calls.list.mockResolvedValue({
      ok: true,
      data: { canCreateWorkspace: true, workspaces: [{ ...workspace, plan }] },
    });

    const result = await directoryListWorkspacesTool.execute();

    const expected = {
      canCreateWorkspace: true,
      workspaces: [{ ...workspace, plan: { plan: "pro", onFreePlan: false } }],
    };
    expect(result).toEqual({ text: expect.any(String), structuredContent: expected });
    expect(directoryListWorkspacesTool.outputSchema.safeParse(expected).success).toBe(true);
    expect(mcpToolResultText(result)).not.toMatch(PROMOTION);
    expect(directoryListWorkspacesTool.description).not.toMatch(PROMOTION);
    expect(directoryListWorkspacesTool.description).toContain("https://customermates.com/en/pricing");
  });

  it("points a second workspace without a plan to the pricing page, not to billing", async () => {
    calls.create.mockResolvedValue({ ok: true, data: { companyId: "company-n", slug: "second-co", trial: false } });
    calls.setup.mockResolvedValue({
      ok: false,
      error: createZodError("Connecting channels requires an active subscription.", [], {
        entitlement: "paidSubscriptionRequired",
      }),
    });

    const result = await directoryCreateWorkspaceTool.execute(
      directoryCreateWorkspaceTool.inputSchema.parse({ name: "Second", teamSize: "solo", description: "A bakery." }),
    );

    const content = directoryCreateWorkspaceTool.outputSchema.parse(
      (result as { structuredContent: unknown }).structuredContent,
    );
    expect(content).toMatchObject({ trial: false, pricingUrl: "https://customermates.com/en/pricing" });
    expect(content.setup?.reason).toContain("no active plan and no trial, so Mate cannot build it");
    expect(content.setup?.reason).toContain("What each plan includes: https://customermates.com/en/pricing");
    expect(mcpToolResultText(result)).not.toMatch(PROMOTION);
    expect(directoryCreateWorkspaceTool.description).not.toMatch(PROMOTION);
  });

  it("returns no pricing link for a workspace that starts with the trial", async () => {
    calls.create.mockResolvedValue({ ok: true, data: { companyId: "company-n", slug: "new-co", trial: true } });

    const result = await directoryCreateWorkspaceTool.execute(
      directoryCreateWorkspaceTool.inputSchema.parse({ name: "New", teamSize: "solo" }),
    );

    expect(result).toMatchObject({ structuredContent: { trial: true, pricingUrl: null } });
    expect(JSON.stringify(result)).not.toContain("choosePlanUrl");
  });

  it("keeps the default tools' descriptions and outputs", () => {
    expect(listWorkspacesTool.description).toContain("choosePlanUrl");
    expect(createWorkspaceTool.description).toContain("choosePlanUrl");
    expect(Object.keys((createWorkspaceTool.outputSchema as z.ZodObject).shape)).toContain("choosePlanUrl");
  });
});
