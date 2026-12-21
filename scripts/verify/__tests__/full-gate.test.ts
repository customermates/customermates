import { describe, expect, it } from "vitest";

import { gateResult, jobProgress, pickRun, preflightProblem, runnerMinutes } from "../lib/full-gate.mjs";

const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);

describe("the full gate on GitHub", () => {
  it("runs only on a pushed, clean pull-request branch whose origin head is HEAD", () => {
    const ready = { branch: "feature", head: HEAD, remoteHead: HEAD, dirty: "" };
    expect(preflightProblem(ready)).toBeNull();
    expect(preflightProblem({ ...ready, branch: "HEAD" })).toContain("detached");
    expect(preflightProblem({ ...ready, branch: "main" })).toContain("not on main");
    expect(preflightProblem({ ...ready, dirty: " M package.json\n" })).toContain("uncommitted changes");
    expect(preflightProblem({ ...ready, dirty: "?? notes.md\n" })).toContain("uncommitted changes");
    expect(preflightProblem({ ...ready, remoteHead: "" })).toContain("not on origin");
    expect(preflightProblem({ ...ready, remoteHead: OTHER })).toContain("push (or pull)");
  });

  it("waits for a running gate of the commit, and otherwise lets its newest finished run decide", () => {
    const run = (id: number, sha: string, status: string, conclusion: string, createdAt: string) => ({
      databaseId: id,
      headSha: sha,
      status,
      conclusion,
      createdAt,
      event: "workflow_dispatch",
    });
    // A run of the same workflow file started by a pull request never counts.
    expect(pickRun([{ ...run(9, HEAD, "completed", "success", "2026-12-21T13:00:00Z"), event: "pull_request" }], HEAD).action).toBe(
      "dispatch",
    );
    expect(pickRun([], HEAD)).toEqual({ action: "dispatch", run: null });
    expect(pickRun([run(1, OTHER, "completed", "success", "2026-12-21T10:00:00Z")], HEAD).action).toBe("dispatch");

    const passed = run(1, HEAD, "completed", "success", "2026-12-21T10:00:00Z");
    const failedLater = run(2, HEAD, "completed", "failure", "2026-12-21T11:00:00Z");
    const going = run(3, HEAD, "in_progress", "", "2026-12-21T09:00:00Z");
    expect(pickRun([passed], HEAD)).toEqual({ action: "passed", run: passed });
    expect(pickRun([passed, failedLater], HEAD)).toEqual({ action: "failed", run: failedLater });
    expect(pickRun([passed, failedLater, going], HEAD)).toEqual({ action: "wait", run: going });
    expect(pickRun([run(4, HEAD, "completed", "cancelled", "2026-12-21T12:00:00Z"), passed], HEAD).action).toBe("failed");
  });

  it("reports progress, final failures and runner minutes from the run's jobs", () => {
    const jobs = [
      { name: "tests / static", status: "completed", conclusion: "success", startedAt: "2026-12-21T10:00:00Z", completedAt: "2026-12-21T10:09:00Z" },
      { name: "tests / browser / cloud-webkit (3/12)", status: "completed", conclusion: "timed_out", startedAt: "2026-12-21T10:00:00Z", completedAt: "2026-12-21T10:40:00Z" },
      { name: "tests / browser / e2e", status: "completed", conclusion: "skipped", startedAt: "2026-12-21T10:41:00Z", completedAt: "2026-12-21T10:41:00Z" },
      { name: "image", status: "in_progress", conclusion: null, startedAt: "2026-12-21T10:00:00Z" },
    ];
    expect(jobProgress(jobs)).toEqual({ total: 4, done: 3, failed: ["tests / browser / cloud-webkit (3/12)"], minutes: 49 });
    expect(runnerMinutes([])).toBe(0);
  });

  it("answers whether a commit passed from its newest dispatched Full gate run, never from a pull request's run", () => {
    const run = (status: string, conclusion: string, createdAt: string, event = "workflow_dispatch") => ({
      databaseId: 1,
      headSha: HEAD,
      status,
      conclusion,
      createdAt,
      event,
      url: `https://example.test/${createdAt}`,
    });
    expect(gateResult([], HEAD)).toEqual({ state: "missing", url: null });
    expect(gateResult([run("completed", "success", "2026-12-21T10:00:00Z", "pull_request")], HEAD).state).toBe("missing");
    expect(gateResult([run("completed", "success", "2026-12-21T10:00:00Z")], HEAD).state).toBe("passed");
    expect(gateResult([run("completed", "success", "2026-12-21T10:00:00Z")], OTHER).state).toBe("missing");
    expect(
      gateResult([run("completed", "success", "2026-12-21T10:00:00Z"), run("completed", "failure", "2026-12-21T11:00:00Z")], HEAD).state,
    ).toBe("failed");
    expect(
      gateResult([run("completed", "failure", "2026-12-21T10:00:00Z"), run("completed", "success", "2026-12-21T11:00:00Z")], HEAD).state,
    ).toBe("passed");
    expect(gateResult([run("in_progress", "", "2026-12-21T11:00:00Z")], HEAD).state).toBe("running");
  });
});
