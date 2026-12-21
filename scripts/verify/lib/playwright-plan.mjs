import { parseTarget, shardIndices, TARGETS } from "./e2e-results.mjs";

export const FULL_TARGETS = ["cloud-chromium", "cloud-firefox", "self-hosted-chromium", "cloud-webkit", "cloud-mobile"];
export const FAST_TARGETS = ["cloud-chromium", "self-hosted-chromium"];
export const LOCAL_SHARD_CAP = 2;

/**
 * The Playwright targets a verify tier offloads. The full tier offloads every target by default, so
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
  browsers: "",
  resume: "",
  failFast: true,
  image: true,
};

/**
 * Where a tier's browser targets run: "github" (the full tier's default: .github/workflows/full-gate.yml on the pushed
 * head, every target in parallel) or "vm" (this machine and `workspace offload`, the fast tier's only way). Naming
 * --offload or --no-offload for the full tier keeps it on the VMs as before.
 */
export function browsersWhere({ tier = "fast", browsers = "", offload = "" }) {
  if (browsers) return browsers;
  return tier === "full" && offload === "" ? "github" : "vm";
}

/**
 * Why verify.mjs's options cannot run as given, or null. It checks the options as parsed, before the targets are
 * filtered or the shard default and cap apply, so a typo never quietly runs another plan: --tier is fast or full,
 * --offload names only Playwright targets of the tier (or stands alone), and --shards is a whole number of at least 1.
 */
export function verifyArgumentsProblem({ tier = "fast", offload = "", shards = "", browsers = "" }) {
  if (tier !== "fast" && tier !== "full") return `--tier ${tier} is neither fast nor full.`;
  if (browsers !== "" && browsers !== "github" && browsers !== "vm") return `--browsers ${browsers} is neither github nor vm.`;
  if (browsers === "github" && tier !== "full")
    return "--browsers github runs the full gate's five targets; it belongs to the full tier (pull-request CI already runs the fast tier's).";
  if (browsers === "github" && offload !== "") return "--offload and --no-offload choose VMs; they do not go with --browsers github.";
  const targets = tier === "full" ? FULL_TARGETS : FAST_TARGETS;
  if (offload !== "" && offload !== "true" && offload !== "false") {
    const stray = offload.split(",").find((target) => !targets.includes(target));
    if (stray !== undefined)
      return `--offload ${offload} names ${stray || "an empty entry"}, which is not a Playwright target of the ${tier} tier (${targets.join(", ")}).`;
  }
  return shardsProblem(shards);
}

/** Why --shards is not a whole number of at least 1, or null when it is or is not given. */
function shardsProblem(shards) {
  return shards !== "" && !/^[1-9]\d*$/.test(shards) ? `--shards ${shards} is not a whole number of at least 1.` : null;
}

/**
 * What a verify tier runs from its parsed options, which verifyArgumentsProblem accepted: the offloaded and local
 * Playwright targets, their shards per target (4 unless --shards is given, capped on this machine) and the live checks.
 */
export function verifyPlan({ tier = "fast", offload = "", live = "", shards = "", browsers = "", image = true }) {
  const full = tier === "full";
  const where = browsersWhere({ tier, browsers, offload });
  const targets = where === "github" ? [] : full ? FULL_TARGETS : FAST_TARGETS;
  const offloaded = offloadedTargets({ full, offload, targets });
  const requested = shards === "" ? 4 : Number(shards);
  return {
    full,
    browsers: where,
    offloaded,
    local: targets.filter((target) => !offloaded.includes(target)),
    shards: { local: localShardCount(requested), offloaded: requested },
    live: live === "" ? full : live !== "false",
    // On GitHub the Full gate workflow builds and starts the image; on the VMs the full tier does it through offload.
    image: full && where === "vm" && image !== false,
  };
}

/** The targets of e2e.mjs's --targets: "all" or a comma-separated list. */
export function targetList(value) {
  return value === "all" ? [...TARGETS] : value.split(",").map((target) => target.trim());
}

