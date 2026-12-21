/**
 * Resuming the browser part of `verify:full --browsers vm`: which shards of an earlier run of the same sources passed,
 * so a rerun starts only the others. The state is .runs/verify/<run-id>/browsers.json.
 */

/**
 * Shard numbers that passed per target, from e2e.mjs summaries (their `targets[].shardResults`): a shard passed when
 * Playwright exited 0 and nothing made it incomplete. Merged into `passed`, which is returned as a new object.
 * @param {Record<string, number[]>} passed
 * @param {{ targets?: { target: string, shardResults?: { shard: number, code: number | null, problems?: string[] }[] }[] }[]} summaries
 */
export function mergePassedShards(passed, summaries) {
  const next = Object.fromEntries(Object.entries(passed).map(([target, shards]) => [target, [...shards]]));
  for (const summary of summaries)
    for (const entry of summary?.targets ?? [])
      for (const result of entry.shardResults ?? [])
        if (result.code === 0 && !(result.problems ?? []).length) next[entry.target] = [...new Set([...(next[entry.target] ?? []), result.shard])].sort((a, b) => a - b);
  return next;
}

/** The shards of each target still without a pass; targets whose shards all passed are left out. */
export function missingShards(passed, targets, shards) {
  const missing = {};
  for (const target of targets) {
    const left = Array.from({ length: shards }, (_, index) => index + 1).filter((shard) => !(passed[target] ?? []).includes(shard));
    if (left.length) missing[target] = left;
  }
  return missing;
}

/**
 * The --shard-index for one e2e.mjs run of several targets that resumes them: every shard any of them still needs
 * (a target whose shard already passed runs it again, which costs time, never coverage), or "" for all shards.
 */
export function resumeShardIndex(missing, targets, shards) {
  const union = [...new Set(targets.flatMap((target) => missing[target] ?? []))].sort((a, b) => a - b);
  return union.length === shards ? "" : union.join(",");
}

/**
 * Offload groups in fail-fast order: groups with fewer non-Chromium targets first, so both Chromium targets (the
 * cheapest and the ones pull-request CI already ran) fail before WebKit and mobile start.
 * @param {string[][]} groups
 */
export function failFastOrder(groups) {
  const heavy = (group) => group.filter((target) => !target.endsWith("-chromium")).length;
  return [...groups].sort((a, b) => heavy(a) - heavy(b));
}

/**
 * Why an earlier run cannot be resumed with these sources and shard counts, or null. Mixing results of two source
 * states would pass shards that never ran against this code.
 */
export function resumeProblem(previous, { state, shards, runId }) {
  if (!previous) return `no browser state in .runs/verify/${runId}/browsers.json to resume from.`;
  if (previous.state !== state) return `the sources changed since ${runId}; its shards ran against other code, so start a new run.`;
  if (previous.shards !== shards) return `${runId} ran ${previous.shards} shards per target, this run ${shards}; resume with --shards ${previous.shards}.`;
  return null;
}
