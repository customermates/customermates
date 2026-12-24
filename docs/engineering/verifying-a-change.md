# Verifying a product change

Every pull request is verified with the scripts in `scripts/verify`. They create their own PostgreSQL containers, databases and production builds, never touch another checkout, and end with one summary table. Run them in your own worktree. Every script prints its usage with `--help`. What GitHub CI runs is described under What CI runs in [Making a product change](./making-a-product-change.md).

## Steps

1. In your own worktree, run `yarn verify:fast`.
2. If it warns that the change touches a risky area (auth, roles and permissions, migrations, sending, billing), before a release, and before a maintainer merges a pull request: commit, push the branch and run `yarn verify:full` on that head (the full end-to-end gate below).
3. Read the summary table (see Reading the results): fix every new failure and the cause of every FLAKY test, then rerun the affected step.
4. Push; GitHub CI (`ci`, which includes the browser suite) runs on the pull request.

## Which tier when

| Change | Run | Expected time |
| --- | --- | --- |
| Any pull request | `yarn verify:fast` | about 25 to 35 min (static checks, the Vitest files affected since `origin/main` with database tests, Playwright on Cloud Chromium and self-hosted Chromium, the migration matrix when `prisma/` changed) |
| Auth, roles and permissions, migrations, sending (Inbox, drafts, Unipile), billing, before a release, or before merging | `yarn verify:full` | about 50 to 60 min (see The full end-to-end gate) |

A change that only touches Markdown documentation needs neither tier: CI classifies it as `docs` and runs no application checks.

