import { describe, expect, it } from "vitest";

import { openPlaces } from "./open-places";
import { type DesignStep, valuesBesideTheSteps } from "./rules/design-steps";
import { pageFiles } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS } from "./walk";

const found = pageFiles().flatMap((file) => valuesBesideTheSteps(file));
const ofKind = (kind: DesignStep["kind"]) => found.filter((step) => step.kind === kind);

describe("the look of a page", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("takes its sizes from the scale, and the numbers in brackets only get fewer", () => {
    expect(openPlaces("design-sizes", ofKind("size"))).toEqual([]);
  });

  it("takes its corners from the scale, and the ones of their own only get fewer", () => {
    expect(openPlaces("design-corners", ofKind("corner"))).toEqual([]);
  });

  it("takes its shadows from the scale or a token, and the ones of their own only get fewer", () => {
    expect(openPlaces("design-shadows", ofKind("shadow"))).toEqual([]);
  });

  it("takes a wash as it is, and the ones it thins only get fewer", () => {
    expect(openPlaces("design-washes", ofKind("wash"))).toEqual([]);
  });
});
