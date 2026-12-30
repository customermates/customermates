# Making a product change

Every change to the product repository is built and proven locally on its own change branch, reviewed by someone other than its author, then published as one pull request to protected `main`. `main` accepts only a squash-merged pull request whose required checks pass and that carries a Code Owner approval; [CONTRIBUTING.md](../../.github/CONTRIBUTING.md) names the one exception to the checks, a security fix. A maintainer merges in the GitHub interface, and the merge is the production release. Branch names, commit headers, pull-request titles and the four required description sections are defined in [CONTRIBUTING.md](../../.github/CONTRIBUTING.md); this page covers the rest of the route and what trips people up.

Two rules apply throughout:

- **Run the platform locally against a disposable local PostgreSQL.** The locally served app is the surface for building, reproducing bugs, inspecting UI and verifying fixes, including pure investigation.
- **Never use the hosted demo, cloud or production app as a work or verification surface.** Branch previews are a final backstop, not the development loop.

Production actions (promotion, rollback, domain or variable changes) are manual maintainer steps; see [Hosting, database and error monitoring](./hosting-and-deployment.md).

## Branch, commit and pull-request shape

**One change, one pull request.** All work for one change goes into one pull request on one branch, each logical part as its own Conventional Commit, so a part can still be reverted alone. A later request for the same change adds commits to the open pull request instead of opening another. Split only when parts must ship at different times. A combined description keeps the four required sections with one `###` subsection per part. One pull request means one set of CI runs, one preview and one review.

The required `repository-policy` check validates the branch name, the title, the description and **every commit header** on each pull request. What trips people up:

- A tool-generated default branch name is the usual cause of a red `repository-policy`, and a branch under an open pull request cannot be renamed. Name it right before opening. The branch name also fixes the preview domain.
- A default `Merge branch 'main' into ...` commit fails the check. Update a stale branch by rebasing onto `origin/main` and force-pushing your own branch with `--force-with-lease`.
- An empty or auto-generated body fails even with the headings present. `## Screenshots` is optional.
- Maintainers push change branches to the repository itself, never to a fork. Fork pull requests from external contributors need a maintainer to approve the Actions run before `ci` starts.
- The repository is public: pull requests, commits and code never name a customer, reseller or agreement.

## Protection on `main`

Two organization rulesets protect `main` in the product repository, the n8n repository and the policy repository `customermates/.github`:

| Ruleset | Requires | Bypass |
| --- | --- | --- |
| `integrity` | Pull request, squash only, branch current with base, linear history, resolved conversations, `ci` and `repository-policy` passing (both pinned to the GitHub Actions integration), no force push or deletion | None |
| `approval` | One Code Owner approval; stale approvals dismissed on new commits | Organization administrators and the repository `admin` role, pull-request-only |

- The approval bypass never skips checks, conversations or the up-to-date requirement. Merged branches are deleted automatically, which also removes the preview domain and the branch database. The pull-request title is the squash subject. The product repository has no release or integration branch; the **Release** workflow tags product changes after the merge (see Releases in [CONTRIBUTING.md](../../.github/CONTRIBUTING.md)).
- **Code-scanning comments are conversations.** The resolved-conversations rule also counts CodeQL code-scanning comments: fix each finding or dismiss its alert with a reason, then resolve the conversation. An open one blocks the merge.
- GitHub does not let an author approve their own pull request, so a maintainer who authored a pull request merges it by ticking the approval bypass checkbox in the merge box.

## Steps

1. **Scope the change.** Write down the outcome, affected paths, user journey, data needs, risks, tests, rollout and rollback. If the change also needs an n8n node change, do the product change first and the n8n change after its contract is stable.
2. **Cut a clean branch** in its own worktree. Never develop on the `main` checkout:

   ```sh
   git fetch origin
   git worktree add ../customermates-<slug> -b <type>/<slug> origin/main
   ```

   Confirm the worktree is clean and based on current `origin/main`.
