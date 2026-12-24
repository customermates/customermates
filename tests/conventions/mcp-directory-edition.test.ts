import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";
import { describe, expect, it } from "vitest";

import type { McpTool } from "@/features/mcp-tools/mcp-tool";

import { PLAN_IDS } from "@/core/commercial/plan-catalog";
import { MCP_DIRECTORY_ENDPOINT_PATH, MCP_DIRECTORY_ROUTE_PATH } from "@/features/auth/mcp-resource";
import { buildMcpServerCard } from "@/features/mcp-tools/server-card";
import { MCP_DIRECTORY_LISTING_DESCRIPTION } from "@/features/mcp-tools/server-metadata";
import {
  buildMcpServerInstructions,
  MCP_CLIENT_CONFIRMATION_INSTRUCTION,
  TOOL_APPROVAL_INSTRUCTION,
} from "@/features/mcp-tools/server-instructions";
import { ALL_MCP_TOOLS, cloudMcpTools } from "@/features/mcp-tools/tool-registry";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT } from "./walk";

const directoryTools = async () =>
  (await import("@/features/mcp-tools/directory/directory-edition")).ALL_DIRECTORY_MCP_TOOLS;

const MODEL_DIRECTIVES: readonly RegExp[] = [
  /\buse (this|it|them)\b/i,
  /\b(call|calls|calling|called|invoke|invoking)\b/i,
  /\byou\b|\byour\b|\byourself\b/i,
  /\b(do not|don't|never|always|should|prefer|instead)\b/i,
  /\bnext\b/i,
];

function descriptions(tool: McpTool): string[] {
  const found: string[] = [tool.description];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (key === "description" && typeof value === "string") found.push(value);
      else visit(value);
    }
  };
  visit(z.toJSONSchema(tool.inputSchema, { target: "draft-07", io: "input", unrepresentable: "any" }));
  return found;
}

