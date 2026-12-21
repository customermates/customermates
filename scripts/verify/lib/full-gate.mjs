/**
 * Pure helpers of scripts/verify/full-gate.mjs, which runs the browser matrix and the image smoke test of the full gate
 * on GitHub (.github/workflows/full-gate.yml) for the pushed head of a branch.
 */

export const GATE_WORKFLOW = "full-gate.yml";

/**
 * Why the gate cannot run on GitHub for this worktree, or null. GitHub runs the commit the branch points to, so the
 * worktree must be clean and its HEAD pushed as the branch's head: otherwise the result would be about another commit.
 * @param {{ branch: string, head: string, remoteHead: string, dirty: string }} state
 */
export function preflightProblem({ branch, head, remoteHead, dirty }) {
  if (!branch || branch === "HEAD") return "HEAD is detached; check out the pull request's branch.";
  if (branch === "main") return "The full gate runs on a pull request's branch, not on main (main runs every target after each push).";
  if (dirty.trim()) return `The worktree has uncommitted changes; GitHub runs only pushed commits. Commit and push ${branch} first.`;
  if (!remoteHead) return `${branch} is not on origin; push it first (git push -u origin ${branch}).`;
  if (remoteHead !== head)
    return `origin/${branch} is at ${remoteHead.slice(0, 9)}, HEAD is at ${head.slice(0, 9)}; push (or pull) so both are the same commit.`;
  return null;
}

/**
 * The gate run to use for a commit: a run of this commit that is still going is waited for, and when none is, the
 * newest finished run decides, so a second call never starts a second run of a commit that passed. A failed or
 * cancelled run is returned as `failed`, so the caller can rerun its failed jobs (--resume) or dispatch a new run.
 * @param {{ databaseId: number, headSha: string, status: string, conclusion: string, createdAt: string, event: string, url?: string }[]} runs
 * @param {string} sha
 */
export function pickRun(runs, sha) {
  // Only a dispatch of full-gate.yml counts: a pull request cannot dispatch it, so its own runs never prove anything.
  const own = runs
    .filter((run) => run.headSha === sha && run.event === "workflow_dispatch").sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const active = own.find((run) => run.status !== "completed");
  if (active) return { action: "wait", run: active };
  // The newest finished run decides, as it does for the check run (gateResult).
  if (own[0]) return { action: own[0].conclusion === "success" ? "passed" : "failed", run: own[0] };
  return { action: "dispatch", run: null };
}

/**
 * Progress of a run from its jobs: how many finished, which failed (a failure is final: the matrix runs with
 * fail-fast off, so the gate's last job will fail too), and the runner minutes the finished jobs used.
 * @param {{ name: string, status: string, conclusion: string | null, startedAt?: string, completedAt?: string }[]} jobs
 */
export function jobProgress(jobs) {
  const done = jobs.filter((job) => job.status === "completed");
  const failed = done.filter((job) => ["failure", "timed_out", "startup_failure"].includes(job.conclusion)).map((job) => job.name);
  return { total: jobs.length, done: done.length, failed, minutes: runnerMinutes(done) };
}

/** Runner minutes of finished jobs: the sum of each job's own duration (what GitHub meters, before rounding up). */
export function runnerMinutes(jobs) {
  const total = jobs.reduce((sum, job) => {
    const started = Date.parse(job.startedAt ?? "");
    const completed = Date.parse(job.completedAt ?? "");
    return Number.isFinite(started) && Number.isFinite(completed) && completed > started ? sum + (completed - started) : sum;
  }, 0);
  return Math.round(total / 6000) / 10;
}

/**
 * Whether a commit passed the full gate on GitHub, from the runs of full-gate.yml (not from a check name, which any
 * workflow of a pull request could reuse): a dispatched run of the commit still going is "running", otherwise its
 * newest dispatched run decides. A later rerun of the same commit replaces an earlier result.
 * @param {{ databaseId: number, headSha: string, status: string, conclusion: string, createdAt: string, event: string, url?: string }[]} runs
 * @param {string} sha
 */
export function gateResult(runs, sha) {
  const { action, run } = pickRun(runs, sha);
  const state = { wait: "running", passed: "passed", failed: "failed", dispatch: "missing" }[action];
  return { state, url: run?.url ?? null };
}
