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

  const visible = (index: number) => index === 0 || index === 2;

  it.each([
    ["ArrowRight", 0, 2],
    ["ArrowRight", 2, 0],
    ["ArrowLeft", 0, 2],
    ["ArrowLeft", 2, 0],
    ["Home", 2, 0],
    ["End", 0, 2],
  ])("moves %s from tab %i to visible tab %i, skipping the hidden tabs 1 and 3", (key, index, target) => {
    expect(marketingTabTarget(key, index, 4, visible)).toBe(target);
  });

  it("finds no target when every tab is hidden", () => {
    expect(marketingTabTarget("ArrowRight", 0, 4, () => false)).toBeNull();
  });
});
