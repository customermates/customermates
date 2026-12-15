import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";

import { shallowOutputSchema } from "../advertised-schema/shallow-output";
import { ALL_DIRECTORY_MCP_TOOLS } from "../directory/directory-edition";
import { mcpToolDefinitions } from "../tool-definitions";
import { ALL_MCP_TOOLS_WITH_OPERATOR } from "../tool-registry";

describe("shallowOutputSchema", () => {
  const Owner = z.object({ id: z.uuid(), email: z.email().nullable() });
  const full = z.toJSONSchema(
    z
      .object({
        workspaces: z.array(Owner).describe("Workspaces in the account."),
        owner: Owner.nullable(),
        status: z.enum(["completed", "held"]),
        kind: z.literal("preview"),
        total: z.number().int(),
        detail: z.union([z.string(), z.object({ code: z.string() })]),
        anything: z.unknown(),
      })
      .strict(),
    { target: "draft-07", io: "output" },
  ) as Record<string, unknown>;
  const shallow = shallowOutputSchema(full);

  it("keeps each top-level key with its JSON types, description and requiredness and nothing below it", () => {
    expect(shallow).toEqual({
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      properties: {
        workspaces: { type: "array", description: "Workspaces in the account." },
        owner: { anyOf: [{ type: "object" }, { type: "null" }] },
        status: { type: "string" },
        kind: { type: "string" },
        total: { type: "integer" },
        detail: { anyOf: [{ type: "string" }, { type: "object" }] },
        anything: {},
      },
      required: full.required,
    });
    expect(full.required).toEqual(expect.arrayContaining(["workspaces", "owner", "status", "total"]));
  });

  it("spells several types as anyOf, never as a type array that single-type client dialects reject", () => {
    const typeArrays: string[] = [];
    const visit = (node: unknown, path: string) => {
      if (Array.isArray(node)) return node.forEach((child, index) => visit(child, `${path}[${index}]`));
      if (!node || typeof node !== "object") return;
      for (const [key, value] of Object.entries(node)) {
        if (key === "type" && Array.isArray(value)) typeArrays.push(path);
        visit(value, `${path}.${key}`);
      }
    };
    for (const definition of mcpToolDefinitions([...ALL_MCP_TOOLS_WITH_OPERATOR, ...ALL_DIRECTORY_MCP_TOOLS]))
      visit(definition, definition.name);

    expect(typeArrays).toEqual([]);
  });

  it("resolves the types of referenced definitions", () => {
    const referenced = {
      type: "object",
      properties: { node: { $ref: "#/definitions/node" }, missing: { $ref: "#/definitions/missing" } },
      definitions: { node: { anyOf: [{ type: "object" }, { type: "null" }] } },
    };
    expect(shallowOutputSchema(referenced).properties).toEqual({
      node: { anyOf: [{ type: "object" }, { type: "null" }] },
      missing: {},
    });
  });

  it("accepts every result the full schema accepts, plus deeper shapes and extra keys", () => {
    const validator = new AjvJsonSchemaValidator();
    const owner = { id: "6a8fceb5-2e4c-4419-8944-5d82645860d0", email: null };
    const complete = {
      workspaces: [owner],
      owner,
      status: "held",
      kind: "preview",
      total: 1,
      detail: "x",
      anything: 2,
    };
    expect(validator.getValidator(full)(complete).valid).toBe(true);
    expect(validator.getValidator(shallow)(complete).valid).toBe(true);
    const looser = { ...complete, owner: { id: 1 }, workspaces: [{}], preview: { action: "create" } };
    expect(validator.getValidator(full)(looser).valid).toBe(false);
    expect(validator.getValidator(shallow)(looser).valid).toBe(true);
    expect(validator.getValidator(shallow)({ ...complete, total: "one" }).valid).toBe(false);
    expect(validator.getValidator(shallow)({ total: 1 }).valid).toBe(false);
  });
});
