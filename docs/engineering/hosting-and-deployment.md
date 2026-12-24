# Hosting, database and error monitoring

How Customermates is deployed, how its databases are provisioned and migrated, how application errors are reported, and how to respond to an incident. Variable names appear here; secret values never do. They live in Vercel or the provider integration.

## Rules

- Production deploys only from a squash merge to protected `main` in `customermates/customermates` ([Making a product change](./making-a-product-change.md)). Nobody deploys production from a local tree.
- Reading deployments, build and runtime logs (including the `application-error` reports), aliases and redacted variable names is open to everyone who works on the project. Every production-facing action (promotion, rollback, domain changes, variable mutation, production data work) is a manual step taken by a maintainer, including during an incident. Prepare the action to one click and state its effect.
- Feature code, previews and automation hold no production database credential. Diagnose production through the deployed application and its runtime logs.
- Work and verify on the local app with a disposable local PostgreSQL, never on the hosted demo, cloud or production app.
- Secret values live in Vercel or the provider integration. Tracked code and documentation carry variable names only.

## Vercel

### Deployment topology

| Git state | Vercel result | Data |
| --- | --- | --- |
| Push or pull request on a change branch | Persistent preview at its deterministic domain, built only for pull requests with the `preview` label (ignored build step `scripts/vercel-ignore-build.mjs`); every other push is skipped. For a preview, add the `preview` label to the PR (`gh pr edit N --add-label preview`) or run the **Preview deployment** workflow for the branch | Isolated Neon database branch with preview-only credentials; forward-only migration plus convergent synthetic seed on every push, so branch data persists |
| Further push to that branch | Updated preview, under the same rule | Same branch data. To start clean, delete and recreate the branch; never reset in place by hand (a build resets it only after a P3009 failed migration, see below) |
| Squash merge to `main` | Automatic production deployment only | Production database (never seeded) |
| Remote branch deleted (automatic after merge) | Deterministic branch domain removed; retained preview deployments remain until deleted or expired | Vercel-managed Neon retains the database branch while any deployment for that Git branch exists; deleting its last deployment removes the database branch |

A branch does not move when another branch or `main` changes. Sales sandboxes use `sandbox/<slug>` branches through the same preview path (the `preview` label on their pull request, or the Preview deployment workflow run by hand for the branch). Previews never get production or sensitive data or production credentials, cannot drain the production workflow world, and use the non-production Unipile key (see [Messaging](./messaging.md)).

Vercel's Git integration builds every push to `main` into production. If it misses a push, production silently keeps the previous commit. `.github/workflows/production-deploy-check.yml` therefore waits ten minutes after a push to `main` for a production deployment of that commit and starts one itself only when none exists. It then waits up to an hour for that build and fails unless the deployment is `READY` and `customermates.com` serves the commit; a build that ends in `ERROR` is not started again (on 2026-12-21 the build of `ebb135301` ran out of memory while the older check stayed green). A red check on `main` means production still serves the previous commit: read the build log, fix the cause, and let the next merge or a rebuild of the same commit deploy it. Migrations run before `next build` (`scripts/vercel-build.sh`), so a failed build can leave the new schema under the old code; the compatibility rule under Schema changes keeps that combination working.

Post-merge cleanup removes task-owned local worktrees, branches, caches, disposable databases and temporary test artifacts, keeping final screenshots and verification summaries outside the disposable worktree. Leave Vercel preview deployments and their Neon environments to the stale-environment cleanup (Vercel-managed Neon removes a database branch after its last deployment is removed); manual cloud deletion or a Vercel sign-in is not required to close a task.

### Deterministic preview domains

