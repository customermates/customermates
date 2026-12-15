import { describe, expect, it } from "vitest";

import { marketingTabTarget } from "../use-marketing-tabs";

describe("marketingTabTarget", () => {
  it.each([
    ["ArrowRight", 0, 1],
    ["ArrowRight", 3, 0],
    ["ArrowLeft", 2, 1],
    ["ArrowLeft", 0, 3],
    ["Home", 2, 0],
    ["End", 1, 3],
  ])("moves %s from tab %i to tab %i of four", (key, index, target) => {
    expect(marketingTabTarget(key, index, 4)).toBe(target);
  });

  it.each(["ArrowUp", "ArrowDown", "Enter", " ", "Tab"])("ignores %s", (key) => {
    expect(marketingTabTarget(key, 1, 4)).toBeNull();
  });

  it("ignores every key without tabs", () => {
    expect(marketingTabTarget("ArrowRight", 0, 0)).toBeNull();
  });
});
