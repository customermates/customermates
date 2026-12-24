import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  baselineInput,
  compareWithBaseline,
  expectedShards,
  mergeOutcomes,
  runProblems,
  shardProblems,
  testOutcomes,
  updateBaseline,
} from "../lib/e2e-results.mjs";
import { assignShards } from "../lib/vitest-results.mjs";
import { e2eEnvironment } from "../lib/app-copy.mjs";
import { productionSecretRefusal } from "../../../core/config/secret-strength";
import {
  inboxHash,
  isTestInbox,
  TEST_ACCOUNT_IDS,
  TEST_INBOX_HASHES,
  unipileDecision,
} from "../../../tests/e2e/live/live-allowlist.mjs";
import { pickFixtureAccount, resolveFixtureAccounts } from "../../../tests/e2e/live/fixture-accounts.mjs";

const report = {
  suites: [
    {
      title: "records.spec.ts",
      file: "records.spec.ts",
      specs: [
        { title: "creates a record", file: "records.spec.ts", line: 4, tests: [{ projectName: "chromium", status: "expected", results: [{ status: "passed", duration: 10 }] }] },
        {
          title: "edits a record",
          file: "records.spec.ts",
          line: 20,
          tests: [{ projectName: "chromium", status: "flaky", results: [{ status: "failed", duration: 5, error: { message: "Timeout\nmore" } }, { status: "passed", duration: 6 }] }],
        },
      ],
      suites: [
        {
          title: "bulk",
          file: "records.spec.ts",
          specs: [
            { title: "deletes", file: "records.spec.ts", line: 40, tests: [{ projectName: "chromium", status: "unexpected", results: [{ status: "failed", error: { message: "\u001b[31mExpected 1\u001b[39m" } }, { status: "failed" }] }] },
            { title: "skipped", file: "records.spec.ts", line: 60, tests: [{ projectName: "chromium", status: "skipped", results: [] }] },
          ],
        },
      ],
    },
  ],
};

describe("Playwright result baseline", () => {
  const outcomes = testOutcomes(report);

  it("identifies tests by file and titles, without line numbers", () => {
    expect(outcomes.map((outcome) => [outcome.id, outcome.status])).toEqual([
      ["records.spec.ts › creates a record", "passed"],
      ["records.spec.ts › edits a record", "flaky"],
      ["records.spec.ts › bulk › deletes", "failed"],
      ["records.spec.ts › bulk › skipped", "skipped"],
    ]);
    expect(outcomes[2].error).toBe("Expected 1");
  });

  it("fails only on failures missing from the baseline and reports flaky and fixed tests", () => {
    const unknown = compareWithBaseline(outcomes, { failing: [], flaky: [] });
    expect(unknown.newFailures.map((outcome) => outcome.id)).toEqual(["records.spec.ts › bulk › deletes"]);
    expect(unknown.flakyTests.map((outcome) => [outcome.id, outcome.known])).toEqual([["records.spec.ts › edits a record", false]]);

    const known = compareWithBaseline(outcomes, { failing: ["records.spec.ts › bulk › deletes", "records.spec.ts › creates a record"], flaky: [] });
    expect(known.newFailures).toEqual([]);
    expect(known.knownFailures).toHaveLength(1);
    expect(known.fixed.map((outcome) => outcome.id)).toEqual(["records.spec.ts › creates a record"]);
  });

  it("keeps the worst outcome of a test seen in several shard reports", () => {
    const merged = mergeOutcomes([outcomes, outcomes.map((outcome) => ({ ...outcome, status: "passed" }))]);
    expect(merged.find((outcome) => outcome.id.endsWith("deletes"))?.status).toBe("failed");
  });

  it("writes failing and flaky tests per target, replacing or extending an entry", () => {
    const first = updateBaseline({ targets: {} }, "cloud-chromium", outcomes);
    expect(first.targets["cloud-chromium"]).toMatchObject({ tests: 4, failing: ["records.spec.ts › bulk › deletes"], flaky: ["records.spec.ts › edits a record"] });
    const replaced = updateBaseline(first, "cloud-chromium", outcomes.slice(0, 1));
    expect(replaced.targets["cloud-chromium"].failing).toEqual([]);
    const union = updateBaseline(first, "cloud-chromium", outcomes.slice(0, 1), { union: true });
    expect(union.targets["cloud-chromium"].failing).toEqual(["records.spec.ts › bulk › deletes"]);
  });
});