Options: `--base origin/main`, `--browsers github|vm` (where the full tier's browser targets run, see below), `--offload [targets]` / `--no-offload` (on the VMs: run every Playwright target on this machine), `--no-e2e`, `--no-vitest`, `--no-static`, `--live` / `--no-live`, `--migrations` / `--no-migrations` (by default the full tier, or a change under `prisma/`), `--shards N` (Playwright shards per target on the VMs), `--no-image`, `--resume [run-id]`, `--no-fail-fast`. An invalid value is refused before anything runs: a `--tier` other than `fast` or `full`, a `--browsers` other than `github` or `vm` (or `github` with the fast tier or with `--offload`), an `--offload` entry that is not a Playwright target of the tier, or a `--shards` value that is not a whole number of at least 1.

## The full end-to-end gate

`yarn verify:full` is the gate before a pull request is merged. It needs the branch pushed and the worktree clean, because its browser part runs on GitHub on exactly the commit `origin` has; it refuses otherwise.

| Where | What | Time (measured 2026-12-21) |
| --- | --- | --- |
| GitHub, workflow **Full gate** (`.github/workflows/full-gate.yml`, started by the script on the branch's head) | The whole Tests workflow as `main` runs it: generated files, typecheck, lint, the whole Vitest suite in 4 shards, PostgreSQL 16, the rendered-page crawl and all five Playwright targets (Cloud Chromium, Firefox, mobile and self-hosted Chromium in 8 shards each, WebKit in 12), compared with the known-failure baseline. Beside it the self-hosted Docker image is built and started (`scripts/verify/image-smoke.mjs`). | about 45 to 50 min |
| This worktree, at the same time | Generated files, typecheck, lint, the whole Vitest suite, the migration matrix (PostgreSQL 17 and 16, fresh and upgraded from `origin/main`) and the live draft-send checks | about 15 min |

The script waits for the GitHub run, prints its progress and stops at the first failed job (a build, Vitest, static or incomplete shard job; new test failures in a complete shard fail the final `e2e` job). The result belongs to the commit: the newest dispatched Full gate run of that commit, shown on it as the check run `full-gate`. `yarn verify:gate --check <sha>` reads it from the runs of `full-gate.yml` (a check of the same name from a pull request's own workflow never counts) and exits 0 only when that commit passed. A second `yarn verify:full` on the same head reuses a passing or running gate instead of starting another; after a failure, `--resume` reruns only the failed jobs of that run. `yarn verify:gate` runs the GitHub part alone. Before merging, `yarn verify:gate --check <head sha>` must pass for the pull request's final head; a newer push needs a new gate.

Cost: one gate is about 830 runner minutes on GitHub (about 55 jobs). The repository is public, so GitHub's standard runners cost nothing and use none of the organisation's included minutes; the billing summary shows these minutes fully discounted.

**On the VMs instead** (`yarn verify:full --browsers vm`): for code that must not reach the public runners, such as a private security-advisory fork, or when GitHub is down. The five targets run through `workspace offload` with the old memory budget, one shard at a time per 16 GiB job, about 7.5 hours; the image is built and started through `workspace offload` as well. Both Chromium targets run first, and after the first failed shard nothing further starts (`--no-fail-fast` runs everything). The browser state of each run is kept in `.runs/verify/<run-id>/browsers.json`, written whenever an offloaded group reports back; when a run stopped at a failed or incomplete shard (a flake under load, an out-of-memory stop) and no source changed since, `--resume [run-id]` (default: the newest) reruns only the shards and the image without a pass. A group whose job never reported back (the local `verify:full` itself was killed) runs again whole. A resume across changed sources or another `--shards` is refused.

## Single steps

- `yarn test:shards`: the Vitest suite in parallel shards, each against its own copy of a migrated and seeded database. `--changed origin/main` runs only affected files.
- `yarn test:e2e:matrix --targets all --offload self-hosted-chromium,cloud-webkit,cloud-mobile`: the Playwright matrix. Targets: `cloud-chromium`, `cloud-firefox`, `cloud-webkit`, `cloud-mobile`, `self-hosted-chromium`. One production build per mode is reused across browsers and later runs until non-test sources change. Pass spec files after `--` to run a subset, for example `-- tests/e2e/pricing.spec.ts --repeat-each 3`. No target starts a demo-mode server, so `workspace-demo.spec.ts` (which runs only with `APP_MODE=demo`) is skipped in every target.
- `yarn test:migrations`: fresh database on PostgreSQL 17 and 16 (migrate, seed twice, `migrate status`, schema diff) and an upgrade from a database migrated and seeded by `origin/main`'s own code.
- `yarn verify:live`: live draft sends through the Unipile development application (see below).
- `yarn verify:gate`: the GitHub part of the full gate for the pushed HEAD (`--check [sha]`, `--resume`, `--no-wait`).
- `yarn verify:image`: build the self-hosted Docker image from this worktree, start it with PostgreSQL 16 as `docker-compose.yml` does, probe it (health check, API description, start page, session endpoint, every migration applied, running as `node`), restart it once and probe again; `--image <reference>` probes an image that is already built. Publish Docker Image runs the same probe on each platform before it pushes anything.

## Offloading browser targets

Browser suites are heavy. `--offload <targets>` hands those Playwright targets to the maintainers' `offload` command and copies the reports back from the machine it ran them on, one build mode per offload so a job never builds the self-hosted and the Cloud app at once. That command picks the less loaded of the offload machine and this one; on this machine the job runs in its own copy of the worktree with the same job slots and memory limit, and only when this machine has capacity to spare. With `--browsers vm` the full tier offloads every target by default, so several worktrees verifying at the same time do not load the primary machine; Playwright runs locally only with `--no-offload` (or with targets left out of `--offload`), and a local run gets at most 2 shards per target. The `offload` command is part of the maintainers' own tooling, so the option only works where that tooling is installed. Do not offload the Vitest suite: the remote mirror has no `.git`, so the Git-history convention tests cannot run there. Without the tooling, run `--no-offload` and expect a longer run.

## Reading the results

- **Known-failure baseline:** `tests/e2e/known-failures.json` lists tests known to fail on `main` per target. It is empty: `main` has no known Playwright failures. A failure not in it is a **new failure** and fails the run; nobody reruns `main` to find out whether a failure is pre-existing.
- **Flaky tests:** Playwright and Vitest retry a failed test once (`CRM_E2E_RETRIES`, `VITEST_RETRY`). A test that passes only on the retry is listed as **FLAKY** in the summary and in CI's job summary; it never disappears silently. Fix flaky tests by waiting for the real condition (hydration, a finished navigation or reload, a response), never with sleeps, forced clicks or weaker assertions.
- **Browser diagnostics:** every Playwright test also fails on an unexpected page error, app console error or app HTTP error (4xx or 5xx). HTTP errors are read from the response itself, so failed requests are caught in Firefox too, which logs none of them to the console. A test that causes one on purpose declares it as an expected diagnostic (`tests/e2e/browser-diagnostics.ts`); the diagnostics are attached to a failing test.
- **Now passing:** a baseline entry that passed is listed so it can be removed.
- Reports, traces and logs: `.runs/verify/<run-id>/` in the worktree; builds and HTML reports under `~/.cache/customermates-verify/`.
- To regenerate the baseline from a `main` run: `yarn test:e2e:baseline write .runs/verify/<run-id>/outcomes.json` (or download the `known-failures-candidate` artifact of the `main` or nightly E2E workflow). Each new entry needs a reason in the pull request. `compare` and `write` read the run's `summary.json` beside each `outcomes.json`, and `--targets a,b` names the targets that must all be covered. When the input does not stand for complete runs (a target or shard missing or reported twice, interrupted tests or tests that never started, a target without a test, an `outcomes.json` without its `summary.json`), both exit 2 without comparing or writing. An incomplete `e2e.mjs` run writes no `outcomes.json` at all.

## Browser tests

The browser suite and its helpers are in `tests/e2e/` ([README](../../tests/e2e/README.md)). Fixtures (`tests/e2e/fixtures.ts`) authenticate synthetic users, invoke production adapters and interactors and verify persistence rather than replacing the CRM with browser mocks. Do not use forced clicks, hidden controls, arbitrary retries, error suppression or weakened persistence assertions to turn a failure green. Find whether a failure comes from the product, a fixture that misses the real path, or a genuine platform constraint, and keep that distinction in the evidence.

## Live draft-send checks (test inboxes only)

`yarn verify:live` reads `UNIPILE_API_KEY`, `UNIPILE_TEST_SENDER_EMAIL`, `UNIPILE_TEST_RECEIVER_EMAIL` and `UNIPILE_TEST_MAIL_PASSWORD` from the environment of the command; when they are missing, it fetches them itself through the maintainers' own tooling (`scripts/verify/live-checks.mjs`). It refuses to run unless both fixture addresses match the salted hashes hard-coded in `tests/e2e/live/live-allowlist.mjs`. The fixture accounts are not pinned by id: before each run it finds the running IMAP account of each test inbox in the development application, and connects an inbox again with its own credentials (initial sync on) when its account is gone, or reconnects that account in place when it is not running (`tests/e2e/live/fixture-accounts.mjs`; `--preflight` does this too). The sender only has to be running. The receiver also needs a completed initial sync, because the backfill check reads its history: one that has been running for more than 30 minutes hangs at Unipile, so the script switches it off and on once, on the same account, and waits up to 20 minutes for the fresh one. A provider checkpoint or a second sync that does not complete stops the run for a maintainer. The guard loaded into the server lets only email sends from the two fixture accounts, confirmed with Unipile as running IMAP accounts of the test inboxes, to those two inboxes leave the machine; every other recipient, account, host and provider write is refused. It runs four browser checks (`tests/e2e/live/draft-send.live.ts`): a send to another address is refused without contacting the provider, a saved draft is sent once, an edited draft sends the edited text once, and a PDF draft prepared over MCP arrives with the file intact. Deliveries are counted read-only over IMAP. It then runs a read-only email backfill of the receiver inbox (`email-backfill.live.test.ts`; skip it with `--no-backfill`). Each run sends three real emails between the test inboxes; never point it at anything else. Setting up the development application itself is described in [Messaging and Unipile](./messaging.md).

## What to avoid

- Rerunning `origin/main` to learn which failures are pre-existing: read the baseline comparison instead.
- Running browser projects one after another, or one Playwright worker per project for the whole suite: use the matrix (parallel shards, balanced by recorded durations).
- Rerunning flakes by hand: the retry reports them as flaky; fix the cause.
- Building the same mode several times: the scripts reuse a build while the non-test sources are unchanged.
- Running the Vitest database suite next to many browsers on one machine: load makes its long transactions time out (Prisma P2028). The full tier runs every Playwright target on GitHub (or, with `--browsers vm`, offloads them), so this worktree's own processes run only Vitest and the static checks; an offloaded job that lands on this machine runs within its job slots and memory limit.
- Running the full tier's browsers on the VMs when GitHub can run them: it takes about 7.5 hours instead of under one and occupies a VM slot all that time.