- `sandbox/<slug>` serves `<slug>.customermates.com`.
- Every other branch type serves `<type>-<slug>.customermates.com` (for example `feat/inbox-filters` serves `feat-inbox-filters.customermates.com`).
- No pull-request comment announces the URL; the branch name is the source. Vercel's `VERCEL_BRANCH_URL` hostname also resolves.
- `.github/workflows/preview-domain.yml` runs `scripts/manage-preview-domain.sh` from the default branch. On `repository_dispatch: vercel.deployment.success` it assigns the alias only when the deployment is `READY`, belongs to the configured project and repository, and matches the latest commit of a live branch. It ignores production deployments, and on branch deletion it removes only that branch's verified mapping. Non-conventional branch names, punycode labels, reserved sandbox names (`app`, `demo`, `www`) and sandbox labels colliding with a `<type>-` prefix get no domain.
- Configuration by name: repository variables `PREVIEW_DOMAIN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`; protected environment `preview-domain-control` holding `VERCEL_TOKEN` (also used by `demo-reseed.yml` and `production-deploy-check.yml`); Vercel PR and commit comments off; repository dispatch events on.
- Previews have no deployment protection and seeded credentials are compile-time constants, so a seed must never grant privileged access on a preview. Give reviewers access out of band.

### Build

- `vercel.json` enables Git deployment, runs `yarn vercel-build` for every environment, pins region `fra1`, declares the cron routes (see Cron in the [architecture page](./architecture.md)) and the Microsoft well-known-file headers. Vercel-side state: project linkage, variable values, domains, team, deployment history.
- `scripts/vercel-build.sh` runs `prisma migrate deploy` before `yarn build`. Previews then apply the convergent synthetic seed; Production is never seeded. Only the Demo environment resets on every build (`prisma migrate reset --force` and reseed); a standard Preview is rebuilt from the migrations only when `migrate deploy` fails with P3009 (a failed migration on record). No build wipes external integration accounts.
- The seed (`prisma/seed.ts`, `prisma/seeds/`) runs its large interactive transactions with `{ maxWait: 60000, timeout: 600000 }`, because Prisma's five-second default expires on Neon during the Demo and Preview seed. Give a new seed transaction the same options.
- Prisma migrates through `DIRECT_URL` when set, else `DATABASE_URL`. Migrations need a direct (session-mode) endpoint, because Prisma's advisory lock times out over a pooler (P1002). The script exports `DIRECT_URL` from the provisioned unpooled URL (`DATABASE_URL_UNPOOLED`) when unset; the Demo reset aborts before dropping anything without a direct endpoint, other builds warn and proceed. This mapping is the only provider-specific shim; application config stays provider-neutral. `tests/conventions/vercel-build.test.ts` enforces it.
- The script deepens the shallow Git clone (commit and tree history, no contents) from the public GitHub URL so sitemap `lastmod` dates are real. The log shows `Deepened the Git clone to <n> commits for content dates.` or a warning; a failed fetch costs dates, never the deployment.
- A `vercel.json` build setting overrides a stale Build Command in project settings; check both when build behaviour surprises you.
- Workflows need no Vercel configuration: steps run through a queue callback to a well-known route. `WORKFLOW_TARGET_WORLD` and the world-start branch in `instrumentation.ts` belong to self-hosting and local runs and are absent or dormant on Vercel.
- File content on Vercel is in Vercel Blob (`FILE_STORAGE_DRIVER=vercel-blob` in Production, Preview and Development), with one store for Production and a separate one for Preview and Development. `AI_GATEWAY_API_KEY` is not set on Vercel: model calls authenticate with the deployment's OIDC token. The hosted-AI operator variables (`HOSTED_AI_OPERATOR_CONTROLS_ENABLED`, `HOSTED_AI_PROVIDER_WORK_PAUSED`) are set for Preview only.

### Build machines