const playwrightTest = (status: string, results: object[], { expectedStatus = "passed", projectName = "chromium" } = {}) => ({
  projectName,
  status,
  expectedStatus,
  results,
});
const passed = playwrightTest("expected", [{ status: "passed" }]);
const stoppedAfterOneTest = [passed, playwrightTest("skipped", [{ status: "interrupted" }]), ...Array.from({ length: 82 }, () => playwrightTest("skipped", []))];
const playwrightReport = (tests: object[], { errors = [], shard = null }: { errors?: object[]; shard?: { current: number; total: number } | null } = {}) => ({
  errors,
  config: { shard },
  suites: [{ title: "a.spec.ts", file: "a.spec.ts", specs: tests.map((entry, index) => ({ title: `t${index}`, file: "a.spec.ts", line: index, tests: [entry] })) }],
});

describe("Playwright run completeness", () => {
  const skippedOnPurpose = playwrightTest("skipped", [{ status: "skipped" }], { expectedStatus: "skipped" });

  it("accepts a shard that ran every test, with or without failures", () => {
    expect(shardProblems({ code: 0, report: playwrightReport([passed, skippedOnPurpose]) })).toEqual([]);
    expect(shardProblems({ code: 1, report: playwrightReport([passed, playwrightTest("unexpected", [{ status: "failed" }, { status: "failed" }])]) })).toEqual([]);
  });

  it("rejects an interrupted shard even when every test in its report passed or was skipped", () => {
    // A stopped WebKit shard: exit 130, one interrupted test and the rest never started.
    const report = playwrightReport(stoppedAfterOneTest);
    expect(compareWithBaseline(testOutcomes(report), { failing: [], flaky: [] }).newFailures).toEqual([]);
    expect(shardProblems({ code: 130, report })).toEqual(["exit 130", "1 interrupted test(s)", "82 test(s) never started"]);
    expect(shardProblems({ code: 0, report })).toEqual(["1 interrupted test(s)", "82 test(s) never started"]);
  });

  it("rejects a missing report, a global error, an unexpected exit and exit 1 without a failure", () => {
    expect(shardProblems({ code: 1, report: null })).toEqual(["no report (exit 1)"]);
    const timedOut = { message: "Error: Timed out waiting 600000ms from config.webServer.\nmore" };
    expect(shardProblems({ code: 1, report: playwrightReport([playwrightTest("skipped", [])], { errors: [timedOut] }) })).toEqual([
      "1 global error(s): Error: Timed out waiting 600000ms from config.webServer.",
      "1 test(s) never started",
    ]);
    expect(shardProblems({ code: 137, report: playwrightReport([passed]) })).toEqual(["exit 137"]);
    expect(shardProblems({ code: 1, report: playwrightReport([passed]) })).toEqual(["exit 1 without a failed test"]);
  });

  it("rejects a --shard-index shard that a filter left empty, but not one skipped on purpose", () => {
    expect(shardProblems({ code: 0, report: playwrightReport([]), selected: true })).toEqual(["no test in the selected shard"]);
    expect(shardProblems({ code: 0, report: { suites: [] }, selected: true })).toEqual(["no test in the selected shard"]);
    expect(shardProblems({ code: 0, report: playwrightReport([skippedOnPurpose]), selected: true })).toEqual([]);
    expect(shardProblems({ code: 0, report: playwrightReport([]) })).toEqual([]);
  });

  it("rejects a target without any test, and accepts an empty sibling shard of a target that has tests", () => {
    const expected = expectedShards({ targets: ["cloud-chromium"], shards: 2, shardIndex: "" });
    const shards = [
      { shard: 1, code: 0, problems: [] },
      { shard: 2, code: 0, problems: [] },
    ];
    const outcome = testOutcomes(playwrightReport([passed]));
    expect(runProblems({ runId: "r1", expected, entries: [{ target: "cloud-chromium", outcomes: outcome, shardResults: shards }] })).toEqual([]);
    expect(runProblems({ runId: "r1", expected, entries: [{ target: "cloud-chromium", outcomes: [], shardResults: shards }] })).toEqual([
      { target: "cloud-chromium", problem: "no test reported" },
    ]);
    expect(runProblems({ runId: "r1", expected, entries: [{ target: "cloud-chromium", shardResults: shards, remote: true }] })).toEqual([
      { target: "cloud-chromium", problem: "no test reported" },
    ]);
    const skippedOnly = testOutcomes(playwrightReport([skippedOnPurpose]));
    expect(runProblems({ runId: "r1", expected, entries: [{ target: "cloud-chromium", outcomes: skippedOnly, shardResults: shards }] })).toEqual([]);
  });

  it("requires every expected target and shard exactly once, complete and from this run", () => {
    const expected = expectedShards({ targets: ["cloud-chromium", "cloud-webkit"], shards: 2, shardIndex: "" });
    expect(expected).toHaveLength(4);
    expect(expectedShards({ targets: ["cloud-chromium"], shards: 4, shardIndex: "3" })).toEqual([{ target: "cloud-chromium", shard: 3 }]);
    const shard = (number: number, problems: string[] = []) => ({ shard: number, code: problems.length ? 130 : 0, problems });
    const outcomes = testOutcomes(playwrightReport([passed]));
    const complete = [
      { target: "cloud-chromium", outcomes, shardResults: [shard(1), shard(2)] },
      { target: "cloud-webkit", outcomes, shardResults: [shard(1), shard(2)] },
    ];
    expect(runProblems({ runId: "r1", expected, entries: complete })).toEqual([]);

    const problems = (entries: object[], runId = "r1") => runProblems({ runId, expectedRunId: "r1", expected, entries }).map(({ target, problem }) => `${target ?? "run"}: ${problem}`);
    expect(problems(complete, "r0")).toEqual(["run: the results are of run r0, not of this run r1"]);
    expect(problems([complete[0]])).toEqual(["cloud-webkit: no result"]);
    expect(problems([...complete, complete[1]])).toEqual(["cloud-webkit: reported 2 times"]);
    expect(problems([...complete, { target: "cloud-mobile", shardResults: [shard(1)] }])).toEqual(["cloud-mobile: not asked for"]);
    expect(problems([complete[0], { target: "cloud-webkit", shardResults: [shard(1), shard(1), shard(3)] }])).toEqual([
      "cloud-webkit: shard 1 reported 2 times",
      "cloud-webkit: shard 2 missing",
      "cloud-webkit: shard 3 was not planned",
    ]);
    expect(problems([complete[0], { target: "cloud-webkit", shardResults: [shard(1), shard(2, ["exit 130"])] }])).toEqual(["cloud-webkit: shard 2: exit 130"]);
    expect(problems([complete[0], { target: "cloud-webkit", error: "offload exited 255 without a report" }])).toEqual([
      "cloud-webkit: offload exited 255 without a report",
    ]);
  });
});

