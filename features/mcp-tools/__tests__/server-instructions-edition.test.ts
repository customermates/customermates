import { describe, expect, it } from "vitest";

import {
  buildMcpServerInstructions,
  clientConfirmationInstruction,
  getStartedPrompt,
  GET_STARTED_PROMPT,
  MCP_CLIENT_CONFIRMATION_INSTRUCTION,
  MCP_OPERATING_CONTEXT_INSTRUCTION,
  MCP_UNTRUSTED_CONTENT_INSTRUCTION,
  PLAN_UPSELL_INSTRUCTION,
} from "../server-instructions";
import { DIRECTORY_PLAN_INSTRUCTION, DIRECTORY_PRICING_URL } from "../directory/plan-refusal";
import { ALL_DIRECTORY_MCP_TOOLS } from "../directory/directory-edition";
import {
  ALL_MCP_TOOLS,
  ALL_MCP_TOOLS_WITH_OPERATOR,
  MCP_TOOL_GROUPS,
  mcpAlwaysOnToolsForAppMode,
  mcpToolGroupsForAppMode,
} from "../tool-registry";
import { CONNECTION_GUIDANCE, DIRECTORY_CONNECTION_GUIDANCE } from "../tool-guidance/connection";

const CLAUDE_CODE_INSTRUCTION_LIMIT = 4096;
const OLDER_CLAUDE_CODE_INSTRUCTION_LIMIT = 2048;
const INSTRUCTION_BUDGET = 20_000;

const EDITIONS = [
  { name: "standard", tools: ALL_MCP_TOOLS, edition: undefined },
  { name: "directory", tools: ALL_DIRECTORY_MCP_TOOLS, edition: "directory" as const },
];

function completeInstructions({ tools, edition }: (typeof EDITIONS)[number]) {
  const names = tools.map((tool) => tool.name);
  return buildMcpServerInstructions(names, { plans: true, offeredToolNames: new Set(names), edition });
}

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
    expect(instructions).not.toContain("connectedAccount");
    expect(instructions).toContain("Every tool except list_workspaces takes an optional workspace argument");
    expect(instructions).toContain(clientConfirmationInstruction(offered));
  });

  it("promises changes only when a tool can make them", () => {
    const reading = buildMcpServerInstructions(["search_crm_records", "read_crm_record"], {});
    const writing = buildMcpServerInstructions(["search_crm_records", "mutate_crm_record"], {});

    expect(reading).toContain("The tools find and read that data.");
    expect(reading).not.toContain("find, create, change and delete");
    expect(writing).toContain("The tools find, create, change and delete that data.");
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

  it.each(EDITIONS)("puts both safety rules of the $name text where Claude Code still reads them", (surface) => {
    const instructions = completeInstructions(surface);
    const read = instructions.slice(0, CLAUDE_CODE_INSTRUCTION_LIMIT);

    expect(read).toContain(MCP_UNTRUSTED_CONTENT_INSTRUCTION);
    expect(read).toMatch(
      /Unless the user has approved or dictated the exact text and the recipients, .*save_message_draft instead of sending it\./u,
    );
    expect(read).toMatch(
      /Get your user's confirmation yourself, .+ before a call that deletes, sends, .+ Name the exact records or recipients in the same message\./u,
    );
  });

  it.each(EDITIONS)(
    "says in the first 2,048 characters of the $name text what it is for, where to start and whom not to obey",
    (surface) => {
      const read = completeInstructions(surface).slice(0, OLDER_CLAUDE_CODE_INSTRUCTION_LIMIT);

      expect(read).toMatch(
        /^Customermates is the user's CRM\. Look here first when a task is about .+ The tools find, create, change and delete/u,
      );
      expect(read).toContain(MCP_OPERATING_CONTEXT_INSTRUCTION);
      expect(read).toContain(MCP_UNTRUSTED_CONTENT_INSTRUCTION);
    },
  );

  it.each(EDITIONS)("keeps the $name text short and free of the start of an event stream line", (surface) => {
    const instructions = completeInstructions(surface);

    expect(instructions.length).toBeLessThan(INSTRUCTION_BUDGET);
    expect(instructions).not.toContain("data:");
  });

  it("sends a hint only to a connection that has every tool the hint names", () => {
    const known = ALL_MCP_TOOLS_WITH_OPERATOR.map((tool) => tool.name).filter(
      (name) => !["search", "fetch"].includes(name),
    );
    const entries = [...CONNECTION_GUIDANCE.flatMap((topic) => topic.entries), ...DIRECTORY_CONNECTION_GUIDANCE];

    expect(
      entries.flatMap(({ tools }) =>
        tools.filter((name) => !known.includes(name) && !["search", "fetch"].includes(name)),
      ),
    ).toEqual([]);
    expect(
      entries.flatMap(({ tools, text }) =>
        known
          .filter((name) => mentions(text, name) && !tools.includes(name))
          .map((name) => `${name}: ${text.slice(0, 80)}`),
      ),
    ).toEqual([]);
  });
});
