import { describe, expect, it } from "vitest";

import { fillPlaceholders } from "../fill-placeholders";

describe("fillPlaceholders", () => {
  it("fills in every value, wherever its name stands", () => {
    const text = "Expected {type}; got {type} in {fields}, {nothing}not {unknown}.";

    expect(fillPlaceholders(text, { type: "text", fields: ["name", "email"], nothing: null })).toBe(
      "Expected text; got text in name, email, not {unknown}.",
    );
  });

  it.each(["US$$ $& price", "{type}"])("repeats the value %s as it is", (name) => {
    expect(fillPlaceholders("{name} is taken.", { name, type: "text" })).toBe(`${name} is taken.`);
  });

  it("takes only the values it was given", () => {
    expect(fillPlaceholders("{toString} {constructor}", {})).toBe("{toString} {constructor}");
  });
});
