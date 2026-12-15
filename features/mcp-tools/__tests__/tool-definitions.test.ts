import { describe, expect, it } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import type { McpTool } from "../mcp-tool";

import { ALL_MCP_TOOLS_WITH_OPERATOR } from "../tool-registry";
import { ALL_DIRECTORY_MCP_TOOLS } from "../directory/directory-edition";
import { mcpToolInputSchema } from "../mcp-workspace-argument";
import { mcpToolInputJsonSchema, mcpToolOutputJsonSchema } from "../tool-definitions";

async function sdkListing(tools: readonly McpTool[]) {
  const server = new McpServer({ name: "tool-definitions-test", version: "1" });
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: mcpToolInputSchema(tool) as never,
        ...(tool.outputSchema ? { outputSchema: tool.outputSchema as never } : {}),
        annotations: tool.annotations,
      },
      (() => ({ content: [] })) as never,
    );
  }
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "tool-definitions-test", version: "1" });
  await client.connect(clientTransport);
  const { tools: listed } = await client.listTools();
  await client.close();
  return listed;
}

describe("MCP tool definitions", () => {
  it.each([
    ["default", ALL_MCP_TOOLS_WITH_OPERATOR],
    ["directory", ALL_DIRECTORY_MCP_TOOLS],
  ] as const)(
    "start from the same JSON Schemas the MCP SDK derives from the %s edition's zod schemas",
    async (_edition, tools) => {
      const listed = await sdkListing(tools);
      expect(listed.map((tool) => tool.name)).toEqual(tools.map((tool) => tool.name));
      for (const tool of tools) {
        const sdk = listed.find((entry) => entry.name === tool.name);
        expect(sdk?.inputSchema, tool.name).toEqual(mcpToolInputJsonSchema(tool));
        expect(sdk?.outputSchema, tool.name).toEqual(mcpToolOutputJsonSchema(tool));
        expect(sdk?.execution, tool.name).toEqual({ taskSupport: "forbidden" });
      }
    },
    120_000,
  );
});