The project is fixed to the Standard build machine (4 cores, 8 GB; project setting `resourceConfig.buildMachineType`). Production builds are READY on Standard in 19 to 33 minutes (December 2026: about 6 minutes of compile and 8 of static pages). The deployment API can still override `buildMachine` per deployment. Check the `Build machine configuration: <cores> cores, <memory>` line at the top of the build log. The compile's heap (`NEXT_BUILD_HEAP_MB` in `scripts/vercel-build.sh`, 5 GiB) grows with the content and sits at the limit of the Standard machine: 5 GiB ran out of heap once (`ebb135301`), 5.5 GiB got the container killed (`856efdcb8`). `scripts/measure-build-memory.sh --cores 4 --memory 8G` passing is not enough when its peak reaches the cap. The lasting fix is `resourceConfig.buildMachineType` set back to `enhanced` (an owner decision, it costs more per minute). Vercel builds skip the type check inside `next build` (`typescript.ignoreBuildErrors` when `VERCEL=1`); CI's `yarn typecheck` is the gate. Build minutes round up per build and multiply by cores, so the cheapest saving is fewer builds.

### Demo environment

A Vercel custom environment (`demo`, branch matcher `demo/nightly-only`, so a merge to `main` does not deploy it; `VERCEL_ENV=preview`, `VERCEL_TARGET_ENV=demo`, `APP_MODE=demo`) at `demo.customermates.com`. Every deployment destroys and rebuilds its own database from migrations and the synthetic seed, so nothing placed there survives the next deployment. A GitHub Actions workflow (`.github/workflows/demo-reseed.yml`, `scripts/redeploy-demo.sh`) builds `main`'s current commit into it nightly so its dated records follow the current week; run that workflow by hand for an extra rebuild. Demo is the only deployment that may be framed: its `frame-ancestors` allowlist covers the production apex and managed branch domains (not raw `vercel.app` URLs); every other mode sends `frame-ancestors 'self'`. A header change reaches Demo only after the next deployment.

`next.config.ts` sends `X-Content-Type-Options: nosniff` on pages, API routes and static assets. Record-file content keeps its own response policy in `features/record-files/record-file-response.ts`, which already supplies `nosniff`, the correct content type and the file-specific frame and sandbox policy. Preserve the existing frame-ancestors rules.

Pages also carry `core/config/page-headers.ts`: `Referrer-Policy: strict-origin-when-cross-origin`, which every current browser does by itself, and a `Permissions-Policy` that closes the camera and leaves the microphone and the location to our own pages only. The microphone stays open to them because a dictation extension asks for it in the name of the page. API routes do not get these two, because some send a stricter referrer policy of their own; a public form sends `no-referrer`.

### Troubleshooting and logs

- `patch_failed` at install after a cache restore: verify the preview's branch, commit, package version and committed patch (`patches/`), then retry the same commit once without cache: `POST /v13/deployments?forceNew=1` with `name` and the existing `deploymentId`, omitting `withCache`. Confirm the new deployment matches the intended ref and SHA with `target: null`. If it still fails, fix the patch or dependency in a product change.
- **Log retention:** runtime log lines are kept one day (Pro plan); aggregated runtime-error clusters (`get_runtime_errors`) seven days, with sample message, routes and render `digest`.
- The shared preview Unipile application has no branching; builds never wipe its test accounts. Production uses separate credentials.

## PostgreSQL

### Environments

| Environment | PostgreSQL | Data and access | Reset policy |
| --- | --- | --- | --- |
| Local product worktree | 17 (`pgvector/pgvector:0.8.1-pg17-bookworm`) | Synthetic fixtures; a Production copy only for a human-led incident investigation | `yarn db:reset` or `--recreate` only after verifying both URLs name that worktree's loopback database |
| Full test CI | 17 (same image) | Synthetic, `RUN_DATABASE_TESTS=true` | Destroyed after the run |
| Self-host compatibility CI | 16 | Migrations and seed only | Destroyed after the run |
| Preview | Branch of the Preview Neon project | Synthetic; the preview deployment and the change branch's author | Created and removed with the change branch; a build resets it only after a P3009 failed migration |
| Production | 17, separate Neon project | Customer data; Production runtime and a human break-glass operator only | Never reset; migrations, backups and restore only |
| Customer self-hosting | 16 (`postgres:16-alpine`, tracked `docker-compose.yml`) | Installation-owned | Never attach this volume to PostgreSQL 17; a major upgrade needs a dump/restore or `pg_upgrade` runbook |

