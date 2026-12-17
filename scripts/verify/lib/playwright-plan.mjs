import { parseTarget } from "./e2e-results.mjs";

export const FULL_TARGETS = ["cloud-chromium", "cloud-firefox", "self-hosted-chromium", "cloud-webkit", "cloud-mobile"];
export const FAST_TARGETS = ["cloud-chromium", "self-hosted-chromium"];
export const LOCAL_SHARD_CAP = 2;

/**
 * The Playwright targets a verify tier sends to the test VM. The full tier offloads every target by default, so
 * several worktrees verifying at once never load the primary machine with browsers; `--no-offload` keeps them local
 * and `--offload a,b` names them (`--offload` alone keeps every target offloaded). The fast tier stays local unless
 * `--offload` is given (`--offload` alone means self-hosted Chromium).
 */
export function offloadedTargets({ full, offload, targets }) {
  if (offload === "false") return [];
  if (offload === "" || (full && offload === "true")) return full ? [...targets] : [];
  if (offload === "true") return targets.filter((target) => target === "self-hosted-chromium");
  return offload.split(",").filter((target) => targets.includes(target));
}

/** verify.mjs's options and their defaults; "" lets the tier decide. */
export const VERIFY_OPTIONS = {
  tier: "fast",
  base: "origin/main",
  offload: "",
  e2e: true,
  vitest: true,
  static: true,
  live: "",
  migrations: "",
  shards: "",
};

/** What a verify tier runs from its parsed options: the offloaded and local Playwright targets and the live checks. */
export function verifyPlan({ tier, offload, live }) {
  const full = tier === "full";
  const targets = full ? FULL_TARGETS : FAST_TARGETS;
  const offloaded = offloadedTargets({ full, offload, targets });
  return {
    full,
    offloaded,
    local: targets.filter((target) => !offloaded.includes(target)),
    live: live === "" ? full : live !== "false",
  };
}

/** One group per build mode, so a single offload never builds the self-hosted and the Cloud app at once. */
export function offloadGroups(targets) {
  const groups = new Map();
  for (const target of targets) {
    const { mode } = parseTarget(target);
    groups.set(mode, [...(groups.get(mode) ?? []), target]);
  }
  return [...groups.values()];
}

/** Shards per target on this machine: at most LOCAL_SHARD_CAP, whatever was asked for or the core count allows. */
export function localShardCount(requested) {
  return Math.max(1, Math.min(LOCAL_SHARD_CAP, requested));
}

/**
 * Shards per target for one e2e.mjs run. The cap protects a developer's machine only: CI splits the suite across
 * runners with --shards N --shard-index i, and the test VM sizes its own run, so both keep the requested count.
 */
export function shardsPerTarget({ requested, remote, ci }) {
  return remote || ci ? Math.max(1, requested) : localShardCount(requested);
}

/**
 * Why --shard-index would run no test, or null when it is fine. Targets that run in this process are checked against
 * this process's count (capped on a developer's machine, not on the test VM or in CI); offloaded targets run on the
 * test VM with the requested count, so they are checked against that.
 */
export function shardIndexProblem({ shardIndex, requested, remote, ci, local, offloaded }) {
  if (!shardIndex) return null;
  const index = Number(shardIndex);
  if (!Number.isInteger(index) || index < 1) return `--shard-index ${shardIndex} is not a shard number.`;
  const counts = [
    ...(local ? [{ count: shardsPerTarget({ requested, remote, ci }), where: "here" }] : []),
    ...(offloaded ? [{ count: shardsPerTarget({ requested, remote: true, ci }), where: "on the test VM" }] : []),
  ];
  const short = counts.find(({ count }) => index > count);
  return short
    ? `--shard-index ${shardIndex} is beyond the ${short.count} shards per target ${short.where}, so it would run no test.`
    : null;
}
