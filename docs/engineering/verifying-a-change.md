# Verifying a product change

Every pull request is verified with the scripts in `scripts/verify`. They create their own PostgreSQL containers, databases and production builds, never touch another checkout, and end with one summary table. Run them in your own worktree. Every script prints its usage with `--help`. What GitHub CI runs is described under What CI runs in [Making a product change](./making-a-product-change.md).

## Steps

1. In your own worktree, run `yarn verify:fast`.
2. If it warns that the change touches a risky area (auth, roles and permissions, migrations, sending, billing), or before a release, run `yarn verify:full` before merging.
3. Read the summary table (see Reading the results): fix every new failure and the cause of every FLAKY test, then rerun the affected step.
4. Push; GitHub CI (`ci`, which includes the browser suite) runs on the pull request.

## Which tier when

| Change | Run | Expected time |
| --- | --- | --- |
| Any pull request | `yarn verify:fast` | about 25 to 35 min (static checks, the Vitest files affected since `origin/main` with database tests, Playwright on Cloud Chromium and self-hosted Chromium, the migration matrix when `prisma/` changed) |
| Auth, roles and permissions, migrations, sending (Inbox, drafts, Unipile), billing, or before a release | `yarn verify:full` | about 50 min (whole Vitest suite, migration matrix, all five Playwright targets offloaded, live draft-send checks) |

A change that only touches Markdown documentation needs neither tier: CI classifies it as `docs` and runs no application checks.

Options: `--base origin/main`, `--offload [targets]` / `--no-offload` (run every Playwright target on this machine), `--no-e2e`, `--no-vitest`, `--no-static`, `--live` / `--no-live`, `--migrations` / `--no-migrations` (by default the full tier, or a change under `prisma/`), `--shards N` (Playwright shards per target). An invalid value is refused before anything runs: a `--tier` other than `fast` or `full`, an `--offload` entry that is not a Playwright target of the tier, or a `--shards` value that is not a whole number of at least 1.

## Single steps

- `yarn test:shards`: the Vitest suite in parallel shards, each against its own copy of a migrated and seeded database. `--changed origin/main` runs only affected files.
- `yarn test:e2e:matrix --targets all --offload self-hosted-chromium,cloud-webkit,cloud-mobile`: the Playwright matrix. Targets: `cloud-chromium`, `cloud-firefox`, `cloud-webkit`, `cloud-mobile`, `self-hosted-chromium`. One production build per mode is reused across browsers and later runs until non-test sources change. Pass spec files after `--` to run a subset, for example `-- tests/e2e/pricing.spec.ts --repeat-each 3`. No target starts a demo-mode server, so `workspace-demo.spec.ts` (which runs only with `APP_MODE=demo`) is skipped in every target.
- `yarn test:migrations`: fresh database on PostgreSQL 17 and 16 (migrate, seed twice, `migrate status`, schema diff) and an upgrade from a database migrated and seeded by `origin/main`'s own code.
- `yarn verify:live`: live draft sends through the Unipile development application (see below).

## Offloading browser targets

Browser suites are heavy. `--offload <targets>` hands those Playwright targets to the maintainers' `offload` command and copies the reports back from the machine it ran them on, one build mode per offload so a job never builds the self-hosted and the Cloud app at once. That command picks the less loaded of the offload machine and this one; on this machine the job runs in its own copy of the worktree with the same job slots and memory limit, and only when this machine has capacity to spare. The full tier offloads every target by default, so several worktrees verifying at the same time do not load the primary machine; Playwright runs locally only with `--no-offload` (or with targets left out of `--offload`), and a local run gets at most 2 shards per target. The `offload` command is part of the maintainers' own tooling, so the option only works where that tooling is installed. Do not offload the Vitest suite: the remote mirror has no `.git`, so the Git-history convention tests cannot run there. Without the tooling, run `--no-offload` and expect a longer run.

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

`yarn verify:live` reads `UNIPILE_API_KEY`, `UNIPILE_TEST_SENDER_EMAIL`, `UNIPILE_TEST_RECEIVER_EMAIL` and `UNIPILE_TEST_MAIL_PASSWORD` from the environment of the command; when they are missing, it fetches them itself through the maintainers' own tooling (`scripts/verify/live-checks.mjs`). It refuses to run unless both fixture addresses match the salted hashes hard-coded in `tests/e2e/live/live-allowlist.mjs`. The fixture accounts are not pinned by id: before each run it finds the running IMAP account of each test inbox in the development application, and connects an inbox again with its own credentials (initial sync on, waiting until it completes) when its account is gone, or reconnects that account in place when it is not running (`tests/e2e/live/fixture-accounts.mjs`; `--preflight` does this too); a provider checkpoint stops the run for a maintainer. The guard loaded into the server lets only email sends from the two fixture accounts, confirmed with Unipile as running IMAP accounts of the test inboxes, to those two inboxes leave the machine; every other recipient, account, host and provider write is refused. It runs four browser checks (`tests/e2e/live/draft-send.live.ts`): a send to another address is refused without contacting the provider, a saved draft is sent once, an edited draft sends the edited text once, and a PDF draft prepared over MCP arrives with the file intact. Deliveries are counted read-only over IMAP. It then runs a read-only email backfill of the receiver inbox (`email-backfill.live.test.ts`; skip it with `--no-backfill`). Each run sends three real emails between the test inboxes; never point it at anything else. Setting up the development application itself is described in [Messaging and Unipile](./messaging.md).

## What to avoid

- Rerunning `origin/main` to learn which failures are pre-existing: read the baseline comparison instead.
- Running browser projects one after another, or one Playwright worker per project for the whole suite: use the matrix (parallel shards, balanced by recorded durations).
- Rerunning flakes by hand: the retry reports them as flaky; fix the cause.
- Building the same mode several times: the scripts reuse a build while the non-test sources are unchanged.
- Running the Vitest database suite next to many browsers on one machine: load makes its long transactions time out (Prisma P2028). The full tier offloads every Playwright target, so this worktree's own processes run only Vitest and the static checks; an offloaded job that lands on this machine runs within its job slots and memory limit.
