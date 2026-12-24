import "dotenv/config";

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildMcpServerCard } from "@/features/mcp-tools/server-card";
import { ALL_MCP_TOOLS, cloudMcpTools } from "@/features/mcp-tools/tool-registry";
import { ALL_DIRECTORY_MCP_TOOLS } from "@/features/mcp-tools/directory/directory-edition";
import { MCP_DIRECTORY_LISTING_DESCRIPTION } from "@/features/mcp-tools/server-metadata";

const directory = join(process.cwd(), "public", ".well-known", "mcp");
const card = buildMcpServerCard(cloudMcpTools(ALL_MCP_TOOLS));
const directoryCard = buildMcpServerCard(cloudMcpTools(ALL_DIRECTORY_MCP_TOOLS), {
  description: MCP_DIRECTORY_LISTING_DESCRIPTION,
});

mkdirSync(join(directory, "directory"), { recursive: true });
writeFileSync(join(directory, "server-card.json"), `${JSON.stringify(card, null, 2)}\n`);
writeFileSync(join(directory, "directory", "server-card.json"), `${JSON.stringify(directoryCard, null, 2)}\n`);
console.log(`MCP server card generated: ${card.tools.length} tool definitions, no tool execution`);
console.log(`MCP directory edition card generated: ${directoryCard.tools.length} tool definitions, no tool execution`);
