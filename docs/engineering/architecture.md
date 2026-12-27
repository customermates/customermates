# Product architecture and platform map

Customermates is a Next.js application with one domain layer shared by the UI, REST API, MCP server, workflows and webhooks. The backend is authoritative and every adapter stays thin. The code on `main` is the executable authority; this page is a map into it. Exact versions live in `package.json` and `.nvmrc`. A pull request that changes the architecture updates this page in the same change ([Making a product change](./making-a-product-change.md)).

## Stack

- Next.js 16, React 19, TypeScript, Node 24 (`.nvmrc`), Yarn 1.22.22.
- PostgreSQL 17 (pgvector image) for production, local worktrees and CI; PostgreSQL 16 for the customer self-hosting artifact (it skips the vector column). Prisma 7, Zod 4.
- MobX client state, Tailwind CSS 4, shadcn-based components, TipTap 3.
- Better Auth, the MCP SDK, and the Vercel AI SDK with Vercel AI Gateway for Mate.
- Vercel Workflow SDK: the Vercel platform adapter in the cloud, `@workflow/world-postgres` with an in-process worker when self-hosted.
- Native error reporting for browser, server and workflow errors: `application-error` lines in the runtime logs (see [Hosting, database and error monitoring](./hosting-and-deployment.md)). Playwright for the browser suite in `tests/e2e/`.

## Module map

| Path | Responsibility |
| --- | --- |
| `core/` | Framework primitives: dependency injection (`core/di.ts`), decorators, validation, errors, API helpers, storage drivers, retrieval, commercial plan catalog, base classes, the formatted text of notes and pages (`core/rich-text/`: the schema of the document, Markdown to document and back) |
| `features/` | Domain slices under the Sustainable Use License (the record engine in `features/records/`, record history and the server side of the activity timeline in `features/activities/`, its UI in `components/activities/`, workspaces in `features/workspace/`, the workspace templates in `features/templates/`) and the centralized MCP tool layer (`features/mcp-tools/`) |
| `ee/` | Code under the Customermates Enterprise License, a licence boundary (see below): subscription, messaging, calendar, hosted assistant (`agent-chat`), AI workspace setup (`workspace-setup`), routines, Knowledge Base crawl and retrieval, operator console, lifecycle, scripts |
| `app/` | Next.js pages, server actions, REST, MCP, webhooks, cron, messaging adapters, the client root store (`app/stores/`) |
| `components/` | Shared UI, forms, data views, editor, design-system composition |
| `workflows/` | Durable workflow orchestrators and steps |
| `prisma/` | PostgreSQL schema, migrations, synthetic seed (including one demo workspace per solution in `prisma/seeds/solutions/`) |
| `tests/conventions/` | Repository-wide architecture and fidelity gates |
| `tests/e2e/` | Playwright browser journeys against a local production build |
| `content/` | Public and product docs as MDX, mirrored across content locales; a missing locale is a 404, never fallback prose |
| `i18n/` | Locale registry and one complete JSON message bundle per routing locale |

## Dependency direction

Imports point downward: `app` → `components` → `features` and `ee` → `core`.

