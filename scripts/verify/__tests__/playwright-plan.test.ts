import { describe, expect, it } from "vitest";

import {
  emptyShardProblem,
  FAST_TARGETS,
  FULL_TARGETS,
  LOCAL_SHARD_CAP,
  localShardCount,
  offloadDestination,
  offloadedTargets,
  offloadGroups,
  runnerArgumentsProblem,
  shardIndexProblem,
  shardsPerTarget,
  VERIFY_OPTIONS,
  verifyArgumentsProblem,
  verifyPlan,
} from "../lib/playwright-plan.mjs";
import { parseArguments } from "../lib/process.mjs";

const planFor = (...argv: string[]) => verifyPlan(parseArguments(argv, VERIFY_OPTIONS));
const problemFor = (...argv: string[]) => verifyArgumentsProblem(parseArguments(argv, VERIFY_OPTIONS));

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

  it("keeps the requested shard count in CI and in an offloaded run, so CI's --shard-index still covers the suite", () => {
    expect(shardsPerTarget({ requested: 8, remote: false, ci: true })).toBe(8);
    expect(shardsPerTarget({ requested: 4, remote: true, ci: false })).toBe(4);
    expect(shardsPerTarget({ requested: 8, remote: false, ci: false })).toBe(2);
  });

  it("checks --shard-index against the offloaded count for offloaded targets and the local count for local ones", () => {
    const offloadedOnly = { requested: 4, remote: false, ci: false, local: false, offloaded: true };
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "4" })).toBeNull();
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "5" })).toContain(
      "beyond the 4 shards per target when offloaded",
    );

    const localOnly = { requested: 4, remote: false, ci: false, local: true, offloaded: false };
    expect(shardIndexProblem({ ...localOnly, shardIndex: "2" })).toBeNull();
    expect(shardIndexProblem({ ...localOnly, shardIndex: "3" })).toContain("beyond the 2 shards per target here");

    const offloadedRun = { ...localOnly, remote: true };
    expect(shardIndexProblem({ ...offloadedRun, shardIndex: "4" })).toBeNull();
    expect(shardIndexProblem({ ...offloadedRun, shardIndex: "5" })).toContain("beyond the 4 shards per target here");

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
    expect(planFor("--tier", "full", "--browsers", "vm")).toMatchObject({ offloaded: FULL_TARGETS, live: true, image: true });
    expect(planFor("--tier", "full", "--offload", "cloud-webkit", "--live")).toMatchObject({
      offloaded: ["cloud-webkit"],
      live: true,
    });
    expect(planFor("--offload=self-hosted-chromium", "--no-offload")).toMatchObject({ offloaded: [] });
  });

  it("rejects verify options that cannot run as given, before filtering targets or applying the shard default and cap", () => {
    expect(problemFor("--tier", "full", "--offload", "cloud-webkit,cloud-mobile", "--shards", "8")).toBeNull();
    expect(problemFor("--offload")).toBeNull();
    expect(problemFor("--no-offload")).toBeNull();

    expect(problemFor("--tier", "full", "--offload", "cloud-mobil", "--no-live")).toContain(
      "--offload cloud-mobil names cloud-mobil, which is not a Playwright target of the full tier",
    );
    expect(problemFor("--offload", "cloud-webkit")).toContain("not a Playwright target of the fast tier");
    expect(problemFor("--tier", "full", "--offload", "cloud-webkit,")).toContain("names an empty entry");
    for (const shards of ["0", "bogus", "-4", "1.5", "08"])
      expect(problemFor("--tier", "full", "--no-offload", "--shards", shards)).toContain(`--shards ${shards} is not a whole number of at least 1`);
    expect(problemFor("--no-offload", "--shards")).toContain("--shards true is not a whole number");
    expect(problemFor("--tier", "ful")).toContain("--tier ful is neither fast nor full");
  });

  it("runs the full tier's browsers on GitHub by default, and on the VMs with --browsers vm, --offload or --no-offload", () => {
    expect(planFor("--tier", "full")).toMatchObject({ browsers: "github", offloaded: [], local: [], live: true, image: false });
    expect(planFor("--tier", "full", "--browsers", "github")).toMatchObject({ browsers: "github", offloaded: [], local: [] });
    expect(planFor("--tier", "full", "--browsers", "vm")).toMatchObject({ browsers: "vm", offloaded: FULL_TARGETS, image: true });
    expect(planFor("--tier", "full", "--browsers", "vm", "--no-image")).toMatchObject({ image: false });
    expect(planFor("--tier", "full", "--offload")).toMatchObject({ browsers: "vm", offloaded: FULL_TARGETS });
    expect(planFor("--tier", "full", "--no-offload")).toMatchObject({ browsers: "vm", local: FULL_TARGETS });
    expect(planFor()).toMatchObject({ browsers: "vm", local: FAST_TARGETS, image: false });

    expect(problemFor("--tier", "full", "--browsers", "github")).toBeNull();
    expect(problemFor("--tier", "full", "--browsers", "vm", "--offload", "cloud-webkit")).toBeNull();
    expect(problemFor("--tier", "full", "--browsers", "gh")).toContain("--browsers gh is neither github nor vm");
    expect(problemFor("--browsers", "github")).toContain("belongs to the full tier");
    expect(problemFor("--tier", "full", "--browsers", "github", "--no-offload")).toContain("do not go with --browsers github");
  });

  it("accepts a comma-separated --shard-index for a resumed run and checks every entry", () => {
    const offloadedOnly = { requested: 4, remote: false, ci: false, local: false, offloaded: true };
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "2,4" })).toBeNull();
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "2,5" })).toContain("beyond the 4 shards");
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "2,2" })).toContain("more than once");
    expect(shardIndexProblem({ ...offloadedOnly, shardIndex: "2," })).toContain("not a shard number");
  });

  it("plans 4 shards per target by default, caps them on this machine and keeps the asked count when offloaded", () => {
    expect(planFor("--tier", "full", "--no-offload")).toMatchObject({ local: FULL_TARGETS, shards: { local: 2, offloaded: 4 } });
    expect(planFor("--tier", "full", "--browsers", "vm", "--shards", "1")).toMatchObject({ offloaded: FULL_TARGETS, shards: { local: 1, offloaded: 1 } });
    expect(planFor("--tier", "full", "--browsers", "vm", "--shards", "6")).toMatchObject({ shards: { local: 2, offloaded: 6 } });
    expect(planFor("--tier", "full", "--offload=cloud-webkit,cloud-mobile")).toMatchObject({
      offloaded: ["cloud-webkit", "cloud-mobile"],
      local: ["cloud-chromium", "cloud-firefox", "self-hosted-chromium"],
    });
  });

  it("rejects --targets, --offload and --shards that cannot run as given", () => {
    const valid = { targets: "cloud-chromium,self-hosted-chromium", offload: "", shards: "" };
    expect(runnerArgumentsProblem(valid)).toBeNull();
    expect(runnerArgumentsProblem({ ...valid, targets: "all", offload: "cloud-webkit,cloud-mobile", shards: "8" })).toBeNull();

    expect(runnerArgumentsProblem({ ...valid, targets: "," })).toContain("empty entry");
    expect(runnerArgumentsProblem({ ...valid, targets: "" })).toContain("empty entry");
    expect(runnerArgumentsProblem({ ...valid, targets: "cloud-chromium," })).toContain("empty entry");
    expect(runnerArgumentsProblem({ ...valid, targets: "cloud-chromium,cloud-chromium" })).toContain("more than once");
    expect(runnerArgumentsProblem({ ...valid, targets: "cloud-edge" })).toContain("Unknown E2E target cloud-edge");
    expect(runnerArgumentsProblem({ ...valid, offload: "cloud-webkit" })).toContain("not one of --targets");
    expect(runnerArgumentsProblem({ ...valid, offload: "true" })).toContain("--offload needs the targets");
    for (const shards of ["0", "-2", "1.5", "two", "true"])
      expect(runnerArgumentsProblem({ ...valid, shards })).toContain("not a whole number of at least 1");
  });

  it("rejects a --shard-index whose shard has no spec file", () => {
    expect(emptyShardProblem({ target: "cloud-chromium", shardIndex: "190", files: [] })).toContain("would run no test");
    expect(emptyShardProblem({ target: "cloud-chromium", shardIndex: "3", files: ["tests/e2e/a.spec.ts"] })).toBeNull();
    expect(emptyShardProblem({ target: "cloud-chromium", shardIndex: "3", files: null })).toBeNull();
    expect(emptyShardProblem({ target: "cloud-chromium", shardIndex: "", files: [] })).toBeNull();
  });

  it("reads the reports back from the machine workspace offload picked, this one included", () => {
    const where = { localHost: "ws-main", fallbackHost: "ws-test", fallbackDirectory: "offload/customermates--wt" };
    const line = (host: string) =>
      `offload: /work/customermates-wt -> ${host}:offload/customermates--wt (load 1.2, slots 0/2 busy)\n[e2e 0s] preparing\n`;
    expect(offloadDestination(line("ws-main"), where)).toEqual({ host: "ws-main", directory: "offload/customermates--wt", local: true });
    expect(offloadDestination(line("ws-test"), where)).toEqual({ host: "ws-test", directory: "offload/customermates--wt", local: false });
    expect(offloadDestination("offload: /work/customermates -> ws-test:offload/customermates\n", where)).toEqual({
      host: "ws-test",
      directory: "offload/customermates",
      local: false,
    });
    expect(offloadDestination("Supply a command after --.\n", where)).toEqual({ host: "ws-test", directory: "offload/customermates--wt", local: false });
    expect(offloadDestination("", { ...where, fallbackHost: "ws-main" })).toMatchObject({ host: "ws-main", local: true });
  });

  it("caps local shards per target at two", () => {
    expect(LOCAL_SHARD_CAP).toBe(2);
    expect(localShardCount(8)).toBe(2);
    expect(localShardCount(4)).toBe(2);
    expect(localShardCount(1)).toBe(1);
    expect(localShardCount(0)).toBe(1);
  });
});