describe("Playwright baseline input", () => {
  const outcome = (id: string) => ({ id, file: "a.spec.ts", line: 1, status: "passed", duration: 1 });
  // One CI shard's artifact: outcomes.json and the summary.json e2e.mjs writes beside it.
  const ciShard = (target: string, shard: number, shards: number, ids: string[]) => ({
    outcomes: { [target]: ids.map(outcome) },
    summary: { runId: "ci", shardsPerTarget: shards, shardIndex: String(shard), problems: [], targets: [{ target, shardsPerTarget: shards, shardResults: [{ shard, code: 0, problems: [] }] }] },
  });
  const reader = (artifacts: Record<string, { outcomes?: object; summary?: object; report?: object }>) => (file: string) => {
    const [directory, name] = file.split("/");
    const artifact = artifacts[directory];
    if (!artifact) return null;
    return (name === "summary.json" ? artifact.summary : name === "outcomes.json" ? artifact.outcomes : artifact.report) ?? null;
  };

  it("rejects the report of a run stopped after one test before comparing or writing it", () => {
    const interrupted = playwrightReport(stoppedAfterOneTest);
    const { problems } = baselineInput({ target: "cloud-chromium", files: ["run/results.json"], read: reader({ run: { report: interrupted } }) });
    expect(problems).toEqual(["run/results.json: 1 interrupted test(s)", "run/results.json: 82 test(s) never started"]);

    const complete = baselineInput({ target: "cloud-chromium", files: ["run/results.json"], read: reader({ run: { report: playwrightReport([passed]) } }) });
    expect(complete.problems).toEqual([]);
    expect(complete.byTarget["cloud-chromium"]).toHaveLength(1);
  });

  it("requires raw reports of the target's project, one per Playwright shard", () => {
    const read = reader({
      one: { report: playwrightReport([passed], { shard: { current: 1, total: 2 } }) },
      two: { report: playwrightReport([passed], { shard: { current: 2, total: 2 } }) },
      plain: { report: playwrightReport([passed]) },
      firefox: { report: playwrightReport([playwrightTest("expected", [{ status: "passed" }], { projectName: "firefox" })]) },
    });
    expect(baselineInput({ target: "cloud-chromium", files: ["one/r.json", "two/r.json"], read }).problems).toEqual([]);
    expect(baselineInput({ target: "cloud-chromium", files: ["one/r.json", "one/r.json"], read }).problems).toEqual([
      "cloud-chromium: shard 1 of 2 reported 2 times (one/r.json, one/r.json)",
      "cloud-chromium: shard 2 of 2 missing",
    ]);
    expect(baselineInput({ target: "cloud-chromium", files: ["plain/r.json", "plain/r.json"], read }).problems).toEqual([
      "cloud-chromium: shard 1 of 1 reported 2 times (plain/r.json, plain/r.json)",
    ]);
    expect(baselineInput({ target: "cloud-chromium", files: ["firefox/r.json"], read }).problems).toEqual([
      "firefox/r.json: holds firefox tests, not cloud-chromium's chromium project",
    ]);
  });

  it("rejects a duplicated shard artifact that keeps the file count but loses coverage", () => {
    const artifacts = {
      s1: ciShard("cloud-chromium", 1, 3, ["a", "b"]),
      s2: ciShard("cloud-chromium", 2, 3, ["c"]),
      s3: ciShard("cloud-chromium", 3, 3, ["d"]),
      w1: ciShard("cloud-webkit", 1, 1, ["a"]),
    };
    const read = reader({ ...artifacts, s3copy: artifacts.s2 });
    const files = (...directories: string[]) => directories.map((directory) => `${directory}/outcomes.json`);

    const complete = baselineInput({ files: files("s1", "s2", "s3", "w1"), targets: ["cloud-chromium", "cloud-webkit"], read });
    expect(complete.problems).toEqual([]);
    expect(complete.byTarget["cloud-chromium"].map((entry) => entry.id)).toEqual(["a", "b", "c", "d"]);

    expect(baselineInput({ files: files("s1", "s2", "s3copy", "w1"), read }).problems).toEqual([
      "cloud-chromium: shard 2 of 3 reported 2 times (s2/outcomes.json, s3copy/outcomes.json)",
      "cloud-chromium: shard 3 of 3 missing",
    ]);
    expect(baselineInput({ files: files("s1", "s2", "s3"), targets: ["cloud-chromium", "cloud-webkit"], read }).problems).toEqual(["cloud-webkit: no result"]);
    expect(baselineInput({ files: files("s1", "s2", "s3", "w1"), targets: ["cloud-chromium"], read }).problems).toEqual(["cloud-webkit: not asked for"]);
  });

  it("rejects outcomes without their summary, from an incomplete run, or without any test", () => {
    const shard = ciShard("cloud-chromium", 1, 1, ["a"]);
    expect(baselineInput({ files: ["bare/outcomes.json"], read: reader({ bare: { outcomes: shard.outcomes } }) }).problems).toEqual([
      "bare/outcomes.json: no summary.json beside it, so its targets and shards cannot be checked",
    ]);
    const stopped = { ...shard, summary: { ...shard.summary, problems: [{ target: "cloud-chromium", problem: "shard 1: exit 130" }] } };
    expect(baselineInput({ files: ["stopped/outcomes.json"], read: reader({ stopped }) }).problems).toEqual([
      "stopped/outcomes.json: [cloud-chromium] shard 1: exit 130",
    ]);
    const empty = ciShard("cloud-chromium", 1, 1, []);
    expect(baselineInput({ files: ["empty/outcomes.json"], read: reader({ empty }) }).problems).toEqual(["cloud-chromium: no test reported"]);
    const renamed = { ...shard, outcomes: { "cloud-webkit": [outcome("a")] } };
    expect(baselineInput({ files: ["renamed/outcomes.json"], read: reader({ renamed }) }).problems).toEqual([
      "renamed/outcomes.json: names cloud-webkit, its summary.json cloud-chromium",
    ]);
    expect(baselineInput({ files: ["gone/outcomes.json"], read: reader({}) }).problems).toEqual(["gone/outcomes.json: not found"]);
  });
});