- `app` composes everything: routes, server actions, adapters and the client root store. It may import from every layer.
- `components` is reusable UI. It may import `features`, `ee` and `core`, never `app`. A shared part or store that calls a server action gets it from the root store, one object per area: `rootStore.dataViewActions` for saved views, `rootStore.publicFormActions` for forms, `rootStore.recordActivityActions` for the timeline of a record, `rootStore.agentKeyActions` for provider keys.
- `features` (open core) and `ee` (enterprise) hold the domain. They may import `core` and each other, never `app` or `components`. One folder of the components is a named exception, `components/emails`: a mail template is rendered on the server and is no screen. Their mutual edges and the `ee` licence boundary are a separate rule. `workflows` sits with them under the same rule.
- `core` holds framework primitives and imports none of the four layers above it. What `core` needs from above is passed in: the client stores reach the composed root store through the `RootStore` interface (`core/stores/root.store.ts`, extended by `app/stores/root.store.ts`), and `BaseDataViewStore` calls its view actions through `rootStore.dataViewActions`. Three files that put parts of other layers together are named exceptions. `core/di.ts`, which wires the implementations, and `core/openapi/openapi-spec.ts`, which assembles the REST document, may import `features` and `ee`. Every layer reads the container, so moving it above `core` would turn each of those reads into an upward import; `app` and `components` stay forbidden for both files. `core/fumadocs/mdx-components.tsx`, the list of the parts an MDX page can use, may import `components` and `features`; the parts themselves live in `components/docs/` and `components/marketing/`.
- Workflow steps load `core/di.ts` outside a request, so nothing it imports may load `next/navigation`. The sign-in chain returns a redirect as an outcome (`core/auth/auth-outcome.ts`); `features/auth/next/require.ts` carries it out for pages, `serializeResult` in `core/utils/action-result.ts` for server actions. `tests/conventions/di-boundaries.test.ts` follows every import of the container.

Tests (`__tests__/`, `*.test.ts(x)`), `tests/`, `scripts/`, `prisma/` and root configuration files are outside the rule. `constants/`, `hooks/`, `i18n/` and `packages/` have no layer yet and are not checked; `constants/chart-colors.ts` already imports `features`, so placing them is a later step. Aliased (`@/…`) and relative imports, `export … from`, dynamic `import()` and `import("…")` type references all count.

ESLint enforces the rule with `import/no-restricted-paths`, one override per layer in `.eslintrc.json`. The files that still import upward are listed in the overrides after them; each listing names the edges it still enforces for those files. `tests/conventions/dependency-direction.test.ts` computes the upward imports itself and fails when a file breaks the rule without being listed, when a listed edge no longer exists, and when the list gains an entry that the merge base with `origin/main` does not have. Until the list is on `main`, the merge base has no list to compare with and that last check passes without comparing. The list only shrinks: fix an upward import by moving the code to the layer it belongs to or by passing it in from above, then remove the entry.

## The `ee/` licence boundary

`ee/` is a licence boundary, not a deployment boundary. Files in `ee/` are under the Customermates Enterprise License, everything else under the Sustainable Use License ([LICENSING.md](../../LICENSING.md) decides). Whether code runs in the cloud or on a self-hosted instance says nothing about where it lives: self-hosted builds contain and construct `ee/` too, and open-core code may serve cloud-only behaviour.

- The goal is open-core code that runs without `ee/`. `features` → `ee` run-time imports are the edges to reduce; type-only imports carry no run-time dependency and may stay. Today the record engine reaches `ee/` only through the composition root, which the interactor decorators load, and through the timeline's response schema below.
- `ee` may import `features` and `core` freely. When open-core code needs enterprise behaviour, `features` declares a port and `ee` implements it; `core/di.ts` (the composition root) wires the implementation. Example: the activity timeline (`features/activities/`) reads messages, account activity and calendar events through `MessagingActivitySource` and `MessagingActivityIndex` (`features/activities/messaging-activity-source.ts`), implemented in `ee/messaging/activities/`.
- Code that classifies the record engine's own data belongs to the record engine, even when messaging uses it too: contact-detail providers (`features/records/record-identity-provider.ts`) and identity lookup values (`features/records/identity-lookup.ts`).
- `tests/conventions/ee-licence-boundary.test.ts` pins the record engine and record history: no file in `features/records/` or `features/activities/` imports `ee/` at run time, and nothing those files import at run time reaches `ee/`. The walk stops at `core/di.ts` and at one named edge: the timeline's entry schema (`features/activities/activities.schema.ts`) includes the message and calendar entry schemas from `ee/messaging/activities/messaging-activity.schema.ts`, so the timeline's response shape still needs `ee/`. Record history lives in `features/activities/`, not in `ee/`.

