import { describe, expect, it } from "vitest";

import {
  FAST_TARGETS,
  FULL_TARGETS,
  LOCAL_SHARD_CAP,
  localShardCount,
  offloadedTargets,
  offloadGroups,
  shardIndexProblem,
  shardsPerTarget,
  VERIFY_OPTIONS,
  verifyPlan,
} from "../lib/playwright-plan.mjs";
import { parseArguments } from "../lib/process.mjs";

const planFor = (...argv: string[]) => verifyPlan(parseArguments(argv, VERIFY_OPTIONS));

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

  it("checks --shard-index against the test VM's count for offloaded targets and the local count for local ones", () => {
    const offloadedOnly = { requested: 4, remote: false, ci: false, local: false, offloaded: true };
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "4" })).toBeNull();
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "5" })).toContain(
      "beyond the 4 shards per target on the test VM",
    );

    const localOnly = { requested: 4, remote: false, ci: false, local: true, offloaded: false };
    expect(shardIndexProblem({ ...localOnly, shardIndex: "2" })).toBeNull();
    expect(shardIndexProblem({ ...localOnly, shardIndex: "3" })).toContain("beyond the 2 shards per target here");

    const onTheTestVm = { ...localOnly, remote: true };
    expect(shardIndexProblem({ ...onTheTestVm, shardIndex: "4" })).toBeNull();
    expect(shardIndexProblem({ ...onTheTestVm, shardIndex: "5" })).toContain("beyond the 4 shards per target here");

    expect(shardIndexProblem({ ...localOnly, ci: true, shardIndex: "4" })).toBeNull();
    expect(shardIndexProblem({ ...localOnly, offloaded: true, shardIndex: "4" })).toContain("here");
    expect(shardIndexProblem({ ...localOnly, shardIndex: "" })).toBeNull();
    expect(shardIndexProblem({ ...localOnly, shardIndex: "0" })).toContain("not a shard number");
  });

  it("honours --no-live before or after a bare --offload and accepts --offload as the last flag", () => {
    for (const argv of [
      ["--tier", "full", "--offload", "--no-live"],
      ["--tier", "full", "--no-live", "--offload"],
    ]) {
      expect(planFor(...argv)).toMatchObject({ full: true, offloaded: FULL_TARGETS, local: [], live: false });
    }
    expect(planFor("--offload", "--no-live")).toMatchObject({ offloaded: ["self-hosted-chromium"], live: false });
    expect(planFor("--no-live", "--offload")).toMatchObject({ offloaded: ["self-hosted-chromium"], live: false });
    expect(planFor("--tier", "full")).toMatchObject({ offloaded: FULL_TARGETS, live: true });
    expect(planFor("--tier", "full", "--offload", "cloud-webkit", "--live")).toMatchObject({
      offloaded: ["cloud-webkit"],
      live: true,
    });
    expect(planFor("--offload=self-hosted-chromium", "--no-offload")).toMatchObject({ offloaded: [] });
  });

  it("caps local shards per target at two", () => {
    expect(LOCAL_SHARD_CAP).toBe(2);
    expect(localShardCount(8)).toBe(2);
    expect(localShardCount(4)).toBe(2);
    expect(localShardCount(1)).toBe(1);
    expect(localShardCount(0)).toBe(1);
  });
});