/**
 * Why e2e.mjs's --targets, --offload or --shards cannot run as given, or null. Each target must be known and named
 * once (a repeated target would share its databases and report paths), --offload may only name targets of the run,
 * and --shards must be a whole number of at least 1.
 */
export function runnerArgumentsProblem({ targets, offload, shards }) {
  const list = targetList(targets);
  if (list.some((target) => !target)) return `--targets "${targets}" has an empty entry; name each target once, comma-separated.`;
  const unknown = list.find((target) => !TARGETS.includes(target));
  if (unknown) return `Unknown E2E target ${unknown}; expected one of ${TARGETS.join(", ")}.`;
  const repeated = list.find((target, index) => list.indexOf(target) !== index);
  if (repeated) return `--targets names ${repeated} more than once; each target runs once.`;
  if (offload === "true") return "--offload needs the targets to offload, for example --offload cloud-webkit.";
  const stray = offload ? offload.split(",").find((target) => !list.includes(target.trim())) : undefined;
  if (stray !== undefined) return `--offload ${offload} names ${stray || "an empty entry"}, which is not one of --targets ${targets}.`;
  return shardsProblem(shards);
}

/**
 * Why --shard-index would run no test of a target although it is within the shard count, or null: the recorded
 * durations can leave a shard without spec files when there are more shards than files. `files` is that shard's
 * list, or null when Playwright's own --shard splits the tests.
 */
export function emptyShardProblem({ target, shardIndex, files }) {
  return shardIndex && files?.length === 0 ? `--shard-index ${shardIndex} has no spec file of ${target}, so it would run no test.` : null;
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

/**
 * Where `workspace offload` ran a job, from its output: `host` and the job's `directory` (relative to that host's
 * home), as its line `offload: <checkout> -> <host>:<directory>` names them. The command picks the freer machine, the
 * offload machine or this one (named by its hostname then), so the results are read from there, with `local` true when that
 * is this machine (`localHost`). Without the line (an older workspace tool) the configured offload host and the
 * directory it used are assumed.
 */
export function offloadDestination(output, { localHost, fallbackHost, fallbackDirectory }) {
  const match = /offload: \S.* -> ([^\s:]+):(\S+)/.exec(output);
  const host = match ? match[1] : fallbackHost;
  return { host, directory: match ? match[2] : fallbackDirectory, local: host === localHost };
}

/** Shards per target on this machine: at most LOCAL_SHARD_CAP, whatever was asked for or the core count allows. */
export function localShardCount(requested) {
  return Math.max(1, Math.min(LOCAL_SHARD_CAP, requested));
}

/**
 * Shards per target for one e2e.mjs run. The cap protects a developer's machine only: CI splits the suite across
 * runners with --shards N --shard-index i, and an offloaded run sizes its own job, so both keep the requested count.
 */
export function shardsPerTarget({ requested, remote, ci }) {
  return remote || ci ? Math.max(1, requested) : localShardCount(requested);
}

/**
 * Why --shard-index would run no test, or null when it is fine. Targets that run in this process are checked against
 * this process's count (capped on a developer's machine, not in an offloaded run or in CI); offloaded targets run
 * through workspace offload with the requested count, so they are checked against that.
 */
export function shardIndexProblem({ shardIndex, requested, remote, ci, local, offloaded }) {
  if (!shardIndex) return null;
  const indices = shardIndices(shardIndex);
  if (!indices.every((index) => Number.isInteger(index) && index >= 1)) return `--shard-index ${shardIndex} is not a shard number or a comma-separated list of them.`;
  if (new Set(indices).size !== indices.length) return `--shard-index ${shardIndex} names a shard more than once.`;
  const highest = Math.max(...indices);
  const counts = [
    ...(local ? [{ count: shardsPerTarget({ requested, remote, ci }), where: "here" }] : []),
    ...(offloaded ? [{ count: shardsPerTarget({ requested, remote: true, ci }), where: "when offloaded" }] : []),
  ];
  const short = counts.find(({ count }) => highest > count);
  return short
    ? `--shard-index ${shardIndex} is beyond the ${short.count} shards per target ${short.where}, so it would run no test.`
    : null;
}
