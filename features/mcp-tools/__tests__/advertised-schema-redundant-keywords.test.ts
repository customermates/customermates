import { describe, expect, it } from "vitest";
import { z } from "zod";

import { withoutRedundantKeywords } from "../advertised-schema/redundant-keywords";

describe("withoutRedundantKeywords", () => {
  it("drops patterns that only repeat a format, the NUL guard and limits no model input reaches", () => {
    const schema = z.toJSONSchema(
      z.object({
        id: z.uuid(),
        at: z.iso.datetime(),
        text: z
          .string()
          .max(100_000)
          .regex(/^[^\u0000]*$/),
        count: z.number().int(),
        code: z.string().regex(/^[A-Z]{3}$/),
        name: z.string().max(200),
      }),
      { target: "draft-07", io: "input" },
    );

    expect(withoutRedundantKeywords(schema as Record<string, unknown>).properties).toEqual({
      id: { type: "string", format: "uuid" },
      at: { type: "string", format: "date-time" },
      text: { type: "string" },
      count: { type: "integer" },
      code: { type: "string", pattern: "^[A-Z]{3}$" },
      name: { type: "string", maxLength: 200 },
    });
  });

  it("leaves property names, enum values and defaults that look like keywords alone", () => {
    const schema = {
      type: "object",
      properties: { pattern: { type: "string", default: { pattern: "^[^\\u0000]*$" } } },
      enum: [{ maximum: Number.MAX_SAFE_INTEGER }],
    };

    expect(withoutRedundantKeywords(schema)).toEqual(schema);
  });
});