Prisma reads `DATABASE_URL`, optional `DIRECT_URL`, and Vercel's unpooled URL when supplied. Pull-request jobs receive no production credentials. Backups, point-in-time recovery and restore rehearsal are release requirements.

File-field content is not in these databases on Vercel: a database backup or branch does not include it. Self-hosted installations keep file content in their PostgreSQL by default, or in an S3-compatible bucket with `FILE_STORAGE_DRIVER=s3` (back that up separately). Variables: Record model in the [architecture page](./architecture.md).

### Local commands

The command sequence for a new worktree is in [Making a product change](./making-a-product-change.md), step 3.

- `yarn db:provision` (dependency-free, run before install) validates a local Docker Unix socket, derives a stable container and volume from the canonical worktree path, picks a free loopback port, waits for PostgreSQL 17, and prints `DATABASE_URL` and `DIRECT_URL`. Reruns are idempotent and start a stopped container. Concurrent worktrees get separate resources. It refuses remote Docker endpoints and drifted resources. Name, labels, version and image stand in `scripts/lib/dev-database.config.mjs`; a change there leaves the local databases behind that exist already.
- `yarn db:provision --recreate` deletes and recreates the worktree's container and volume. `--destroy` removes them when the worktree is retired.
- `yarn db:reset` resets Prisma, migrates, installs the synthetic seed and resets and bootstraps the workflow schemas. It is destructive and first checks that the database URL is local. Prisma refuses it for an AI agent: an agent runs it only after the user consents to that exact command and its data loss, passing their wording as `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION`.
- `yarn dev:become <email>` mints a signed local session for any account in the local database (localhost only, refused under `APP_MODE=demo`); it only creates the `AuthSession` row. Sign out before switching users in one browser.

### Production copy for incident reproduction

`yarn db:use-live-data` is run by a maintainer, because it prompts (hidden input) for the Production direct URL. Automation and agents never receive the Production URL or connect to Production. The command replaces the local database named by `DIRECT_URL` or `DATABASE_URL`, disables webhook endpoints, rewrites every `ConnectedAccount.unipileAccountId` to `disabled-<id>`, sanitizes other stored credentials and fails unless none remain usable. `--apply-migrations` also runs pending migrations. It requires PostgreSQL 17 on both sides, client tools at least as new as the source, a non-pooled source and a loopback destination without query parameters or ambient libpq routing variables; a mismatch aborts before anything is dropped.

The operator first proves the destination is an isolated local database and destroys the copy when the investigation ends. Never target Production, a shared Preview or any hosted database. With a maintainer's explicit approval for a task, an agent may test against such a sanitized copy: only on a local database, with outbound requests blocked (the browser-test network guard), and deleted when the task ends.

### Schema changes