3. **Start the local system** from the worktree:

   ```sh
   nvm use                      # Node 24 from .nvmrc
   yarn db:provision            # PostgreSQL 17 container for this worktree; prints DATABASE_URL and DIRECT_URL
   cp .env.cloud.template .env  # paste both printed URLs; copy no cloud secrets
   yarn install --frozen-lockfile
   yarn db:reset                # migrations + deterministic synthetic seed + workflow schemas
   yarn dev                     # http://localhost:4000
   ```

   - In `.env`, keep `APP_MODE=cloud` (Production's mode; use `demo` or `self-hosted` only when the task requires it).
   - Verify both URLs name the provisioned loopback database before `yarn db:reset`. `yarn db:reset` is destructive; an AI agent runs it only after the user consents to that command and its data loss (details in [Hosting, database and error monitoring](./hosting-and-deployment.md)).
   - The seed ships active event routines that call the hosted model through the AI key in `.env`. When a task writes records without testing routines, set `HOSTED_AI_OPERATOR_CONTROLS_ENABLED=true` and `HOSTED_AI_PROVIDER_WORK_PAUSED=true`.
   - Use synthetic fixtures only.
   - **Reusing a sandbox** saves most of the setup. In a long-lived `../customermates-dev` worktree: `nvm use`, `git fetch origin main`, `git switch -c <type>/<slug> origin/main`, `yarn db:provision`, `yarn dev`. Reinstall only when `yarn.lock` changed; reset only when schema, migrations or seed changed, when pristine data is needed, or when state is suspect. Create a fresh worktree for parallel branches, a dirty tree, or migration and seed work. When in doubt, rebuild.
4. **Implement in the product's shape.** Read the nearest existing reference and the page for the layer: [Architecture](./architecture.md), [Backend](./backend.md), [Frontend](./frontend.md), [Messaging](./messaging.md), [Mate assistant](./mate-assistant.md). Build the smallest vertical slice (interactor, repository, adapter, UI). Keep migrations, API and MCP docs, localized strings and tests in the same change. No unrelated cleanup.
5. **Close the local proof loop** (see Testing below). Never weaken an existing gate to make a change pass.
6. **Independent review.** Stage the complete diff and hand it to a separate read-only reviewer (see Review below). Fix valid findings, rerun affected gates, and have the reviewer recheck changed areas.
7. **Publish.** Push only after implementation, full local proof and a clean review. Push once to open the pull request; push again only for a failed required check or a valid review finding. The pull request carries the current behaviour, the change, test evidence, migration or environment impact, screenshots for UI, and rollback.
8. **Get the checks green.** After every push, confirm `ci` and `repository-policy` both report green on the head commit. Absent is not green: count the expected checks. A pull request that conflicts with `main` never gets its merge-commit checks, so rebase onto current `origin/main` when one is missing. Read failing logs, fix the cause, push again.
9. **Preview acceptance.** When deployment or browser integration matters, run the acceptance journey on the branch preview (`<type>-<slug>.customermates.com`; `sandbox/<slug>` serves `<slug>.customermates.com`). No branch builds a preview on its own; add the `preview` label to the PR (`gh pr edit N --add-label preview`) and the build starts at once. Previews use synthetic data only; a preview is not production approval.
10. **Merge readiness.** The branch contains current `origin/main`; `ci` and `repository-policy` pass on the final head; acceptance evidence is in the pull request; migrations were tested from a fresh database and assessed for production effect, and none drops or renames anything the previous deployment still reads (that removal ships in a later pull request; see Schema changes in [Hosting, database and error monitoring](./hosting-and-deployment.md)); required production environment variables exist (names only); the production runtime logs show no unresolved release-blocking `application-error` regression; rollback or forward recovery is explicit; all conversations are resolved and the Code Owner approval is present (or the author holds the bypass).
11. **Human merge.** A maintainer squash-merges in the GitHub interface. Production deploys automatically from `main` through Vercel.
12. **Verify production.** Observe the Vercel production deployment, migrations, a core journey, cron and workflow health, and the `application-error` reports. Record the evidence in the pull request. On failure, stop, contain and follow the incident procedure in [Hosting, database and error monitoring](./hosting-and-deployment.md). Revert through a new pull request when the database stays backward compatible; otherwise use the tested forward-recovery plan. Never improvise a production database reset.
13. **Keep the docs true.** Update every page under `docs/engineering/` that describes the changed area (architecture, backend, frontend, hosting, Mate, messaging) in the same pull request, so the pages describe the state of `main` once it merges.

**Branch and commit hygiene.** The git stash list is shared by every worktree of the repository, so never run a bare `git stash` or assume `stash@{0}` is yours. The pre-commit hook (lint and typecheck) fails on any unstaged diff and its typecheck also sees untracked files, so split a large tree into hook-checked commits from a tar snapshot of the changed and untracked files, one layer at a time, and compare every file with the snapshot at the end. Never strip handed-off work from a branch with a revert commit: once the other branch lands, merging yours applies only the revert and silently deletes that work, so after merging any peer branch run `git diff --stat origin/main HEAD` and check that only your files changed.

## Testing

Verify every pull request with [Verifying a product change](./verifying-a-change.md) (`yarn verify:fast`, or `yarn verify:full` for risky areas and before merging): tiers, single steps, the known-failure baseline and flaky results are described there. This section covers what CI runs and the proof a change needs.

### What CI runs

`.github/workflows/test.yml` (`Tests`) starts with a `plan` job (`.github/scripts/ci-plan.mjs`) that classifies the changed paths and selects the jobs to run:

| Profile | Changed paths | Jobs |
| --- | --- | --- |
| `docs` | Only Markdown: root `*.md`, `docs/**/*.md`, `.github/**/*.md` | Only `plan` and the `ci` gate, plus the `plan` and `e2e` gate jobs of the called `E2E` workflow, which select nothing |
| `marketing` | Only isolated public-page inputs: `content/`, `app/[locale]/(static)/`, `components/marketing/` and `components/seo/`, selected `core/seo` and `core/fumadocs` files, sitemap, robots and manifest, public marketing images | `static`, the marketing conventions and unit tests, and one Cloud build with a rendered-page crawl (self-hosted instances serve no sitemap) |
| `full` | Everything else, and any push whose changed files cannot be listed; scheduled and manual runs are always full | Every job below |

Shared routing, layouts, i18n, dependencies, API definitions and all unknown paths deliberately require the full suite. The `ci` job (required) passes only when every job the plan selected has passed.

- `static`: regenerates the OpenAPI, raw-docs, MCP server card and template outputs and `THIRD_PARTY_LICENSES.md` and fails if the tree changed (`public/v1/openapi.json` is served publicly; a dependency change needs `yarn licenses:generate`), type-checks, lints with zero warnings, prints the advisory message-catalog audit (it fails nothing; `yarn i18n:audit --strict` would fail on today's findings), and tests the CI plan itself and the outbound network guard (`yarn test:network-guard`).
- `vitest (1/4)` to `vitest (4/4)`: the full Vitest suite in four shards with database tests (`RUN_DATABASE_TESTS=true`) on PostgreSQL 17 with pgvector. A template database is migrated and seeded twice to prove idempotency, and each shard runs against its own copy; files are balanced by `tests/vitest-durations.json`. A failed test is retried once and a test that passes only on the retry is reported as flaky.
- `self-hosted-postgres-16`: migrations and seed twice on PostgreSQL 16, protecting the customer Compose contract.
- `browser` (`.github/workflows/e2e.yml`, called by `Tests`, so `ci` also waits for browsers and rendered pages): Playwright against production builds. Each mode is built once and shared by its shards and by the page crawler; each shard has its own server and database; each target runs in eight shards, WebKit in twelve (its slowest of eight came within minutes of the 40-minute job limit). Pull requests run Cloud Chromium and self-hosted Chromium plus one short Firefox smoke shard. `main`, the nightly run and manual dispatch cover all five targets (`cloud-chromium`, `cloud-firefox`, `cloud-webkit`, `cloud-mobile`, `self-hosted-chromium`) and publish a `known-failures-candidate` artifact. Only failures missing from `tests/e2e/known-failures.json` fail the check.
- `rendered-hubs` (`.github/workflows/page-shipping-e2e.yml`, part of the `browser` job): downloads the production build made by the `build` job and crawls landing hubs and every sitemap URL. A green `static` beside a red `rendered-hubs` is a real failure (for example an import that exists only in the Node build of a package).
- A new push to a pull request cancels its superseded runs.
- `full-gate.yml` (`Full gate`), dispatched on a pull request's branch by `yarn verify:full` or `yarn verify:gate`: calls `Tests` with all five browser targets (as on `main`) and builds and starts the self-hosted image; its last job leaves the check run `full-gate` on the commit, the proof that this head passed the full end-to-end gate. A newer dispatch on the branch cancels the older run. See [The full end-to-end gate](./verifying-a-change.md#the-full-end-to-end-gate).
- `repository-policy` validates the branch name, title, description and commit headers; it runs from the policy repository.
- `release.yml` runs on every `main` push: for a product change it creates the next `vX.Y.Z` tag and GitHub release and dispatches `docker-publish.yml` on that tag (`.github/scripts/release-plan.mjs`, tested by `yarn test:ci-plan`).
- `docker-publish.yml` builds the self-hosted `Dockerfile` (amd64 and arm64) on `main` pushes (image tags `main` and `latest`), `v*` tags (`X.Y.Z` and `X.Y`) and manual dispatch, and on pull requests that change `Dockerfile`, `.dockerignore`, the workflow, `package.json`, `scripts/licenses/`, `scripts/self-hosted-scheduler.mjs`, `scripts/verify/image-smoke.mjs`, `scripts/verify/lib/process.mjs` or `yarn.lock` (built, not pushed). Each platform's image is started with PostgreSQL 16 and probed (`scripts/verify/image-smoke.mjs`) before anything is pushed, so an image that cannot start is never published. `runner-publish.yml` does the same for `packages/runner` on `main` pushes that change it, and also publishes its npm package (pull requests build the image and pack the package without publishing).
- `demo-reseed.yml` builds `main` into the Demo environment nightly (a merge does not deploy Demo); run it by hand for an extra rebuild. `preview-deploy.yml`, `preview-domain.yml` and `production-deploy-check.yml` are described in [Hosting, database and error monitoring](./hosting-and-deployment.md).
- Vitest discovers `**/__tests__/**/*.test.ts(x)` and `tests/conventions/*.test.ts`. A test that needs a browser document ends in `.dom.test.ts(x)` and runs in the jsdom project, every other one in the node project. No list names single files and no test names its environment itself (`tests/conventions/dom-test-suffix.test.ts`).
- `yarn test:e2e` runs Playwright directly against one server for manual debugging. For verification use the matrix or the verify tiers.
- A new `package.json` script is named `area:verb` (`templates:generate`, `mcp:generate-card`, `test:durations:refresh`), and every script under `scripts/` that people run by hand gets one.

### Focused checks while iterating

Vitest does not load `.env`, so export the URLs of the worktree's database in the shell:

```sh
yarn db:provision
export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:<printed-port>/customermates'
export DIRECT_URL="$DATABASE_URL"
RUN_DATABASE_TESTS=true yarn vitest run <files>
```

Every database-backed check points at a local PostgreSQL 17 container; an inherited cloud URL never satisfies this loop. If typecheck or build runs out of heap, rerun with `NODE_OPTIONS=--max-old-space-size=8192` on the same clean commit; keep type checking on.

For markup and styling only (no logic, data or new dependency), run `yarn typecheck`, `yarn lint`, `yarn conventions:check`, the affected component tests, and a browser check. A shared component counts for all its consumers.

- The repository's Prettier width of 120 lives only in the `prettier/prettier` ESLint rule in `.eslintrc.json`, so format with `npx eslint --fix` on changed files and never run bare `prettier --write` (it rewraps whole files at 80 columns and an 80-column run cannot be undone). ESLint ignores all of `tests/` and `scripts/` (`.eslintignore`), so format a new spec with `npx prettier --print-width 120`. Never rewrite `i18n/locales/*.json` with `json.dumps` (arrays go inline and thousands of lines change): insert keys textually in the natural, case-insensitive order that `jsonc/sort-keys` requires, then run `npx eslint --fix` on the file.
- In Playwright, `locator.filter({ has: inner })` resolves `inner` inside each match, so build `inner` from `page` (`page.getByRole(...)`), never from a dialog or main scope. `vitest run --changed <ref> <paths>` treats the paths as a filter and silently skips changed test files outside them, so run `tests/conventions` separately and name the item's test files explicitly. CodeQL flags interpolated inline-script strings even with constant inputs, so write such scripts as plain literals.

### Minimum proof per change

| Change | Minimum proof |
| --- | --- |
| Pure mapping, parser, utility | Focused Vitest unit test plus affected suite |
| Interactor or repository | Unit or integration test with synthetic tenant data in local PostgreSQL |
| Prisma schema or migration | Fresh-database migration, seed, rollback or forward-recovery evidence, affected integration tests |
| REST, MCP, webhook or docs contract | Focused behaviour test plus convention fidelity tests |
| UI behaviour | Component or store test where useful, browser journey, screenshot or recording |
| Background workflow | Step behaviour, dispatch-after-commit proof, retry or failure case, database state assertion |
| Messaging ingest | Idempotency, tenant isolation, mapping or dead-letter behaviour, sanitized fixtures |
| Markdown documentation only | Review the rendered text, check links and paths against the tree, and confirm the CI plan classifies the diff as `docs` |

- **Locale, routing, metadata, sitemap:** capture a fixed URL list and `sitemap.xml` from the locally served base commit and the branch; compare status, redirect, canonical, language alternates, title, description and `<html lang>`. Indexed URLs stay unchanged except declared corrections.
- **Resource states:** verify direct load and client navigation, table and board layouts, loading, refresh failure with retained content, filtered and true empty, retry, at desktop and mobile widths, light, dark and reduced motion, clean console, one scroll owner, no stale skeletons.
- **Fixtures must reach the real path** (tenant scope, guards, decorators). A regression fixture must fail against the unfixed code.
- **Browser pane:** an embedded browser pane may report `document.visibilityState` as `hidden`, so timers throttle and `requestAnimationFrame` stops. Use native waits and DOM snapshots, decode `location.search` before matching, and reproduce any browser-observed failure a second way (server response, database query or clean load) before reporting it.
- **Mate changes:** run `yarn agent:e2e` (the live-model check) with `AI_GATEWAY_API_KEY` in the environment and an agreed spend ceiling; every case must pass. Requirements, flags and cases: Live checks in [Mate assistant](./mate-assistant.md). After a model or region change, refresh the pricing snapshot with `yarn agent:refresh-pricing`.

### Evidence in the pull request

The verify tier and its summary table (stages, results, FLAKY tests, and a reason for any new baseline entry); exact commands and exit results of any further checks; test counts with failed or skipped tests; database image and schema identity without credentials; browser journey and artifact links; source commit and preview URL; residual risk and any human-only check. Focused checks alone are not complete verification.

## Review

A separate reviewer checks the final staged diff against current `origin/main` before the first push. The reviewer is read-only: never edits the author's worktree, never pushes.

- **Inputs:** outcome, scope, acceptance criteria, non-goals; the complete staged diff; the author's evidence; the relevant pages in this folder.
- **Method:** trace each change through interactor, repository, adapter and UI; rerun focused read-only checks where evidence is thin; exercise user-visible behaviour in the local app against the local database.
- **Checklist:** correctness and forward-safe migrations; tenancy (every query scoped to the workspace); data safety (no destructive path, no production or sensitive data in fixtures or previews); error handling (fail closed, nothing swallowed); localization (strings localized, locale families mirrored); tests at the required layer with no weakened gate; architecture follows the nearest established pattern; scope stays inside the declared paths.
- **Gate:** report each finding with location, claim, evidence and severity. No unresolved high or medium finding may be pushed or merged; a low finding may be accepted with a stated reason. Include the clean review result in the pull-request evidence.

## n8n community node

`customermates/n8n-nodes-crm` is published to npm as `@customermates/n8n-nodes-crm` (MIT). It follows the same branch, review, pull-request and ruleset rules as the product.

1. From a clean checkout of the n8n repository: `git fetch origin && git worktree add ../<repo>-<slug> -b <type>/<slug> origin/main`.
2. Preserve n8n's declarative node shape and the package's TypeScript conventions. Keep API keys, OAuth material and customer data out of the repository and logs; synthetic fixtures only. Leave version and changelog unchanged for an ordinary change. Do not paper over an incompatible product API; change the product first.
3. Prove locally: `npm ci`, `npm run lint`, `npm run build` (the required `ci` workflow runs these on Node 22). Add deterministic tests when lint and compile do not prove the behaviour. When a live API is needed, run the product locally and exercise the node with `npm run dev` against a localhost base URL; never a cloud or production API.
4. Review read-only (a reviewer may run the same commands in a separate disposable checkout), then open one pull request and get `ci` and `repository-policy` green.
5. **Release (optional, explicit scope only):** a merge does not publish. Name the release branch with the version in hyphens, for example `chore/release-2-0-0`: release-it requires a `chore/release-*` branch, and `repository-policy` rejects dots in branch names, so `chore/release-2.0.0` fails. On that branch run `npm run release` (lint, build, version bump, changelog, `chore(release): <version>` commit; no tag, no push), review the version and changelog, open the pull request and merge it. An organization administrator then creates the `*.*.*` tag without a `v` prefix (for example `2.0.0`) on the merged `main` commit; the tag triggers `publish.yml`, which publishes with npm provenance (required by n8n). The `release-tags` ruleset blocks tag creation, update and deletion for everyone except organization administrators.

## Removing a worktree

Every worktree keeps its own `node_modules`, build output and disposable database. Remove it as soon as its commits are merged or pushed: `git worktree remove <path>` and `git worktree prune` from the main checkout, and `yarn db:provision --destroy` for its database. A detached worktree with commits on no remote gets a branch first.