describe("Playwright server environment", () => {
  it("gives the built server secrets it accepts in both modes, the same for every process of a run", () => {
    const secret = "synthetic-ci-e2e-auth-secret-0123456789abcdef";
    for (const mode of ["cloud", "self-hosted"] as const) {
      const environment = e2eEnvironment(mode, { baseUrl: "http://127.0.0.1:4499", databaseUrl: "unused", secret });
      expect(
        productionSecretRefusal({
          appMode: mode,
          authSecret: environment.BETTER_AUTH_SECRET,
          cronSecret: environment.CRON_SECRET,
        }),
      ).toBeNull();
      expect(environment.CRON_SECRET).toBe(
        e2eEnvironment(mode, { baseUrl: "http://127.0.0.1:4500", databaseUrl: "other", secret }).CRON_SECRET,
      );
    }
  });
});

describe("Vitest shard assignment", () => {
  it("balances recorded durations and spreads unknown files", () => {
    const shards = assignShards(["a", "b", "c", "d", "e"], 2, { a: 100, b: 60, c: 50, d: 10 });
    const load = (files: string[]) => files.reduce((total, file) => total + ({ a: 100, b: 60, c: 50, d: 10 }[file] ?? 50), 0);
    expect(shards.flat().sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(Math.abs(load(shards[0]) - load(shards[1]))).toBeLessThanOrEqual(60);
  });
});

// live-checks.mjs resolves the fixture accounts per run and passes them in the environment; here, one stands in.
const FIXTURE_ACCOUNT = "acc_fixturesender";
beforeAll(() => TEST_ACCOUNT_IDS.add(FIXTURE_ACCOUNT));
afterAll(() => TEST_ACCOUNT_IDS.delete(FIXTURE_ACCOUNT));

describe("live-check fixture accounts", () => {
  const inbox = "fixture-inbox@example.test";
  const receiverInbox = "fixture-receiver@example.test";
  const account = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    name: inbox,
    provider: "imap",
    status: "running",
    created_at: "2026-12-20T10:00:00.000Z",
    initial_sync: { status: "completed", started_at: "2026-12-20T10:00:01.000Z" },
    ...overrides,
  });

  beforeAll(() => [inbox, receiverInbox].forEach((address) => TEST_INBOX_HASHES.add(inboxHash(address))));
  afterAll(() => [inbox, receiverInbox].forEach((address) => TEST_INBOX_HASHES.delete(inboxHash(address))));

  it("trusts no account id unless the run passed one in", () => {
    expect(TEST_ACCOUNT_IDS.has("")).toBe(false);
    expect([...TEST_ACCOUNT_IDS]).toEqual([FIXTURE_ACCOUNT]);
  });

  it("picks the newest running IMAP account of the inbox and ignores every other account", () => {
    const accounts = [
      account("acc_old", { created_at: "2026-11-18T08:13:35.000Z" }),
      account("acc_new"),
      account("acc_errored", { status: "errored", created_at: "2026-12-20T11:00:00.000Z" }),
      account("acc_google", { provider: "google", created_at: "2026-12-20T11:00:00.000Z" }),
      account("acc_other", { name: "someone@example.test", created_at: "2026-12-20T11:00:00.000Z" }),
    ];
    expect(pickFixtureAccount(accounts, " Fixture-Inbox@Example.test ")?.id).toBe("acc_new");
    // A stale account is returned to be reconnected in place, never duplicated; another identity never is.
    expect(pickFixtureAccount([account("acc_stale", { status: "disconnected" })], inbox)?.id).toBe("acc_stale");
    expect(pickFixtureAccount([account("acc_other", { name: "someone@example.test" })], inbox)).toBeNull();
  });

  describe("resolving and reconnecting", () => {
    const password = "fixture-password-value";
    const apiKey = "fixture-api-key-value";
    type Call = { method: string; path: string; body: Record<string, unknown> | null };
    /** What an account shows as its initial sync, after the settings posted for it in this run (true for on). */
    type SyncAnswer = (id: string, posted: unknown[]) => { status: string; started_at?: string } | null;

    function provider(accounts: Record<string, unknown>[], answers: { intent?: Record<string, unknown>; sync?: SyncAnswer } = {}) {
      const calls: Call[] = [];
      const postedFor = (id: string) =>
        calls.filter((call) => call.body?.account_id === id).map((call) => (call.body?.config as { initial_sync_enable: unknown }).initial_sync_enable);
      const fetchImpl = async (url: string, init: RequestInit = {}) => {
        const { pathname } = new URL(url);
        const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
        calls.push({ method: init.method ?? "GET", path: pathname, body });
        const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
        if (pathname === "/v2/accounts") return json({ object: "Accounts", data: accounts, has_more: false });
        if (pathname === "/v2/auth/intent")
          return json(answers.intent ?? { object: "Account", ...account(String(body?.account_id ?? "acc_connected")) });
        const id = String(pathname.split("/").pop());
        const found = accounts.find((entry) => entry.id === id) ?? (id === "acc_connected" ? account("acc_connected") : null);
        const initialSync = answers.sync ? answers.sync(id, postedFor(id)) : { status: "completed" };
        return found ? json({ ...found, status: "running", initial_sync: initialSync }) : json({ type: "api/resource_not_found" }, 404);
      };
      return { calls, fetchImpl };
    }
    const resolve = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, overrides: Record<string, unknown> = {}) =>
      resolveFixtureAccounts({
        apiKey,
        senderAddress: inbox,
        receiverAddress: inbox,
        password,
        fetchImpl: fetchImpl as typeof fetch,
        pollMs: 0,
        ...overrides,
      });

    it("refuses an address that is not a test inbox before contacting the provider", async () => {
      const { calls, fetchImpl } = provider([]);
      await expect(resolve(fetchImpl, { senderAddress: "someone@example.test" })).rejects.toThrow(/not the designated test inboxes/);
      expect(calls).toEqual([]);
    });

    it("uses a running account without submitting credentials", async () => {
      const { calls, fetchImpl } = provider([account("acc_new")]);
      expect(await resolve(fetchImpl)).toEqual({ sender: "acc_new", receiver: "acc_new", reconnected: [] });
      expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
    });

    it("connects a missing inbox once per role, and reconnects a stale account in place", async () => {
      const missing = provider([]);
      expect((await resolve(missing.fetchImpl)).reconnected).toEqual(["sender", "receiver"]);
      const posts = missing.calls.filter((call) => call.method === "POST");
      expect(posts.map((call) => call.path)).toEqual(["/v2/auth/intent", "/v2/auth/intent"]);
      expect(posts[0].body).toMatchObject({ provider: "imap", config: { initial_sync_enable: true } });
      expect(posts[0].body).not.toHaveProperty("account_id");

      const stale = provider([account("acc_stale", { status: "errored" })]);
      await resolve(stale.fetchImpl);
      expect(stale.calls.find((call) => call.method === "POST")?.body).toMatchObject({ account_id: "acc_stale" });

      const duplicated = provider([account("acc_stale", { status: "errored" })], {
        intent: { object: "Account", ...account("acc_duplicate") },
      });
      await expect(resolve(duplicated.fetchImpl)).rejects.toThrow(/created a different account/);
    });

    it("stops at a provider checkpoint without leaking the credentials", async () => {
      const { fetchImpl } = provider([], { intent: { object: "AuthenticationCheckpoint", checkpoint: { type: "OTP" } } });
      const error = await resolve(fetchImpl).then(
        () => null,
        (reason: unknown) => reason,
      );
      if (!(error instanceof Error)) throw new Error("Expected the checkpoint to stop the run");
      expect(error.message).toMatch(/OTP checkpoint; a maintainer has to connect it/);
      for (const secret of [inbox, password, apiKey]) expect(error.message).not.toContain(secret);
    });

    describe("with an initial sync that has not finished", () => {
      const accounts = [account("acc_sender"), account("acc_receiver", { name: receiverInbox })];
      const both = { sender: "acc_sender", receiver: "acc_receiver" };
      const startedMinutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
      const finished = { status: "completed", started_at: "2026-12-20T10:00:01.000Z" };
      const resolveBoth = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, log?: (message: string) => void) =>
        resolve(fetchImpl, { receiverAddress: receiverInbox, log });
      const settingsPosted = (calls: Call[]) => calls.filter((call) => call.method !== "GET").map(({ method, path, body }) => ({ method, path, account: body?.account_id, config: body?.config }));

      afterEach(() => void vi.useRealTimers());

      it("takes a sender whose sync still runs, because only the receiver's history is read", async () => {
        const running = { status: "running", started_at: startedMinutesAgo(900) };
        const { calls, fetchImpl } = provider(accounts, { sync: (id) => (id === "acc_sender" ? running : finished) });
        expect(await resolveBoth(fetchImpl)).toEqual({ ...both, reconnected: [] });
        expect(settingsPosted(calls)).toEqual([]);
      });

      it("waits for the receiver's sync and leaves it alone for 30 minutes", async () => {
        const running = { status: "running", started_at: startedMinutesAgo(29) };
        let reads = 0;
        const { calls, fetchImpl } = provider(accounts, { sync: (id) => (id === "acc_receiver" && ++reads < 3 ? running : finished) });
        expect(await resolveBoth(fetchImpl)).toEqual({ ...both, reconnected: [] });
        expect(reads).toBe(3);
        expect(settingsPosted(calls)).toEqual([]);
      });

      it("switches a sync that hangs off and on once, on the same account, and waits for the fresh one", async () => {
        const hanging = { status: "running", started_at: startedMinutesAgo(31) };
        const fresh = startedMinutesAgo(0);
        // Right after the switch the provider may still show the sync that was stopped, in whatever state it ended.
        const afterwards = [{ ...hanging, status: "failed" }, { ...hanging, status: "completed" }, null, { status: "running", started_at: fresh }, { status: "completed", started_at: fresh }];
        const { calls, fetchImpl } = provider(accounts, {
          sync: (id, posted) => (id === "acc_sender" ? finished : posted.includes(true) ? (afterwards.shift() ?? null) : hanging),
        });
        const logged: string[] = [];
        expect(await resolveBoth(fetchImpl, (message) => logged.push(message))).toEqual({ ...both, reconnected: [] });
        expect(afterwards).toEqual([]);
        expect(settingsPosted(calls)).toEqual(
          [false, true].map((enabled) => ({ method: "POST", path: "/v2/auth/intent", account: "acc_receiver", config: { initial_sync_enable: enabled } })),
        );
        expect(logged.join("\n")).toMatch(/receiver test inbox has been running for 31 min/);
        for (const secret of [inbox, receiverInbox, password, apiKey]) expect(logged.join("\n")).not.toContain(secret);
      });

      it("ends with a clear message when the fresh sync hangs too", async () => {
        vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T01:00:00.000Z") });
        const hanging = { status: "running", started_at: startedMinutesAgo(31) };
        const { calls, fetchImpl } = provider(accounts, {
          sync: (id) => {
            vi.setSystemTime(Date.now() + 5 * 60_000);
            return id === "acc_sender" ? finished : hanging;
          },
        });
        await expect(resolveBoth(fetchImpl)).rejects.toThrow(/receiver test inbox was not ready after 20 min .*, although its initial sync was switched off and on once; a maintainer has to look/);
        expect(settingsPosted(calls)).toHaveLength(2);
      });

      it("never goes on with another account than the one that hangs", async () => {
        const { calls, fetchImpl } = provider(accounts, {
          intent: { object: "Account", ...account("acc_duplicate", { name: receiverInbox }) },
          sync: (id) => (id === "acc_sender" ? finished : { status: "running", started_at: startedMinutesAgo(31) }),
        });
        await expect(resolveBoth(fetchImpl)).rejects.toThrow(/created a different account/);
        expect(settingsPosted(calls)).toHaveLength(1);
      });

      it("switches the receiver's sync on when an earlier run stopped while it was off", async () => {
        const withoutSync = [accounts[0], { ...accounts[1], initial_sync: undefined }];
        const { calls, fetchImpl } = provider(withoutSync, { sync: (id, posted) => (id === "acc_sender" || posted.includes(true) ? finished : null) });
        expect(await resolveBoth(fetchImpl)).toEqual({ ...both, reconnected: ["receiver"] });
        expect(settingsPosted(calls)).toEqual([{ method: "POST", path: "/v2/auth/intent", account: "acc_receiver", config: { initial_sync_enable: true } }]);
      });
    });
  });

  it("refuses an address that is not a designated test inbox", () => {
    expect(() => pickFixtureAccount([account("acc_new", { name: "someone@example.test" })], "someone@example.test")).toThrow(
      /not a designated test inbox/,
    );
  });
});

