import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";

import { withSharedDefinitions } from "../advertised-schema/shared-definitions";

const Filter = z.object({
  fieldId: z.uuid().describe("Field to compare."),
  operator: z.enum(["equals", "notEquals", "contains", "isEmpty", "isNotEmpty", "greaterThan", "lessThan"]),
  value: z.union([z.string(), z.number(), z.boolean()]).optional().describe("Value to compare with."),
});

describe("withSharedDefinitions", () => {
  const schema = z.toJSONSchema(
    z.object({
      filters: z.array(Filter),
      relatedFilters: z.array(z.object({ relationId: z.uuid(), filters: z.array(Filter) })),
      groupBy: z.object({ filter: z.object({ filters: z.array(Filter) }).optional() }).optional(),
      name: z.string(),
    }),
    { target: "draft-07", io: "input" },
  ) as Record<string, unknown>;
  const shared = withSharedDefinitions(schema);

  it("keeps one copy of a repeated subschema and points every occurrence at it", () => {
    const text = JSON.stringify(shared);
    expect(text.length).toBeLessThan(JSON.stringify(schema).length);
    expect(text.match(/"operator":\{/g)).toHaveLength(1);
    expect(shared.definitions).toBeDefined();
    expect(text).toContain('"$ref":"#/definitions/');
  });

  it("accepts and rejects exactly what the inlined schema does", () => {
    const validator = new AjvJsonSchemaValidator();
    const inlined = validator.getValidator(schema);
    const withRefs = validator.getValidator(shared);
    const fieldId = "6a8fceb5-2e4c-4419-8944-5d82645860d0";
    const inputs = [
      { filters: [], relatedFilters: [], name: "a" },
      { filters: [{ fieldId, operator: "equals", value: 1 }], relatedFilters: [], name: "a" },
      { filters: [{ fieldId, operator: "near" }], relatedFilters: [], name: "a" },
      {
        filters: [],
        relatedFilters: [{ relationId: fieldId, filters: [{ fieldId, operator: "isEmpty" }] }],
        name: "a",
      },
      {
        filters: [],
        relatedFilters: [{ relationId: fieldId, filters: [{ fieldId: 3, operator: "isEmpty" }] }],
        name: "a",
      },
      { filters: [], relatedFilters: [], name: "a", groupBy: { filter: { filters: [{ fieldId, operator: "x" }] } } },
      { filters: [], relatedFilters: [] },
    ];
    expect(inputs.map((input) => withRefs(input).valid)).toEqual(inputs.map((input) => inlined(input).valid));
  });

  it("keeps existing definitions and their references working", () => {
    const recursive = {
      type: "object",
      properties: { a: { $ref: "#/definitions/node" }, b: { $ref: "#/definitions/node" } },
      definitions: {
        node: { type: "object", properties: { children: { type: "array", items: { $ref: "#/definitions/node" } } } },
      },
    };
    expect(withSharedDefinitions(recursive)).toEqual(recursive);
  });

  it("leaves a schema without repetition as it is", () => {
    const plain = { type: "object", properties: { name: { type: "string" } } };
    expect(withSharedDefinitions(plain)).toEqual(plain);
  });
});
