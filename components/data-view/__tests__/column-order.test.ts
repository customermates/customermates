import { describe, expect, it } from "vitest";

import { canStepColumn, stepColumn } from "../column-order";

const order = ["name", "city", "hidden", "stage", "owner"];
const shown = ["name", "city", "stage", "owner"];

describe("a column that moves by one place", () => {
  it("goes past the next column one sees, also when a hidden one lies between them", () => {
    expect(stepColumn({ order, shown, columnId: "stage", step: "left" })).toEqual([
      "name",
      "stage",
      "city",
      "hidden",
      "owner",
    ]);
    expect(stepColumn({ order, shown, columnId: "city", step: "right" })).toEqual([
      "name",
      "hidden",
      "stage",
      "city",
      "owner",
    ]);
  });

  it("stays where the table ends", () => {
    expect(stepColumn({ order, shown, columnId: "owner", step: "right" })).toBeUndefined();
    expect(canStepColumn({ shown, columnId: "name", step: "left" })).toBe(false);
    expect(canStepColumn({ shown, columnId: "owner", step: "left" })).toBe(true);
  });

  it("never passes the column that always comes first, which does not move itself", () => {
    expect(stepColumn({ order, shown, columnId: "city", step: "left", pinned: "name" })).toBeUndefined();
    expect(canStepColumn({ shown, columnId: "city", step: "left", pinned: "name" })).toBe(false);
    expect(canStepColumn({ shown, columnId: "name", step: "right", pinned: "name" })).toBe(false);
    expect(canStepColumn({ shown, columnId: "city", step: "right", pinned: "name" })).toBe(true);
  });
});