The cloud/self-hosted switch is `APP_MODE` (`self-hosted`, `cloud` or `demo`, read in `core/config/environment.ts`). Features check it at run time: the entitlement service refuses enterprise features on a self-hosted instance (`ee/subscription/entitlement.service.ts`), `getEffectiveEntitlements` (`ee/subscription/entitlements.ts`) sets the self-hosted plan limits, and the MCP registry drops cloud-only tools (`mcpToolGroupsForAppMode`, [Backend engineering](./backend.md)).

## Request path

```text
UI page / server action / REST / MCP / workflow step / webhook
                         |
                    interactor
                 validation + policy
                         |
                 repository or service
                         |
                     PostgreSQL
```

A server page invokes an interactor, passes the result to an observed client component and seeds a MobX store. REST and MCP call the same interactors. Details: [Backend engineering](./backend.md) and [Frontend engineering and marketing pages](./frontend.md).

## Workspaces

One login (`AuthUser`) can belong to several isolated workspaces (`Company`). Each membership is a `User` row with its own role, status and seat. User-facing behaviour: [Multiple Workspaces](https://customermates.com/en/docs/app-workspaces).

- Every workspace has a unique `slug`. Browser URLs are `/w/<slug>/...` (locale prefix first, for example `/en/w/<slug>/records/<typeId>`). REST for a session is `/api/w/<slug>/v1/...`, which the proxy rewrites to `/api/v1/...`. The slug helpers are in `core/navigation/workspace-paths.ts`; reserved slugs and the 40-character limit are in `features/workspace/workspace-slug.ts`.
- The proxy strips any incoming `x-cm-workspace` header and sets it from the URL, so the header is trusted. `ActiveWorkspaceService` (`features/workspace/active-workspace.service.ts`) resolves the membership for the slug. A slug the login does not belong to raises `WorkspaceChangedError`, which stale tabs show as a reload prompt.
- An API key belongs to exactly one workspace. An OAuth (MCP) connection made through the per-workspace endpoint `/api/v1/mcp/w/<workspaceId>` is bound to that workspace; one made through `/api/v1/mcp` covers the whole account, and its tools name the workspace per call (`workspace` argument, optional when the login has exactly one usable workspace). Details: MCP connector consent in [Backend engineering](./backend.md).
- A cloud login can create up to 20 workspaces (`CLOUD_WORKSPACE_CREATION_LIMIT`); only the first gets the trial. Billing, plan, credits, files and Knowledge Base are per workspace.

## Record model

All CRM data runs on one configurable record engine in `features/records/`. No list is built in. On Customermates Cloud the AI workspace setup (`ee/workspace-setup/`) designs the lists through the same configuration path, and self-hosted workspaces create lists in Configure. The contacts, organizations, deals, services and tasks preset (`features/records/crm-preset.ts`) serves the demo and the synthetic seed. Every list uses the same pages, tables, boards, calendars, drawers, interactors and query compiler. Public explanation: [CRM data model](https://customermates.com/en/docs/concepts) and [CRM records, lists and views](https://customermates.com/en/docs/app-records).

- The model (`record-model.schema.ts`) carries a revision and holds record types (lists), fields (input, or calculated as formula, lookup, rollup or snapshot), relationships with cardinality and delete behaviour, access presets and capabilities. Stable ids survive renaming. Definitions and values live in generic tables (`RecordTypeDefinition`, `RecordFieldDefinition`, `RecordRelationshipDefinition`, `CrmRecord`, `RecordValue`, `RecordLink`, `RecordSchemaRevision`).
- Configuration is previewed, then applied as the same bundle against `expectedRevision` with an idempotency key: the Configure page, the MCP tool `configure_record_model`, and `/api/v1/model/preview` and `/api/v1/model/apply`. A change too large to apply inline runs as a staged `record-operation` workflow that pauses CRM writes and publishes the new revision atomically; `/api/v1/operations` reads, cancels and resumes it.
- Record writes go through `MutateRecordInteractor` (`RecordWriteService`, `RecordCalculationService`). Reads compile through `record-query.ts` under `RecordAccessPolicy`. Recalculation runs in batches (`record-calculation-batch.ts`).
- Deleted records, lists, fields, relationships, views, widgets, routines and Knowledge Base pages go to Trash (`features/trash/`) for 30 days. Restores, and the recalculation after deletes and restores, run in bounded background steps: a restore answers `completed` or `pending` with an operation id, plus `blocked` items that stay in Trash.
- The setup remembers its example records (`WorkspaceSetup.created.sampleRecords`). `ExampleRecordsService` reads from the record history (`EventLog`) which of them nobody has touched: every write of the setup carries a cause id from `setupIdempotencyKey`, so an example counts as changed once another write entered a value, an assignment, contact details or a link on it or on its sub-list rows. Recalculated values, system writes and writes of automation rules do not count. Examples linked to own records, to a conversation or a meeting stay as well. A record `version` or `updatedAt` cannot tell this, because linking and recalculation raise both. `RemoveExampleRecordsInteractor` moves the rest to Trash through `MutateRecordInteractor`.
- A saved or calculated value is readable only when all its sources are (`RecordValueDependency`). The dependency rows stay when a source is deleted for good: `DeletedRecordList` keeps the roles that could read a deleted list, `DeletedRecordReader` the people a deleted source record was assigned to. The id of a deleted list is not used again.
- Phone numbers and email addresses are not field types. They are identities of the list's one `channels` field (Contact details), which also matches messages to records.
- File fields (`features/record-files/`, metadata in `RecordFile`): content goes through a storage driver chosen by `FILE_STORAGE_DRIVER` (`database` by default, `s3`, `vercel-blob`; Production, Preview and Development on Vercel use `vercel-blob`). With the `database` driver the content itself is stored in `RecordFileContent` parts. `features/record-file-index/` extracts text into `RecordFile.extractedText` and `RecordFileChunk` (full text, plus embeddings with credits) through the `index-record-files` workflow; `purge-record-files` and `purge-company-files` delete content. User behaviour and limits: [Record attachments](https://customermates.com/en/docs/app-records#how-do-i-attach-files-to-a-record).
- File transfers keep admission limits separate from request buffering (`next.config.ts`, `proxy.ts`, `core/storage/`). The ordinary Next proxy buffer is 26 MiB (`proxyClientMaxBodySize`); server actions are limited to 25 MB. PUTs authenticated with a file grant, API key or Bearer credential to `/api/v1/files/<id>/content` (also under `/api/w/<slug>/v1/`) bypass body cloning; session-only requests keep trusted workspace forwarding. Large object-store writes use the returned direct upload target, and the compatibility content route rejects object-store reservations above 25 MiB before reading the body. `FILE_MAX_UPLOAD_BYTES` caps one upload (default 1 GiB).
- Address fields (`features/addresses/`) are checked against vendored country formats and GeoNames postal codes, loaded per country into global tables by the `load-postal-codes` workflow (`POSTAL_CODE_DATA_URL` sets a mirror or `off`). Optional address search needs a self-hosted Photon service (`ADDRESS_LOOKUP_URL`).
- The combined calendar (`features/planner/`) reads record dates and connected calendar events, writes only record dates, and serves .ics exports and token-protected subscription feeds (`/api/calendar/subscriptions/<token>`).
- Routes: `/w/<slug>/records/<typeId>` (list), `.../records/<typeId>/<recordId>` (detail), `/configure`, `/trash`, `/calendar`, `/wiki`, `/inbox`, `/automations`, `/notifications`, `/dashboard`. REST lives under `/api/v1/records`, `/model`, `/operations`, `/trash`, `/files` and `/addresses`.

## Runtime boundaries

- The cloud app runs on Vercel; builds, environments, previews and databases are described in [Hosting, database and error monitoring](./hosting-and-deployment.md).
- Self-hosting uses a two-service Compose definition (`docker-compose.yml`: PostgreSQL 16 and the application image). Workflows run inside the application process (`WORKFLOW_TARGET_WORLD=@workflow/world-postgres`). Plan limits live in `core/commercial/plan-catalog.ts`; a self-hosted instance gets the Starter entitlements with unlimited active automation rules, no hosted AI credits and no file storage cap (`getEffectiveEntitlements` in `ee/subscription/entitlements.ts`).
- The hosted assistant, routines and AI workspace setup: [Mate assistant](./mate-assistant.md). The workspace Knowledge Base: [Knowledge Base and website import](./knowledge-base.md).
- CI checks: [Making a product change](./making-a-product-change.md) (What CI runs). Local verification: [Verifying a product change](./verifying-a-change.md).

## Background jobs

Background work runs on the Vercel Workflow SDK. The world is resolved at process start: with no `WORKFLOW_TARGET_WORLD`, a deployment carrying `VERCEL_DEPLOYMENT_ID` uses `world-vercel` and steps run through a queue callback to a well-known route. `instrumentation.ts` starts the world only when `WORKFLOW_TARGET_WORLD` is set (self-hosted and local runs); the Compose file has no separate worker service.

Workflow rules:

- A `"use workflow"` function is a deterministic orchestrator in a sandboxed VM. Its body, and the modules it calls outside steps, cannot use database or Node-only modules, report errors or touch a repository; step bodies are stripped from the workflow bundle, so a workflow file may import such modules for its steps. Every side effect goes in a `"use step"` function.
- Steps and cron routes call `@SystemInteractor` entry points, never repositories. Authenticated workflows enter through `runAsBackgroundTenant`, which restores owner and tenant before admission and permission checks.
- Dispatch through `core/utils/background-task.service.ts`; its after-commit behaviour stops work reading uncommitted data.
- Replay loses the original error class prototype. Classify expected failures by a stable serialized message prefix, never `instanceof`.
- High-throughput ingestion is autocommit on purpose; a transaction around the firehose risks pool exhaustion.
- Every step is idempotent and moves persisted state forward only: status claims via `updateMany` where the status is still the expected one, plus per-item claims (see `workflows/crawl-wiki-website.ts`). Steps can run twice concurrently, and a late copy can run after later steps.
- References: `workflows/deliver-webhook.ts` (durable delivery), `workflows/backfill-connected-account.ts` (messaging backfill), `workflows/record-operation.ts` (staged record and configuration operations), `workflows/agent-turn.ts` (assistant turns and routine runs), `workflows/workspace-setup.ts` (AI workspace setup: `prepare-workspace-setup`, `plan-workspace-setup`, `build-workspace-setup`).

Local development:

- Restart the dev server after editing anything under `workflows/` or code its steps import. The bundle is not rebuilt on file change; `Compiled workflows in 0ms` is a cache hit.
- For live-AI verification set `WORKFLOW_LOCAL_HEADERS_TIMEOUT_MS=300000` and `WORKFLOW_LOCAL_BODY_TIMEOUT_MS=300000` on the server process. The local adapter defaults both to 30 seconds and otherwise redelivers long requests (`Queue delivery failed at the transport ... fetch failed`, then `Re-executing inline steps`), which can exhaust a non-retryable provider step. This affects only local transport.
- A dev or e2e server that dies or restarts repeatedly with `fatal error: all goroutines are asleep - deadlock!` is showing an orphaned esbuild child, not the cause. Look above it for `Server is approaching the used memory threshold` or `Reached heap limit`, and grep the log for `Re-enqueued active run(s)` and long `workflow/v1/flow` requests. A stuck local workflow run replays on every start and pushes the heap from 2 GB to 6 GB, so move `.next/workflow-data` (git-ignored) aside before raising any heap cap.

## Cron

`vercel.json` schedules seven cron routes, all authenticated with `CRON_SECRET` through `cronRequestRefusal` (`core/api/cron-authorization.ts`, the first statement of every handler) and environment-aware:

| Route | Schedule | Work | Skips |
| --- | --- | --- | --- |
| `/api/cron/lifecycle` | daily 09:00 UTC | Trial and subscription lifecycle, legal-document notices, ad-attribution expiry, retention pruning (routine runs, automation rule runs, agent jobs, notifications, incoming webhook deliveries, public form submissions, bookings, draft sends, stored provider webhook events, Trash, expired record files, Knowledge Base gaps), the notification digest, phone-identity normalization and the sweep that builds Knowledge Base sections for stale or unindexed pages; in cloud mode then the offline ad-conversion upload and the orphan Unipile account sweep. Outside cloud mode only the retention block runs. The welcome email normally leaves earlier, right after the response that made a member active (`ee/lifecycle/welcome-email.listener.ts`, and `welcome-email-dispatcher.ts` from the operator console); this run sends the ones that failed or were refused | Demo, Preview |
| `/api/cron/billing-usage` | daily 03:30 UTC | One `reconcile-billing-usage` workflow per workspace so the usage ledger catches seat and channel changes no write path recorded (marked estimated); a workspace that still fails after three retries is reported as an application error | Demo, self-hosted, Preview |
| `/api/cron/email-presence` | daily 02:40 UTC | Dispatches the email-presence sweeps for connected email accounts | Demo, and any deployment without messaging configured |
| `/api/cron/reprocess-webhook-events` | every 5 min | Reprocesses deferred provider webhook events; keeps a five-minute minimum event age and an email-delete burst safeguard, so a deferred event normally retries within five to ten minutes; then refreshes the status of connected accounts when Unipile is configured | Demo |
| `/api/cron/routines` | every 5 min | Dispatches due scheduled routines, redispatches runs queued longer than two minutes, releases retrieval embedding reservations older than 15 minutes | Demo, self-hosted, Preview |
| `/api/cron/free-plan` | every 5 min | Syncs the pauses that apply to workspaces on the free plan | Everything except cloud mode; Preview |
| `/api/cron/record-deliveries` | every 5 min | Dispatches due record-event processing per workspace, due webhook deliveries, claimable record operations and pending record-file indexing; also sweeps due automation rules, times out agent jobs and notifies about offline runners, sends the instant-notification fallback and, in cloud mode, booking reminders | Demo, Preview |

Self-hosted has no Vercel Cron. The image's start command runs `scripts/self-hosted-scheduler.mjs` in the background next to `yarn start`: once `/api/v1/openapi` answers, it calls `/api/cron/record-deliveries` every five minutes and `/api/cron/lifecycle` once per UTC day from 03:00, the only two routes with self-hosted work. It sends `CRON_SECRET`; when `.env` sets none, the start command exports a random one for that container's lifetime. With `SELF_HOSTED_SCHEDULER=off`, for operators with their own scheduler, it calls neither route and only writes the `[customermates] ready` lines. `next start` in the self-hosted Playwright target does not run it, so browser tests still trigger cron routes explicitly. Outside cloud mode both routes first await `BeginScheduledJobsInteractor`: the first call ever leaves one `begin-scheduled-jobs` run in the workflow store, whose start date marks when the jobs began. Without a `purge-trash` run before it, Trash and removed files are kept for 30 days from that date; without a date or schedule run before it, automations created earlier leave out dates reached before it.

## Platform map

| System | Responsibility | Authority |
| --- | --- | --- |
| GitHub | Source, reviews, protected branch flow, Actions, container registry | Repository and organization settings |
| Vercel | Git-driven previews and production runtime | Project and deployment state |
| PostgreSQL | Product and workflow persistence | Schema in product code; data per isolated environment |
| Vercel Runtime Logs | Runtime error evidence (`application-error` reports) and incident detection | Log lines (one day) and error clusters (seven days) |

### Control plane

- Branch protection and rulesets: [Making a product change](./making-a-product-change.md).
- Dependencies are alerts-only: Dependabot alerts on every repository, no automated dependency pull requests. Maintainers apply upgrades manually.
- Production database credentials are unavailable to feature code and previews.

### Infrastructure as code

Do not use Terraform. GitHub and Vercel carry little, stable configuration: document the desired state, export current settings where possible and validate via APIs. Reconsider when configuration spans several projects or environments, drift becomes frequent, or repeated setup is needed. Then keep Terraform in a separate private platform repository with encrypted remote state and secret values in the owning platform or secret manager.
