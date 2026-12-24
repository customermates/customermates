import { describe, expect, it } from "vitest";

import { serializeJsonLd } from "../json-ld";

describe("serializeJsonLd", () => {
  it("writes markup characters as escapes and keeps the data the same", () => {
    const schema = { name: "<b>Client tracker</b>", text: "a & b" };
    const written = serializeJsonLd(schema);

    expect(written).not.toMatch(/[<>&]/u);
    expect(JSON.parse(written)).toEqual(schema);
  });

  it("writes line and paragraph separators as escapes", () => {
    const schema = { text: `a${String.fromCharCode(0x2028)}b${String.fromCharCode(0x2029)}c` };
    const written = serializeJsonLd(schema);

    expect(written).toContain("\\u2028");
    expect(written).toContain("\\u2029");
    expect(JSON.parse(written)).toEqual(schema);
  });
});
