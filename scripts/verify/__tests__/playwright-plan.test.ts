import { describe, expect, it } from "vitest";

import {
  FAST_TARGETS,
  FULL_TARGETS,
  LOCAL_SHARD_CAP,
  localShardCount,
  offloadedTargets,
  offloadGroups,
  shardsPerTarget,
} from "../lib/playwright-plan.mjs";

describe("Playwright placement for the verify tiers", () => {
  it("offloads every target of the full tier by default", () => {
    expect(offloadedTargets({ full: true, offload: "", targets: FULL_TARGETS })).toEqual(FULL_TARGETS);
  });

  it("runs Playwright on this machine only with --no-offload", () => {
    expect(offloadedTargets({ full: true, offload: "false", targets: FULL_TARGETS })).toEqual([]);
    expect(offloadedTargets({ full: false, offload: "false", targets: FAST_TARGETS })).toEqual([]);
  });

  it("keeps the fast tier local unless --offload is given", () => {
    expect(offloadedTargets({ full: false, offload: "", targets: FAST_TARGETS })).toEqual([]);
    expect(offloadedTargets({ full: false, offload: "true", targets: FAST_TARGETS })).toEqual(["self-hosted-chromium"]);
  });

  it("offloads only named targets of the tier", () => {
    expect(
      offloadedTargets({ full: true, offload: "cloud-webkit,unknown,cloud-mobile", targets: FULL_TARGETS }),
    ).toEqual(["cloud-webkit", "cloud-mobile"]);
  });

  it("groups offloaded targets by build mode, so one offload builds one app", () => {
    expect(offloadGroups(FULL_TARGETS)).toEqual([
      ["cloud-chromium", "cloud-firefox", "cloud-webkit", "cloud-mobile"],
      ["self-hosted-chromium"],
    ]);
  });

  it("keeps the requested shard count in CI and on the test VM, so CI's --shard-index still covers the suite", () => {
    expect(shardsPerTarget({ requested: 8, remote: false, ci: true })).toBe(8);
    expect(shardsPerTarget({ requested: 4, remote: true, ci: false })).toBe(4);
    expect(shardsPerTarget({ requested: 8, remote: false, ci: false })).toBe(2);
  });

  it("caps local shards per target at two", () => {
    expect(LOCAL_SHARD_CAP).toBe(2);
    expect(localShardCount(8)).toBe(2);
    expect(localShardCount(4)).toBe(2);
    expect(localShardCount(1)).toBe(1);
    expect(localShardCount(0)).toBe(1);
  });
});
