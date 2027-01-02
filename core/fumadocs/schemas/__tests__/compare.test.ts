import { describe, expect, it } from "vitest";

import { comparisonTableSchema } from "../compare";

function table(competitor2Name: string | undefined, competitor2: string | undefined) {
  return {
    competitorName: "First",
    competitor2Name,
    sections: [{ title: "Terms", features: [{ name: "Records", source: "250", competitor: "100", competitor2 }] }],
    title: "Compared",
  };
}

describe("comparisonTableSchema", () => {
  it("requires a value in every row for a second competitor that has a column", () => {
    expect(() => comparisonTableSchema.parse(table("Second", undefined))).toThrow("has no value for Second.");
    expect(comparisonTableSchema.parse(table("Second", "50")).competitor2Name).toBe("Second");
    expect(comparisonTableSchema.parse(table(undefined, undefined)).competitor2Name).toBeUndefined();
  });
});
