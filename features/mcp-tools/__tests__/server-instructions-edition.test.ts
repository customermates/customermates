import { describe, expect, it } from "vitest";

import {
  buildMcpServerInstructions,
  clientConfirmationInstruction,
  getStartedPrompt,
  GET_STARTED_PROMPT,
  MCP_CLIENT_CONFIRMATION_INSTRUCTION,
  MCP_UNTRUSTED_CONTENT_INSTRUCTION,
  PLAN_UPSELL_INSTRUCTION,
} from "../server-instructions";
import { DIRECTORY_PLAN_INSTRUCTION, DIRECTORY_PRICING_URL } from "../directory/plan-refusal";
import { ALL_DIRECTORY_MCP_TOOLS } from "../directory/directory-edition";
import { ALL_MCP_TOOLS, MCP_TOOL_GROUPS, mcpAlwaysOnToolsForAppMode, mcpToolGroupsForAppMode } from "../tool-registry";

const CLAUDE_CODE_INSTRUCTION_LIMIT = 4096;

function editionSurface(appMode: "cloud" | "self-hosted") {
  const groups = mcpToolGroupsForAppMode(appMode);
  const names = [...Object.values(groups).flat(), ...mcpAlwaysOnToolsForAppMode(appMode)].map((tool) => tool.name);
  const toolsetKeys = Object.keys(groups).filter((key) => groups[key].length > 0);
  return { names, offered: new Set(names), toolsetKeys };
}

function mentions(text: string, name: string) {
  return new RegExp(`\\b${name}\\b`, "u").test(text);
}

describe("MCP server instructions per edition", () => {
  it("names no tool a self-hosted server does not offer, in the instructions or the get-started prompt", () => {
    const { names, offered, toolsetKeys } = editionSurface("self-hosted");
    const hidden = ALL_MCP_TOOLS.map((tool) => tool.name).filter((name) => !offered.has(name));
    const instructions = buildMcpServerInstructions(names, { plans: false, offeredToolNames: offered, toolsetKeys });
    const prompt = getStartedPrompt(offered);

    expect(hidden).toEqual(expect.arrayContaining(["create_workspace", "send_email", "manage_routines"]));
    expect(hidden.filter((name) => mentions(instructions, name))).toEqual([]);
    expect(hidden.filter((name) => mentions(prompt, name))).toEqual([]);
    expect(instructions).not.toMatch(/\bMate\b/u);
    expect(instructions).not.toContain("connected accounts");
    expect(instructions).toContain("Every tool except list_workspaces takes an optional workspace argument");
    expect(instructions).toContain(clientConfirmationInstruction(offered));
  });

  it("lists only the toolsets that hold a tool on a self-hosted server", () => {
    const { names, offered, toolsetKeys } = editionSurface("self-hosted");
    const instructions = buildMcpServerInstructions(names, { offeredToolNames: offered, toolsetKeys });
    const empty = Object.keys(MCP_TOOL_GROUPS).filter((key) => !toolsetKeys.includes(key));

    expect(empty).toContain("social");
    const listed = /Toolsets: ([^.]+)\./u.exec(instructions)?.[1].split(", ") ?? [];
    expect(listed).toEqual(toolsetKeys);
  });

  it("keeps the complete Cloud instructions and prompt unchanged", () => {
    const { names, offered, toolsetKeys } = editionSurface("cloud");
    const instructions = buildMcpServerInstructions(names, { plans: true, offeredToolNames: offered, toolsetKeys });

    expect(clientConfirmationInstruction(offered)).toBe(MCP_CLIENT_CONFIRMATION_INSTRUCTION);
    expect(getStartedPrompt(offered)).toBe(GET_STARTED_PROMPT);
    expect(instructions).toContain(MCP_CLIENT_CONFIRMATION_INSTRUCTION);
    expect(instructions).toContain("ask the user before create_workspace");
    expect(instructions).toContain("?toolsets=records,messaging");
    expect(instructions).toContain(PLAN_UPSELL_INSTRUCTION);
  });

  it("gives the directory edition plan facts without trial reminders, upgrade nudges or the billing link", () => {
    const names = ALL_DIRECTORY_MCP_TOOLS.map((tool) => tool.name);
    const instructions = buildMcpServerInstructions(names, {
      plans: true,
      offeredToolNames: new Set(names),
      edition: "directory",
    });
    const plans = instructions.split("\n\n").find((paragraph) => paragraph.startsWith("Plans"));

    expect(plans).toBe(DIRECTORY_PLAN_INSTRUCTION);
    expect(instructions).not.toContain(PLAN_UPSELL_INSTRUCTION);
    expect(plans).toContain(DIRECTORY_PRICING_URL);
    expect(plans).not.toMatch(/trialDaysLeft|keepsItRunning|lostOnFree|choosePlanUrl|upgrade|mention it once/u);
  });

  it.each([
    { name: "standard", tools: ALL_MCP_TOOLS, edition: undefined },
    { name: "directory", tools: ALL_DIRECTORY_MCP_TOOLS, edition: "directory" as const },
  ])("puts both safety rules of the $name text where Claude Code still reads them", (surface) => {
    const names = surface.tools.map((tool) => tool.name);
    const instructions = buildMcpServerInstructions(names, {
      plans: true,
      offeredToolNames: new Set(names),
      edition: surface.edition,
    });
    const read = instructions.slice(0, CLAUDE_CODE_INSTRUCTION_LIMIT);

    expect(read).toContain(MCP_UNTRUSTED_CONTENT_INSTRUCTION);
    expect(read).toMatch(
      /Get your user's confirmation yourself, .+ before a call that deletes, sends, .+ Name the exact records or recipients in the same message\./u,
    );
  });
});
