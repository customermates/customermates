import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { buildAgentSystemPrompt } from "@/ee/agent-chat/system-prompt";
import { requiresApproval } from "@/ee/agent-chat/gated-tools";
import { internalToolIdentity } from "@/ee/agent-chat/tool-identity";
import { ALL_MCP_TOOLS } from "@/features/mcp-tools/tool-registry";
import {
  buildMcpServerInstructions,
  GET_STARTED_PROMPT,
  MCP_CLIENT_CONFIRMATION_INSTRUCTION,
} from "@/features/mcp-tools/server-instructions";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

const MCP_SERVER_INSTRUCTIONS = buildMcpServerInstructions(ALL_MCP_TOOLS.map(({ name }) => name));
const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

const chatPrompt = buildAgentSystemPrompt({
  userName: "Ada Lovelace",
  locale: "en",
  surface: "chat",
});

const toolByName = (name: string) => ALL_MCP_TOOLS.find((tool) => tool.name === name);

const gatedAtRuntime = (name: string, input: unknown = {}) => {
  const tool = toolByName(name);
  if (!tool) throw new Error(`unknown tool in approval wording test: ${name}`);
  return requiresApproval(internalToolIdentity(name), { annotations: tool.annotations }, input);
};

describe("agent approval wording matches runtime behaviour", () => {
  it("never claims a tool asks for approval when it does not", () => {
    const claimed = ["send_email", "send_chat_message", "mutate_crm_record"];
    const promised = claimed.filter((name) => chatPrompt.includes(name) && /approval/i.test(chatPrompt));
    for (const name of promised) {
      const namedInApprovalParagraph = chatPrompt
        .split("\n")
        .some((line) => line.includes(name) && /require a fresh explicit approval/.test(line));
      if (namedInApprovalParagraph) expect(gatedAtRuntime(name), `${name} is promised an approval`).toBe(true);
    }
  });

  it("keeps record deletion gated and both send tools immediate", () => {
    expect(gatedAtRuntime("mutate_crm_record", { mutation: { action: "delete" } })).toBe(true);
    expect(gatedAtRuntime("send_email")).toBe(false);
    expect(gatedAtRuntime("send_chat_message")).toBe(false);
  });

  it("gives a turn's hold on outbound messages both to the approval offer and to the tool that executes", () => {
    const workflow = read("workflows/agent-turn.ts");
    const tools = read("ee/agent-chat/agent-tools.ts");
    const fromTurnModel = "agentModelHoldsOutboundMessages(payload.turnBudget.modelSpec)";

    expect(workflow.split(fromTurnModel)).toHaveLength(3);
    expect(workflow).toContain(`holdOutbound: ${fromTurnModel},`);
    expect(workflow).toMatch(/requiresApprovalOnSurface\([^;]*?surface,\s*\{ holdOutbound \},\s*\)/);
    expect(tools).toMatch(/requiresApprovalOnSurface\([^;]*?surface, \{\s*holdOutbound: deps\.holdOutbound,\s*\}\)/);
    expect(tools).toMatch(
      /const held = await heldAgentAction\([^;]*?input, surface, \{\s*holdOutbound: deps\.holdOutbound,\s*\}\);\s*if \(held\) return \{ ok: false, result: held \};\s*const approvalContext/,
    );
  });

  it("tells the model that the send tools deliver on call", () => {
    expect(chatPrompt).toMatch(/send_email and send_chat_message deliver to a real recipient the moment you call them/);
    expect(chatPrompt).toMatch(/save_message_draft/);
  });

  it("tells the hosted assistant, and only the hosted assistant, that calling raises the approval", () => {
    const instruction = "Approval is requested by calling the tool";
    expect(chatPrompt).toContain(instruction);
    expect(MCP_SERVER_INSTRUCTIONS).not.toContain(instruction);
    expect(GET_STARTED_PROMPT).not.toContain(instruction);

    const definitions = read("features/mcp-tools/server-instructions.ts").match(
      /Approval is requested by calling the tool/g,
    );
    expect(definitions).toHaveLength(1);
    expect(read("ee/agent-chat/system-prompt.ts")).not.toContain(instruction);
  });

  it("requires authorization before public MCP calls without promising a hosted approval pause", () => {
    expect(MCP_SERVER_INSTRUCTIONS).toContain(MCP_CLIENT_CONFIRMATION_INSTRUCTION);
    expect(GET_STARTED_PROMPT).toContain(MCP_CLIENT_CONFIRMATION_INSTRUCTION);
    expect(MCP_CLIENT_CONFIRMATION_INSTRUCTION).toContain("runs immediately");
    expect(MCP_CLIENT_CONFIRMATION_INSTRUCTION).toContain("never stops it to ask anyone");
    expect(MCP_CLIENT_CONFIRMATION_INSTRUCTION).toContain("Get your user's confirmation yourself");
    expect(MCP_CLIENT_CONFIRMATION_INSTRUCTION).toContain(
      "before a call that deletes, sends, or reaches outside the workspace",
    );
    expect(chatPrompt).not.toContain(MCP_CLIENT_CONFIRMATION_INSTRUCTION);
  });

  it("no longer instructs the hosted assistant to ask permission in prose instead of calling", () => {
    expect(chatPrompt).not.toMatch(/Confirm with the user before/);
  });

  it("warns an unattended run that approvals will be declined, and does not warn an attended one", () => {
    const routinePrompt = buildAgentSystemPrompt({
      userName: "Ada Lovelace",
      locale: "en",
      surface: "routine",
    });
    expect(routinePrompt).toMatch(/declined automatically rather than granted/);
    expect(chatPrompt).not.toMatch(/declined automatically rather than granted/);
  });

  it("keeps the shipped approval docs consistent with the runtime", () => {
    for (const locale of CONTENT_LOCALES) {
      const docs = read(`content/docs/${locale}/app-assistant.mdx`);
      const table = docs.slice(docs.indexOf("| "), docs.indexOf("\n\n", docs.indexOf("| ")));
      expect(table, `${locale} always-asks table`).not.toMatch(/Sending an email or chat message|E-Mail oder Chat-Nachricht senden/);
    }
  });
});