describe("live-check egress guard", () => {
  const send = (account: string, to: string[]) => {
    const url = new URL(`https://api.unipile.com/v2/${account}/emails/send`);
    return unipileDecision("POST", url, url.href, { body: JSON.stringify({ to: to.map((identifier) => ({ identifier })) }) });
  };

  it("matches test inboxes by salted hash only", () => {
    expect(inboxHash(" Someone@Example.test ")).toBe(inboxHash("someone@example.test"));
    expect(isTestInbox("someone@example.test")).toBe(false);
  });

  it("refuses sends to other addresses, from other accounts, and every other provider write", async () => {
    expect(await send(FIXTURE_ACCOUNT, ["someone@example.test"])).toMatchObject({ status: 422 });
    expect(await send("acc_other", ["someone@example.test"])).toMatchObject({ status: 422 });
    expect(await send(FIXTURE_ACCOUNT, [])).toMatchObject({ status: 422 });
    const remove = new URL(`https://api.unipile.com/v2/accounts/${FIXTURE_ACCOUNT}`);
    expect(await unipileDecision("DELETE", remove, remove.href, {})).toMatchObject({ status: 403 });
    const chat = new URL(`https://api.unipile.com/v2/${FIXTURE_ACCOUNT}/chats`);
    expect(await unipileDecision("POST", chat, chat.href, { body: "{}" })).toMatchObject({ status: 403 });
    expect(await unipileDecision("GET", remove, remove.href, {})).toBeNull();
  });
});

