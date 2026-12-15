import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";

import type { McpTool } from "../mcp-tool";

import { ALL_MCP_TOOLS_WITH_OPERATOR } from "../tool-registry";
import { ALL_DIRECTORY_MCP_TOOLS } from "../directory/directory-edition";
import { mcpToolInputSchema } from "../mcp-workspace-argument";
import { mcpToolDefinition } from "../tool-definitions";

type Fixture = { tool: string; label: string; arguments: Record<string, unknown> };
type Case = { label: string; args: Record<string, unknown> };

const FIXTURES: Fixture[] = JSON.parse(
  readFileSync(join(__dirname, "../../../tests/fixtures/mcp-tool-inputs.json"), "utf8"),
);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}/;

const EDITIONS: Array<[string, readonly McpTool[]]> = [
  ["default", ALL_MCP_TOOLS_WITH_OPERATOR],
  ["directory", ALL_DIRECTORY_MCP_TOOLS],
];

type Leaf = { path: (string | number)[]; value: string };

function stringLeaves(value: unknown, path: (string | number)[] = [], found: Leaf[] = []): Leaf[] {
  if (typeof value === "string") found.push({ path, value });
  else if (Array.isArray(value)) value.forEach((item, index) => stringLeaves(item, [...path, index], found));
  else if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value)) stringLeaves(item, [...path, key], found);
  return found;
}

function withLeaf(args: Record<string, unknown>, path: (string | number)[], next: string): Record<string, unknown> {
  const copy = structuredClone(args);
  let node: Record<string | number, unknown> = copy;
  for (const step of path.slice(0, -1)) node = node[step] as Record<string | number, unknown>;
  node[path[path.length - 1]] = next;
  return copy;
}

function actionValues(tool: McpTool): string[] {
  const action = (mcpToolDefinition(tool).inputSchema.properties as Record<string, { enum?: unknown[] }> | undefined)
    ?.action;
  return (action?.enum ?? []).filter((value): value is string => typeof value === "string");
}

function casesFor(tool: McpTool): Case[] {
  const base: Case[] = [
    { label: "empty", args: {} },
    ...actionValues(tool).map((action) => ({ label: `action ${action}`, args: { action } })),
    ...FIXTURES.filter((fixture) => fixture.tool === tool.name).map((fixture) => ({
      label: fixture.label,
      args: fixture.arguments,
    })),
  ];
  const mutations = base.flatMap(({ label, args }): Case[] => {
    const leaves = stringLeaves(args);
    const uuids = leaves.filter((leaf) => UUID.test(leaf.value)).slice(0, 3);
    const dates = leaves.filter((leaf) => DATE.test(leaf.value)).slice(0, 2);
    const first = leaves[0];
    return [
      { label: `${label} + unknown argument`, args: { ...args, unexpectedArgument: true } },
      { label: `${label} + workspace slug`, args: { ...args, workspace: "tenant-a" } },
      { label: `${label} + empty workspace`, args: { ...args, workspace: "" } },
      { label: `${label} + confirmation token`, args: { ...args, confirmationToken: "token" } },
      { label: `${label} + oversized confirmation token`, args: { ...args, confirmationToken: "t".repeat(201) } },
      ...uuids.map((leaf) => ({
        label: `${label} / ${leaf.path.join(".")} not a uuid`,
        args: withLeaf(args, leaf.path, "not-a-uuid"),
      })),
      ...uuids.map((leaf) => ({
        label: `${label} / ${leaf.path.join(".")} uppercase uuid`,
        args: withLeaf(args, leaf.path, leaf.value.toUpperCase()),
      })),
      ...dates.map((leaf) => ({
        label: `${label} / ${leaf.path.join(".")} impossible date`,
        args: withLeaf(args, leaf.path, leaf.value.replace(DATE, "2026-02-30")),
      })),
      ...dates.map((leaf) => ({
        label: `${label} / ${leaf.path.join(".")} local time`,
        args: withLeaf(args, leaf.path, leaf.value.replace(/(Z|[+-]\d{2}:\d{2})$/, "")),
      })),
      ...(first
        ? [
            {
              label: `${label} / ${first.path.join(".")} NUL`,
              args: withLeaf(args, first.path, `${first.value}\u0000`),
            },
            {
              label: `${label} / ${first.path.join(".")} 100001 chars`,
              args: withLeaf(args, first.path, "x".repeat(100_001)),
            },
          ]
        : []),
    ];
  });
  return [...base, ...mutations];
}

async function accepts(tool: McpTool, args: Record<string, unknown>): Promise<boolean> {
  return (await mcpToolInputSchema(tool).safeParseAsync(args)).success;
}

describe("MCP tool input validation contract", () => {
  it("accepts and rejects the same inputs as before the listing was slimmed", async () => {
    const outcomes: Record<string, string[]> = {};
    for (const [edition, tools] of EDITIONS) {
      for (const tool of tools) {
        const lines: string[] = [];
        for (const { label, args } of casesFor(tool))
          lines.push(`${(await accepts(tool, args)) ? "accept" : "reject"} ${label}`);
        outcomes[`${edition}/${tool.name}`] = lines;
      }
    }

    await expect(`${JSON.stringify(outcomes, null, 2)}\n`).toMatchFileSnapshot(
      "__snapshots__/mcp-input-validation.snap",
    );
  }, 300_000);

  it("advertises input schemas that accept every input the server accepts", async () => {
    const validator = new AjvJsonSchemaValidator();
    const refused: string[] = [];
    for (const [edition, tools] of EDITIONS) {
      for (const tool of tools) {
        const check = validator.getValidator(mcpToolDefinition(tool).inputSchema);
        for (const { label, args } of casesFor(tool)) {
          if (!(await accepts(tool, args))) continue;
          const result = check(args);
          if (!result.valid) refused.push(`${edition}/${tool.name}: ${label}: ${result.errorMessage}`);
        }
      }
    }

    expect(refused).toEqual([]);
  }, 300_000);

  it("keeps the validated schema itself unchanged apart from descriptions", async () => {
    const strip = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(strip);
      if (!node || typeof node !== "object") return node;
      return Object.fromEntries(
        Object.entries(node)
          .filter(([key]) => key !== "description")
          .map(([key, value]) => [key, strip(value)]),
      );
    };
    const shapes: Record<string, string> = {};
    for (const [edition, tools] of EDITIONS) {
      for (const tool of tools) {
        shapes[`${edition}/${tool.name}`] = createHash("sha256")
          .update(
            JSON.stringify(
              strip(
                z.toJSONSchema(mcpToolInputSchema(tool), { target: "draft-07", io: "input", unrepresentable: "any" }),
              ),
            ),
          )
          .digest("hex");
      }
    }

    await expect(`${JSON.stringify(shapes, null, 2)}\n`).toMatchFileSnapshot(
      "__snapshots__/mcp-validated-input-schemas.snap",
    );
  });
});