describe("MCP directory edition", () => {
  it("keeps the checked-in edition card current with the edition's tools and listing sentence", async () => {
    const stored = JSON.parse(readFileSync(join(REPO_ROOT, "public/.well-known/mcp/directory/server-card.json"), "utf8"));

    expect(stored.tools.map(({ name }: McpTool) => name)).not.toContain("lookup_address");
    expect(stored, "Edition card drifted; run yarn mcp:generate-card").toEqual(
      buildMcpServerCard(cloudMcpTools(await directoryTools()), { description: MCP_DIRECTORY_LISTING_DESCRIPTION }),
    );
  }, 120_000);

  it("keeps the edition's registry manifest on its own endpoint, card and listing sentence", () => {
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, "server.directory.json"), "utf8"));
    const meta = manifest._meta["io.modelcontextprotocol.registry/publisher-provided"];

    expect(manifest.remotes).toEqual([expect.objectContaining({ url: "https://customermates.com/api/v1/mcp/directory" })]);
    expect(meta.serverCard).toBe("https://customermates.com/.well-known/mcp/directory/server-card.json");
    expect(meta.scope).toBe(MCP_DIRECTORY_LISTING_DESCRIPTION);
    expect(manifest.description.length).toBeLessThanOrEqual(100);
  });

  it("serves the public edition URL through a rewrite to a handler outside the versioned REST tree", () => {
    const config = readFileSync(join(REPO_ROOT, "next.config.ts"), "utf8");

    expect(config).toContain(
      `{ source: "${MCP_DIRECTORY_ENDPOINT_PATH}", destination: "${MCP_DIRECTORY_ROUTE_PATH}" }`,
    );
    expect(existsSync(join(REPO_ROOT, "app/api/mcp/directory/route.ts"))).toBe(true);
    expect(existsSync(join(REPO_ROOT, "app/api/v1/mcp/directory/route.ts"))).toBe(false);
  });

  it("names the scope of the listed edition in one sentence", () => {
    for (const phrase of ["sends email", "team, roles, routines and webhooks", "does not send chat messages"])
      expect(MCP_DIRECTORY_LISTING_DESCRIPTION).toContain(phrase);
    expect(MCP_DIRECTORY_LISTING_DESCRIPTION.split(/[.!?](\s|$)/).filter((part) => part.trim()).length).toBe(1);
  });

  it("describes its replaced tools without naming another tool or steering the model", async () => {
    const tools = await directoryTools();
    const names = tools.map((tool) => tool.name).filter((name) => !["search", "fetch"].includes(name));
    const offences = tools.flatMap((tool) =>
      descriptions(tool).flatMap((text) => [
        ...names.filter((name) => name !== tool.name && new RegExp(`\\b${name}\\b`).test(text)).map((name) => `${tool.name} names ${name}`),
        ...MODEL_DIRECTIVES.filter((pattern) => pattern.test(text)).map((pattern) => `${tool.name} matches ${pattern}`),
      ]),
    );

    expect(offences).toEqual([]);
  });

  it("carries no upgrade prompt or billing link anywhere on the edition's card or instructions", async () => {
    const tools = await directoryTools();
    const card = JSON.stringify(buildMcpServerCard(tools, { description: MCP_DIRECTORY_LISTING_DESCRIPTION }));
    const instructions = buildMcpServerInstructions(
      tools.map((tool) => tool.name),
      { edition: "directory", plans: true },
    );
    const PROMOTION = /trialDaysLeft|keepsItRunning|lostOnFree|choosePlanUrl|settings\/billing/u;

    expect(card).not.toMatch(PROMOTION);
    expect(instructions).not.toMatch(PROMOTION);
    expect(JSON.stringify(buildMcpServerCard(ALL_MCP_TOOLS))).toMatch(/keepsItRunning/u);
  });

  it("says that a tool needs a plan without naming a plan or what it includes", async () => {
    const paid = PLAN_IDS.filter((id) => id !== "free").map((id) => id.charAt(0).toUpperCase() + id.slice(1));
    const PLANS = new RegExp(`\\b(${paid.join("|")}|Free plans?|[Pp]aid plans?)\\b`, "u");
    const naming = (tools: readonly McpTool[]) =>
      tools.filter((tool) => descriptions(tool).some((text) => PLANS.test(text))).map(({ name }) => name);

    expect(naming(await directoryTools())).toEqual([]);
    expect(naming(ALL_MCP_TOOLS)).toEqual(
      expect.arrayContaining(["connect_messaging_account", "manage_connected_accounts", "manage_forms", "schedule_meeting"]),
    );
  });

  it("marks irreversible sends, cancellation and overwrites as destructive in both editions", async () => {
    const destructive = ["send_email", "request_support", "cancel_crm_operation", "manage_record_files", "manage_forms"];
    for (const tools of [await directoryTools(), ALL_MCP_TOOLS]) {
      const byName = new Map(tools.map((tool) => [tool.name, tool]));
      for (const name of destructive) expect(byName.get(name)?.annotations, name).toMatchObject({ destructiveHint: true });
    }
  });

  it("gives every writing tool of this edition the hints of what it can do, and names each one that is stricter", async () => {
    const tools = await directoryTools();
    const writing = tools.filter(({ annotations }) => !annotations?.readOnlyHint);
    const additive = writing.filter(({ annotations }) => !annotations?.destructiveHint);
    const inside = writing.filter(({ annotations }) => !annotations?.openWorldHint);
    const stricter = tools.flatMap((tool) => {
      const standard = ALL_MCP_TOOLS.find(({ name }) => name === tool.name)?.annotations ?? {};
      return Object.entries(tool.annotations ?? {})
        .filter(([hint, value]) => standard[hint] !== value)
        .map(([hint, value]) => `${tool.name} ${hint} ${value}`);
    });

    expect(
      additive.map(({ name }) => name).sort(),
      "Only a tool that adds and never overwrites, moves or removes stays out of DIRECTORY_DESTRUCTIVE_TOOLS",
    ).toEqual(["connect_messaging_account", "create_workspace"]);
    expect(
      inside.map(({ name }) => name).sort(),
      "A tool that sends something out, or decides what somebody outside can open, needs openWorldHint; a record in a list that already has a public link does not count",
    ).toEqual([
      "cancel_crm_operation",
      "configure_record_model",
      "create_workspace",
      "discard_message_draft",
      "import_crm_records",
      "manage_conversation_records",
      "manage_record_detail_layout",
      "manage_record_files",
      "manage_roles",
      "manage_wiki_pages",
      "mutate_crm_record",
      "resume_crm_operation",
      "save_message_draft",
      "update_messaging_thread",
      "update_my_profile",
    ]);
    expect(stricter.sort()).toEqual([
      "manage_calendar openWorldHint true",
      "manage_conversation_records destructiveHint true",
      "manage_data_views openWorldHint true",
      "manage_record_detail_layout destructiveHint true",
      "manage_routines openWorldHint true",
      "manage_rules openWorldHint true",
      "manage_trash openWorldHint true",
      "manage_widgets openWorldHint true",
      "move_email_thread destructiveHint true",
      "resume_crm_operation destructiveHint true",
      "save_message_draft destructiveHint true",
      "update_messaging_thread destructiveHint true",
      "update_my_profile destructiveHint true",
    ]);
  });

  it("tells the edition's client about every held action and promises no gate it lacks", async () => {
    const names = (await directoryTools()).map((tool) => tool.name);
    const instructions = buildMcpServerInstructions(names, { edition: "directory" });

    expect(instructions).not.toContain(TOOL_APPROVAL_INSTRUCTION);
    expect(instructions).not.toContain("Nothing here is gated");
    for (const held of ["send_email", "manage_webhooks create", "manage_data_views publish", "manage_connected_accounts disconnect"])
      expect(instructions, held).toContain(held);
    expect(instructions).toContain("confirmationToken");
  });

  it("names every tool with a held action in the section about the edition, in every language", async () => {
    const held = (await directoryTools()).filter(({ description }) => / held: /.test(description)).map(({ name }) => name);
    const unnamed = CONTENT_LOCALES.flatMap((locale) => {
      const page = readFileSync(join(REPO_ROOT, "content/docs", locale, "mcp.mdx"), "utf8");
      const section = page.split("[#directory-edition]")[1]?.split(/^## /m)[0] ?? "";
      return held.filter((name) => !section.includes(`\`${name}\``)).map((name) => `${locale}: ${name}`);
    });

    expect(held.length).toBeGreaterThan(0);
    expect(unnamed, "content/docs/<locale>/mcp.mdx leaves out a tool that asks for a second call").toEqual([]);
  });

  it("keeps the default confirmation instruction word for word", () => {
    expect(buildMcpServerInstructions(ALL_MCP_TOOLS.map(({ name }) => name))).toContain(MCP_CLIENT_CONFIRMATION_INSTRUCTION);
    expect(MCP_CLIENT_CONFIRMATION_INSTRUCTION).toContain(
      "the disconnect and set_sharing actions of manage_connected_accounts, manage_webhooks resend_delivery, send_email, send_chat_message, manage_team, request_support, manage_social_relations invite, publish_social_post, comment_on_social_post, and linkedin_manage_sales_lists save. Name the exact records or recipients in the same message.",
    );
  });
});
