import type { McpTool } from "@/features/mcp-tools/mcp-tool";

import { ALL_MCP_TOOLS, MCP_TOOL_GROUPS } from "@/features/mcp-tools/tool-registry";
import { ALL_DIRECTORY_MCP_TOOLS, DIRECTORY_MCP_TOOL_GROUPS } from "@/features/mcp-tools/directory/directory-edition";
import { buildMcpServerInstructions } from "@/features/mcp-tools/server-instructions";
import { mcpToolDefinitions } from "@/features/mcp-tools/tool-definitions";

const CHARS_PER_TOKEN = 4.1;

const size = (value: unknown) => (value === undefined ? 0 : JSON.stringify(value).length);

function measure(tools: readonly McpTool[], groups: Record<string, McpTool[]>, directory: boolean) {
  const definitions = mcpToolDefinitions(tools);
  const names = definitions.map((definition) => definition.name);
  const instructions = buildMcpServerInstructions(names, {
    plans: true,
    offeredToolNames: new Set(names),
    toolsetKeys: Object.keys(groups).filter((key) => groups[key].length > 0),
    ...(directory ? { edition: "directory" as const } : {}),
  });
  const modelVisible =
    definitions.reduce(
      (sum, definition) =>
        sum +
        size(definition.name) +
        size(definition.title) +
        size(definition.description) +
        size(definition.inputSchema) +
        size(definition.annotations),
      0,
    ) + instructions.length;
  return {
    tools: definitions.length,
    payload: size({ tools: definitions }),
    descriptions: definitions.reduce((sum, definition) => sum + size(definition.description), 0),
    input: definitions.reduce((sum, definition) => sum + size(definition.inputSchema), 0),
    output: definitions.reduce((sum, definition) => sum + size(definition.outputSchema), 0),
    instructions: instructions.length,
    modelVisible,
    tokens: Math.round(modelVisible / CHARS_PER_TOKEN),
    heaviest: definitions
      .map((definition) => ({
        name: definition.name,
        tokens: Math.round(
          (size(definition.description) + size(definition.inputSchema) + size(definition.title)) / CHARS_PER_TOKEN,
        ),
      }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 8),
  };
}

const rows = {
  default: measure(ALL_MCP_TOOLS, MCP_TOOL_GROUPS, false),
  directory: measure(ALL_DIRECTORY_MCP_TOOLS, DIRECTORY_MCP_TOOL_GROUPS, true),
};

const format = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
console.log("| Edition | Tools | tools/list chars | Input schemas | Descriptions | Output schemas | Instructions | Model-visible chars | ≈ Tokens |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const [edition, row] of Object.entries(rows))
  console.log(
    `| ${edition} | ${row.tools} | ${format(row.payload)} | ${format(row.input)} | ${format(row.descriptions)} | ${format(row.output)} | ${format(row.instructions)} | ${format(row.modelVisible)} | ${format(row.tokens)} |`,
  );
for (const [edition, row] of Object.entries(rows))
  console.log(`\n${edition} heaviest: ${row.heaviest.map((tool) => `${tool.name} ${format(tool.tokens)}`).join(", ")}`);