describe("live-check multipart sends", () => {
  const fixture = "multipart-fixture@example.test";
  const account = FIXTURE_ACCOUNT;
  const url = new URL(`https://api.unipile.com/v2/${account}/emails/send`);

  beforeAll(() => TEST_INBOX_HASHES.add(inboxHash(fixture)));
  afterAll(() => TEST_INBOX_HASHES.delete(inboxHash(fixture)));

  function formWithRecipient() {
    const form = new FormData();
    form.append("account_id", account);
    form.append("to[0][email]", fixture);
    form.append("attachments", new Blob(["%PDF"], { type: "application/pdf" }), "invoice.pdf");
    return form;
  }

  it("accepts the test inbox in FormData and SDK Request bodies without consuming the request", async () => {
    const form = formWithRecipient();
    expect(await unipileDecision("POST", url, url.href, { body: form })).toBeNull();
    const request = new Request(url, { method: "POST", body: form });
    expect(await unipileDecision("POST", url, request)).toBeNull();
    expect(request.bodyUsed).toBe(false);
    expect((await request.formData()).get("to[0][email]")).toBe(fixture);
  });

  it.each(["buffer", "view"])("accepts multipart %s bodies produced by fetchWithTimeout", async (shape) => {
    const request = new Request(url, { method: "POST", body: formWithRecipient() });
    const bytes = await request.arrayBuffer();
    const body = shape === "buffer" ? bytes : new Uint8Array(bytes);
    expect(await unipileDecision("POST", url, url.href, { headers: request.headers, body })).toBeNull();
  });

  it.each(["to", "cc", "bcc"])("refuses a non-test %s recipient in a raw multipart body", async (field) => {
    const form = formWithRecipient();
    form.append(`${field}[1][email]`, "outsider@example.invalid");
    const request = new Request(url, { method: "POST", body: form });
    expect(
      await unipileDecision("POST", url, url.href, { headers: request.headers, body: await request.arrayBuffer() }),
    ).toMatchObject({ status: 422, reason: "a recipient is not a designated test inbox" });
  });

  it("forwards a send only when the provider confirms the sending account", async () => {
    const decide = (verifyAccount: (id: string) => Promise<boolean>) =>
      unipileDecision("POST", url, url.href, { body: formWithRecipient() }, { verifyAccount });
    const asked: string[] = [];
    expect(await decide(async (id) => (asked.push(id), true))).toBeNull();
    expect(asked).toEqual([account]);
    const refused = { status: 422, reason: "the sending account is not a test inbox account" };
    expect(await decide(async () => false)).toMatchObject(refused);
    expect(await decide(async () => Promise.reject(new Error("provider down")))).toMatchObject(refused);
  });

  it("refuses malformed multipart data and non-fixture sending accounts", async () => {
    expect(
      await unipileDecision("POST", url, url.href, {
        headers: { "content-type": "multipart/form-data; boundary=missing" },
        body: new TextEncoder().encode("invalid multipart"),
      }),
    ).toMatchObject({ status: 422 });
    const outsider = new URL("https://api.unipile.com/v2/acc_other/emails/send");
    expect(await unipileDecision("POST", outsider, outsider.href, { body: formWithRecipient() })).toMatchObject({
      status: 422,
      reason: "the sending account is not a fixture account",
    });
  });
});
