import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { resolveDerivedToken } from "@/core/content/derived-tokens";
import { buildMcpServerCard } from "@/features/mcp-tools/server-card";
import {
  MCP_GET_STARTED_PROMPT_INFO,
  MCP_SERVER_INFO,
  MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO,
} from "@/features/mcp-tools/server-metadata";

import { REPO_ROOT } from "./walk";

describe("public MCP server card", () => {
  it("publishes definitions without running tools or publishing their implementation", () => {
    const execute = vi.fn(() => "private workspace data");
    const card = buildMcpServerCard([
      {
        name: "example",
        title: "Example",
        description: "A public tool definition",
        inputSchema: z.object({ value: z.string().transform((value) => value.length) }),
        outputSchema: z.object({ length: z.number() }),
        annotations: { readOnlyHint: true },
        execute,
      },
    ]);

    expect(execute).not.toHaveBeenCalled();
    expect(JSON.stringify(card)).not.toContain("private workspace data");
    expect(card.serverInfo).toEqual(MCP_SERVER_INFO);
    expect(card.authentication).toEqual({ required: true, schemes: ["oauth2", "apiKey"] });
    expect(card.resources).toEqual([]);
    expect(card.prompts).toEqual([MCP_GET_STARTED_PROMPT_INFO, MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO]);
    expect(card.tools[0]).not.toHaveProperty("execute");
    expect(card.tools[0].inputSchema).toMatchObject({
      type: "object",
      properties: { value: { type: "string" } },
      required: ["value"],
      additionalProperties: false,
    });
    expect(card.tools[0].outputSchema).toMatchObject({
      type: "object",
      properties: { length: { type: "number" } },
    });
  });

  it("keeps the checked-in public card current with every tool the cloud offers", async () => {
    const { ALL_MCP_TOOLS, cloudMcpTools, countMcpTools } = await import("@/features/mcp-tools/tool-registry");
    const stored = JSON.parse(readFileSync(join(REPO_ROOT, "public/.well-known/mcp/server-card.json"), "utf8"));

    expect(countMcpTools(stored.tools)).toBe(Number(resolveDerivedToken("mcp.tools.cloud")));
    expect(stored, "Public metadata drifted; run yarn mcp:generate-card").toEqual(
      buildMcpServerCard(cloudMcpTools(ALL_MCP_TOOLS)),
    );
  }, 120_000);

  it("keeps the registry manifest on the same remote endpoint and icon as the server", () => {
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, "server.json"), "utf8"));

    expect(manifest.title).toBe(MCP_SERVER_INFO.name);
    expect(manifest.icons).toEqual(MCP_SERVER_INFO.icons);
    expect(manifest.remotes).toEqual([expect.objectContaining({ url: "https://customermates.com/api/v1/mcp" })]);
    expect(manifest._meta["io.modelcontextprotocol.registry/publisher-provided"].serverCard).toBe(
      "https://customermates.com/.well-known/mcp/server-card.json",
    );
  });
});
