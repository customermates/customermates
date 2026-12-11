import { describe, expect, it } from "vitest";

import { SELF_HOSTED_ROBOTS, editionRobotsMetadata } from "../edition-robots";

describe("edition robots metadata", () => {
  it("marks every page of a self-hosted instance noindex and nofollow", () => {
    expect(editionRobotsMetadata("self-hosted")).toEqual({ robots: { follow: false, index: false } });
    expect(SELF_HOSTED_ROBOTS).toEqual({ follow: false, index: false });
  });

  it.each(["cloud", "demo"] as const)("adds no robots directive on %s, so the pages keep their own", (mode) => {
    expect(editionRobotsMetadata(mode)).toEqual({});
  });
});