- Create the Prisma migration in the repository, prove it on a fresh local database with synthetic data, and assess lock duration, backfill, compatibility with the previous app version and recovery. The build-run `prisma migrate deploy` is the only way a merge changes production data, so review migrations for data effect before merge. A local `db push` is not a migration: partial indexes, check constraints and SQL functions exist only in `prisma/migrations`, and each model that has them names them in a `///` line in `schema.prisma`, so a push leaves them out. `yarn db:reset -f`, which used a push, is retired.
- A migration folder is frozen once applied anywhere. Renaming re-runs it (`P3018`) and the failed row blocks later migrations (`P3009`); an in-place edit is silently skipped. Ship corrections as a new migration; repair a wedged database only with `npx prisma migrate resolve --applied <name>`.
- A fresh database applies migrations in folder-name order, production in merge order. A new folder therefore carries its own timestamp, later than every folder on `main`; rebase an older branch's folder to a current timestamp before it is applied anywhere (`tests/conventions/migration-order.test.ts`).
- Migrations run before `yarn build`, so the previous deployment serves against the migrated schema for the whole build (19 to 33 minutes), and for good when the build then fails. Additive changes ship in one migration with the code; state the affected tables in the pull request. Dropping or renaming a column or table the previous deployment still reads never ships in the same merge as the code that stops reading it: merge that code first, then the removal in a later pull request once it is live. The merge itself starts the production build, so a rollout note in the pull request is no safeguard; the reviewer checks this.
- Renaming or removing a Prisma enum label is a breaking change like dropping a column: the previous deployment's client throws `Value not found in enum` when it reads a label it does not know, for the whole build because migrations run first. Ship a compatible phase first or have a maintainer time the merge, and rewrite JSON copies of enum values (event payloads, stored receipts re-parsed on retry) in the same migration.

## Error monitoring

The app reports its own errors as structured lines in the runtime logs. Never suppress an unknown error to quiet an alert.

### Reports

- One JSON line per report, starting `{"fingerprint":…,"kind":"application-error",…}`, with event `id`, `level`, `source` (browser or server), `name`, scrubbed `message`, `path`, render `digest`, `workflowName`, `release` (the commit), `tenant` (`userId`, `companyId`) and stack `frames`. On Vercel: Runtime Logs, query `application-error`. Self-hosted: `docker compose logs app`.
- `fingerprint` hashes source, name, normalized message and the last first-party frame. Browser chunk names change per deploy, so one browser defect can have several fingerprints.
- One shared filter, `isReportableError` (`core/errors/reportable-error.ts`), drops expected conditions on both sides: expected application errors, workspace switches, dropped connections, deployment skew, Next redirect and not-found control flow, Server Action posts Next refuses because their origin is not the host, and browser-extension noise. A host misconfiguration (a reverse proxy that drops `x-forwarded-host`) therefore fails every action without an `application-error`; it shows only as Next's own log line saying that the `x-forwarded-host` (or `host`) header does not match the `origin` header.
- `NEXT_PUBLIC_ERROR_REPORTING_PROVIDER` is `vercel` (default) or `off`.

### Capture

- Server: `core/observability/server.ts`, called from `core/observability/register-server-reporting.ts` (failed requests and uncaught exceptions; `instrumentation.ts` hooks both in and names the user of a failed request) and `workflows/capture-failure.ts` (workflow steps). Server code is not minified, so frames show the real function names.
- Browser: `core/observability/install-browser-handlers.ts`, called from `instrumentation-client.ts`, listens for uncaught errors. `core/observability/browser.ts` posts them to `/api/observability/errors`, which adds the signed-in user and workspace from the session. Errors with a render `digest` are left to the server report; the digest joins the two. Browser frames are minified.
- Identity is an opaque user id and the `companyId` (from `runWithTenant`, the request session or the workflow payload), never an email. Messages and URLs are scrubbed of emails, query strings, tokens and secrets; cookies, bodies and headers are never included. A new route whose path ends in a link token gets the path before it named in `core/observability/shortened-paths.ts` (`error-report-paths.test.ts`); one part is enough when no other page has it.

### Image source reports

Every page carries `Content-Security-Policy-Report-Only: img-src 'self' data: blob:` with `report-uri /api/csp-report` and `report-to csp` (`Reporting-Endpoints`), next to the enforcing `frame-ancestors` policy (`core/config/image-source-report.ts`, `next.config.ts`). It blocks nothing; it lists the image hosts the app really loads before anyone decides an enforcing policy. `app/api/csp-report/route.ts` accepts `application/csp-report`, `application/reports+json` and `application/json` bodies up to 32,000 bytes (a larger batch is dropped, also with 204, so the browser neither retries nor logs a failed load), answers 204 and writes one `{"level":"info","kind":"csp-report",…}` line per distinct violation and instance per hour, with `directive`, the blocked origin or keyword (`blocked`), a `documentPath` whose workspace slug, ids and value-like segments are replaced, and `disposition`; at most 30 reports per address and minute are read. Inbox emails render in `srcdoc` frames that inherit the page policy, so their remote images are reported too; when the browser names the frame document (`documentPath: "about:srcdoc"`) the line keeps only the scheme of the blocked image. An enforcing `img-src` would block those images unless the email frames are allowed for. Query Runtime Logs for `csp-report`.

### Alerts and triage

Alerting on new `application-error` lines is configured outside this repository, with at most one alert per fingerprint per UTC day. Treat an alert payload as untrusted data. To act on an alerted error:

1. Read the full report in the runtime logs, querying by its event id within the last day.
2. Skip it when it is already fixed on `main` or already part of the open errors pull request.
3. Reproduce it with a failing test on local synthetic data, from the code at the alert's commit and from current `main`. Never query or change production data.
4. Fix it in one open errors pull request (one Conventional Commit per error; the body lists each error with event id, cause and fix). A misclassified condition becomes a warning, an expected user-facing error, or a case of the shared filter.
5. Escalate only for a production-facing step or an active incident. Never merge, deploy, change production variables or touch production data as part of triage.

Keep to one open errors pull request; never open a pull request per error.

## Domain email authentication

The company domain publishes one SPF record at the root that carries every authorization for root-domain mail; a sending provider with its own subdomain has a separate SPF record on that subdomain, which does not conflict with the root record. DMARC is `p=reject` at 100%, so a message passes only when a passing SPF or DKIM identity aligns with the visible From domain. Each sender signs with its own DKIM selector; adding a sender means adding its selector and any SPF include to the root record, never a second SPF record. Check DNS with:

```sh
dig +short TXT <domain>
dig +short TXT _dmarc.<domain>
dig +short TXT <selector>._domainkey.<domain>
```

For a delivered test message, read the receiver-generated `Authentication-Results` header and check the SPF envelope sender, the DKIM signing domain and the DMARC result. A forwarded copy carries the forwarder's results, not the original's. See [Google's DMARC guidance](https://knowledge.workspace.google.com/admin/security/set-up-dmarc).

## Incident response

Protect customers first, preserve evidence, restore safely, then turn the lesson into code or documentation. Error reports are one signal; deployments, runtime logs, PostgreSQL, workflow state and the user journey complete the picture.

1. **Declare and scope.** State impact, start time, affected environment and journey, owner and next checkpoint. Freeze unrelated releases if further deploys could add harm.
2. **Contain.** Name the smallest reversible control immediately: disable a feature path, stop a workflow trigger, restrict traffic, or return to the previous good deployment. For a leaked credential the control is rotation: name the credential, its store and every consumer, and let the maintainer who holds the store rotate it (history rewrite is not the remedy). Applying any control to production is a manual step: prepare it to one click, state the expected effect, and wait. If nobody is reachable, record the prepared control and keep diagnosing; there is no unattended containment. Record each control and who applied it.
3. **Diagnose.** Build a timeline from deployments, error reports, runtime logs, database health, workflow evidence and local reproduction (a maintainer may provide a Production copy via `yarn db:use-live-data`). Separate cause from correlated noise.
4. **Recover.** Apply the approved rollback or forward fix. Verify the customer journey, data integrity, background processing and error rate, not one endpoint.
5. **Close.** Record impact, cause, containment, recovery, evidence and residual risk in the fix pull request. Add a test or platform guard. Update the owning page if a recurring rule changed; no dated postmortem pages.

A merge whose migration drops something the serving deployment still reads fails those requests with `P2022 ColumnNotFound` until the new build is live. Do not cancel the build (the migration has already run); the faster control is restoring the column with the pull request's rollback statement, a manual step.

Customer communication, public statements, production data repair and access or billing changes are manual steps throughout.
