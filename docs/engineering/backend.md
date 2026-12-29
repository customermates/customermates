# Backend engineering

Every product read or write goes through an interactor: a class with an async `invoke()` and constructor-injected repositories or services. Server actions, REST routes, MCP tools, workflows and webhooks only adapt inputs and outputs; they own no domain logic. The convention tests in `tests/conventions/` are the machine-enforced authority (one file per contract, named after it; run `yarn conventions:check`). This page explains what they cannot show. For exact signatures read the source. Architecture overview: [Product architecture and platform map](./architecture.md). UI side: [Frontend engineering and marketing pages](./frontend.md).

## Golden path

Copy `features/webhook/` end to end:

- `upsert-webhook.interactor.ts` and `get-webhooks.interactor.ts` with their Zod schemas;
- repository ports (`upsert-webhook.repo.ts`, `get-webhooks.repo.ts`) and `prisma-webhook.repository.ts`;
- `app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions.ts`;
- `app/api/v1/webhooks/route.ts`;
- `features/mcp-tools/webhook.mcp-tools.ts`.

CRM data is not a feature slice. Every list is configuration of the one record engine in `features/records/`; a new list, field, relationship or calculation is record-model configuration, not a new table, interactor or route. Record reference path: `features/records/mutate-record.interactor.ts`, `app/[locale]/(protected)/w/[workspace]/records/actions.ts`, `app/api/v1/records/mutate/route.ts`, `features/mcp-tools/record-model.mcp-tools.ts`.

No-tenant system example: `features/contact/send-contact-inquiry.interactor.ts`.

## Decorators and validation

| Decorator | Use |
| --- | --- |
| `@TenantInteractor(permission?)` | Establishes user, company, RBAC and tenant context |
| `@SystemInteractor` | Public forms, crons, webhooks, workflow steps, and a step that members, operators and jobs share (`ee/routines/release-owner-routines.interactor.ts`) |
| `@OperatorInteractor` | Platform operator console (`ee/operator/`); requires a fresh interactive operator session |
| `@OperatorReadInteractor` | Operator reads that an operator API key may also call |
| `@AllowInDemoMode` | Marks an interactor as callable in demo mode; without it `@TenantInteractor` and `@SystemInteractor` refuse the call there. On reads, never on writes |
| `@Validate` | Async Zod parse plus async `superRefine`; the check for what a route, an MCP tool or a server action hands in |
| `@ValidateOutput` | Parses the returned data with the DTO schema; a mismatch throws |
| `@Enforce` | Sync parse for trusted internal calls only; throws on invalid input and cannot run a schema with an async refinement |
| `@Transaction` | Runs the method in the request transaction (joins an open one), takes the per-workspace advisory lock and rolls back on a failure result |
| `@Write` | Mutation sequence: parse, optional existence precheck, transaction, optional output parse |
| `@BypassTenantGuard` | Runs one repository method without tenant context; only on methods whose name carries `Unscoped` |

Before its schema runs, `@Validate` (and so `@Write`) refuses any string value or object key with a null character (`mustNotContainNullChars`) or an incomplete UTF-16 character (`mustNotContainInvalidChars`) at its path (`core/validation/text-input-guard.ts`), because PostgreSQL cannot store either; incoming webhook bodies get the same check and are logged as `rejected_payload`. `@Validate` and `@Write` return `Validated<T>`: input, precheck and expected business failures come back as structured Zod results, `{ ok: false, error: ZodError }`. Callers that do not branch may use `unwrapValidated`. Repositories never create business errors. Interactors called by an `app/api` route, an MCP tool or a server action never use `@Enforce`, so malformed input there (for example a bad id) is a failure result, not a thrown error. The interactors behind a shared booking, form or list page parse their input themselves and answer with a result of their own.

Wiki mutation server actions return `{ ok: true, data }` or `{ ok: false, failure }` via `serializeTypedResult`, preserving failure kind and issues. A transaction admission conflict unwinds with a standard `Error` and typed cause, never message matching or a feature-specific subclass.

## Transactions

`@Transaction` and `@Write` run their method through `runInTransaction` (`core/decorators/transaction-runner.ts`). It adds what is special to this app, the lock per workspace and read-only snapshots, to `runClientTransaction` (`core/decorators/transaction-core.ts`), which opens the transaction, rolls a returned failure back and runs the work that waits for the commit. A repository reads its client from `currentDatabase()` in the same file: the open transaction, or the plain client outside one.

- A write transaction with a workspace takes a per-workspace advisory lock (`pg_advisory_xact_lock` on the company id), so the transactional writes of one workspace run one at a time. Read-only transactions (`readOnly`, repeatable read) and callers that pass `lockCompany: false` take no lock, nor does a call without a workspace in its context.
- The lock wait and the lock timeout default to 5 seconds. A wait that runs out raises PostgreSQL `55P03`, which `prismaClientError` (`core/errors/prisma-client-error.ts`) maps to 429 "The service is busy".
- A failure result (`{ ok: false }`) of the outermost call rolls the transaction back and is returned as the result.
- Inside an open transaction a nested `@Transaction` or `@Write` runs inline: it joins the outer transaction, ignores its own options and does not roll back on its own failure result. Only the outermost call turns a failure into a rollback, so an outer interactor that receives an inner failure and still returns `ok: true` commits the inner writes. Wrap an inner unit that may fail in `runInSavepoint`, which rolls back to a savepoint when it throws and returns `{ ok: false, error }`.
- `afterCommit` (`core/decorators/after-commit.ts`) queues work until the outermost transaction commits and runs it at once outside a transaction. A rollback drops the queue; a failing callback is reported, not thrown.
- `readOnceInTransaction` (`core/decorators/read-once-in-transaction.ts`) shares one keyed read for the rest of a read-only transaction.

## Repositories and tenancy

- One Prisma repository owns each model. Queries about a foreign model live on that model's repository and are injected through its port.
- Prefer native Prisma for scoped reads and conditional mutations. Parameterized SQL is acceptable for weighted multilingual full-text, trigram and vector retrieval, advisory locks, partial-index accrual, unsupported columns and atomic JSON updates; state the reason in the pull request.
- Method suffixes `OrThrow`, `Unscoped` and `CompanyWide` are enforced contracts.
- Tenant isolation is enforced by the Prisma client in `prisma/db.ts`. Request handlers get tenant context from `@TenantInteractor`; authenticated workflows from `runAsBackgroundTenant`; anything else enters through `@SystemInteractor`, never a tenant repository directly.
- The tenant is the workspace of the request (browser URL slug, or the workspace bound to the API key or MCP connection; see Workspaces in the [architecture page](./architecture.md)). One login can hold several workspaces, so never key data by the login alone.
- Every Prisma call carries a literal top-level `where.companyId`. The guard reads only that column: a scoped fragment nested in `AND` throws at runtime, and an `upsert` needs the company in the compound key or as a sibling and in both `create` and `update`.
- Workspace-shareable objects (for example dashboard widgets) are owned by one `userId` and scoped by `companyId`. Lists return the caller's own rows; a read by id also returns a workspace-visible row (a widget template), and a view shared with the caller shows its owner's widgets. Writes are owner-only.
- `next.config.ts` lists `@prisma/client-runtime-utils` in `serverExternalPackages` so all server bundles share Prisma's JSON-null classes; otherwise a null sentinel from another bundle copy becomes `{}` in development. Verify JSON preference writes in both the dev server and a locally served production build. Never weaken output validation to paper over a runtime identity mismatch.

## Error model

- The record detail page (`app/[locale]/(protected)/w/[workspace]/records/[typeId]/[recordId]/page.tsx`) parses both route ids with `RecordRefSchema` and calls `notFound()` for a malformed id. An authorization failure renders the access-denied page, and a record in Trash opens with its Trash banner. REST and MCP keep the validation failure and 400.
- `core/validation/zod-error-map-server.ts` chooses the language of issues and `core/validation/zod-parse-context.ts` words them: custom issues via their `Common.errors` code; the rest through `core/validation/issue-text.ts`, which has invalid email as `invalidEmail`, invalid URL as `invalidUrl`, an empty value and a missing text, number or date as `mustNotBeBlank`, and limits of texts, lists and numbers in our own words from `Validation`. Only what is left falls back to Zod's own locale, so a missing choice, list, object or yes/no still names what the caller has to send. Fix a message by extending this map, not the schema, because schema changes alter the published OpenAPI contract.
- For new `CustomErrorCode`-backed failures after validation use `fail` or a kind helper from `core/validation/interactor-failure-server.ts`: `failNotFound`, `failConflict`, `failRateLimit`, `failUnavailable`, `failAuthentication`, `failAuthorization`. The words come from `Common.errors` in the language of the request (`core/validation/failure-translator.ts`); `unwoundFailure` (`core/validation/unwound-failure.ts`) returns a failure that left a transaction as an error. Existing auth and admin-role paths that build `ZodError`s directly, and entitlement and connected-account allowance denial shapes, are exceptions, not patterns.
- REST v1 handlers return failures through `interactorFailureResponse` (`core/api/structured-interactor-handler.ts`): authentication 401, authorization 403, not found 404, conflict 409, rate limit 429, unavailable 422, validation 400. Other `app/api` routes use the same helper or `interactorFailureStatus` (`core/validation/validation.utils.ts`). No route gives the failure of an interactor a status of its own. What a route refuses before the interactor runs (a feature that is off 404, a signature 401, the wrong kind of body 415, a body that is too large 413) stands in the route. Unstamped issues are classified via the `CustomErrorCode` registry, falling back to validation.
- Inside `@TenantInteractor` classes, `throw` is limited to invariant `Error`s or caught-value rethrows. `AuthError`, `ForbiddenError` and `DemoModeError` are constructed only by allowlisted access infrastructure.
- Prisma exceptions stay thrown: HTTP `handleError` maps them, and MCP maps them through the same `prismaClientError` classifier. Unrecognized exceptions are rethrown; the MCP route boundary captures a redacted exception once and returns a generic tool error. `*.mcp-tools.ts` files never emit legacy terminal failures.
- Do not add a new error taxonomy. Catch and rethrow only for cleanup, classification or retry control. Capture an unexpected exception once at the recovery boundary, never capture and rethrow.

## Adapters

- REST v1 handlers repeat: read input, call one interactor, return or handle error. REST collections paginate as their schemas define: bounded lists take `page` and `pageSize` and answer `{ total, page, pageSize, items }`; append-only feeds and provider-backed lists (`/v1/records/search`, `/v1/records/activities`, `/v1/rules/runs`, `/v1/routines/runs`, `/v1/messaging/social-posts/search`) take an opaque `cursor` and answer `nextCursor`; `/v1/records/export` answers `nextPage`.
- MCP tools live under `features/mcp-tools/` and are registered in `features/mcp-tools/tool-registry.ts`, which `app/api/v1/mcp/route.ts` serves; the registry is the registration authority. It also decides which tools a server lists (`mcpToolGroupsForAppMode`): `lookup_address` only when `ADDRESS_LOOKUP_URL` is set, and self-hosted mode drops the cloud-only messaging (except `get_activities`), social and routines tools (except `manage_rules`) and the workspace tools `create_workspace` and `get_workspace_setup_status` (`CLOUD_ONLY_MCP_TOOLS`), so the listed count differs per server. Localized MCP docs must match it.
- Safer defaults live in the MCP tool layer only, so REST and n8n keep their contract: `manage_routines` `create` without `enabled` saves a draft (`enabled: false`), while the repository default stays `true` for REST; `mutate_crm_record` `delete` or `deleteMany` with `permanent: true`, and `manage_trash` `delete_permanently` and `empty`, are refused without the preview's `expectedImpactHash` (an MCP-only refinement over the shared `MutateRecordSchema`, which keeps the hash optional). Hosted Mate shares these tool objects and gets the same rules.
- `buildMcpServerInstructions` puts first what a client must not miss: the first call, the rule on text written by other people and the rule to ask the user before a call that deletes or sends. Claude Code reads only the first 4,096 characters of server instructions, so in both editions these stand before everything that merely helps to use a tool. The first two end within 2,048 characters, where older versions stop reading, and the whole text stays below 20,000. How to use the tools stands in `CONNECTION_GUIDANCE` (`features/mcp-tools/tool-guidance/connection.ts`), grouped by topic; an entry is sent only when the connection has every tool it names. Mate reads the longer `TOOL_GUIDANCE` inside each tool description, so a new rule on using a tool belongs in both. Neither text may contain `data:`, which simple clients take for the start of an event.
- The directory edition (public URL `/api/v1/mcp/directory`, rewritten in `next.config.ts` to `app/api/mcp/directory/` so it stays out of the versioned REST tree that OpenAPI covers; registry in `features/mcp-tools/directory/directory-edition.ts`) is a second, cloud-only endpoint for connector directories. It drops the `social` toolset and `send_chat_message`, and swaps nine tools for edition wrappers in `features/mcp-tools/directory/directory-tools.ts`: `send_email` (recipients must resolve to a readable CRM record or a participant of the replied, non-draft thread, at most 10), `connect_messaging_account` (google, outlook, imap), and seven that hold what reaches outside the workspace or runs unattended (the list is `DIRECTORY_HELD_CALLS` in `features/mcp-tools/server-instructions.ts`) behind a preview and an HMAC `confirmationToken` bound to user, workspace and exact arguments (`directory/confirmation-token.ts`, 15 minutes). The wrappers are new objects, so the default endpoint, REST and Mate keep the original tools. Its hints are stricter than those of the main endpoint, as connector directories ask: a tool that can overwrite, move or remove something carries `destructiveHint: true` even when the change can be undone, and a tool whose effect can reach or be seen by somebody outside the workspace, such as a chart on a public dashboard, carries `openWorldHint: true`; `tests/conventions/mcp-directory-edition.test.ts` names every difference. `yarn mcp:generate-card` writes its card to `public/.well-known/mcp/directory/server-card.json`; `server.directory.json` is its registry manifest. Both cards list the tools Cloud offers (`cloudMcpTools`), so without `lookup_address`.
- Operator billing MCP identity and CSV reconciliation: [Operator billing usage](./operator-billing-usage.md). Preserve the full `companyId` as identity when extending `get_operator_usage`.
- Agent-facing query surfaces compile validated logical queries inside the interactor layer under normal tenancy and permissions. Raw SQL is never exposed to AI clients.
- Entitlement denial is returned, not thrown. Self-hosted resolves to the configured entitlement contract.
- File content goes only through the `FileStorageDriver` port in `core/storage/` (database, S3 or Vercel Blob driver, chosen in `core/di.ts` from `FILE_STORAGE_DRIVER`). Interactors and repositories never call a storage provider directly. Drivers and variables: Record model in the [architecture page](./architecture.md).
- File text extraction runs in a worker that loads its parser packages (unpdf, mammoth, exceljs, html-to-text) from `node_modules` at run time. On Vercel only the routes listed in `outputFileTracingIncludes` in `next.config.ts` ship them (the workflow route, `/api/agent/files/*/complete` and `/api/v1/files/*/preview`), and a server action runs inside its page's function, so extraction belongs in a listed route or the workflow route, never in a server action. Check `.next/server/app/<route>/route.js.nft.json` after a build.
- Since Next 16.4 (the fix for GHSA-pc58-hwjq-p385), `next/dist/server/send-response.js` drops `Content-Length`, `Content-Encoding` and `Transfer-Encoding` from every app route handler response, so a body always goes out chunked. A media player then cannot tell a video's size and treats it as a live stream (WebKit shows an infinite duration and cannot seek). `GET /api/v1/files/[id]/content` therefore answers a browser session's range request for an inline video with a 307 to a presigned storage link (`FileStorageDriver.downloadLink`, S3 and Vercel Blob, 15 minutes, `no-store`) after the usual access check. S3 sets the media type on the link itself; Vercel Blob serves the stored type, so it offers a link only when that type matches the file's (blobs the app wrote before `writeStream` took the media type are stored as `application/octet-stream` and stay served by the app); the database driver has no such link and keeps serving the bytes itself (documented in the self-hosting docs). Do not add a `pages/` directory for this: it switches the App Router navigation hooks to their nullable Pages types across the whole app.
- On Next 16, `patchFetch` rebuilds a `Request` that is passed together with an init and drops the middle one, and undici's signal following keeps only a `WeakRef` to each `Request`'s controller, so after garbage collection an abort or timeout signal never arrives. In route handlers call `fetch(url, init)` with the signal inside `init`, never `fetch(request, { signal })`, including inside SDK wrappers.

### MCP protocol versions

Every MCP address (main, directory edition, a workspace's own) serves two kinds of clients side by side:

- Versions that begin with `initialize` (2025-11-25 and older): `mcp-handler` 1.x with `@modelcontextprotocol/sdk` 1.x, unchanged.
- [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning), where every request carries its version and `server/discover` tells what the server offers: `createMcpHandler` of `@modelcontextprotocol/server` 2.x in `app/api/v1/mcp/mcp-modern.ts`. `mcp-handler` 2.x would serve both, but with new answers for the earlier clients, so the two handlers stand beside each other.

`isModernMcpRequest` decides per request: the request has to name 2026-07-28 or later in the header `MCP-Protocol-Version`, or any version in its `_meta`, and the library has to agree. An `initialize` without the new `_meta` always takes the earlier way.

- Sign-in, permissions, workspace choice, limits, plan messages, counting and the size of a request (413 above 4 MiB) stay in `createMcpRoute` in front of both handlers. They take the method, the tool and the workspace from the body, never from the `Mcp-*` headers. A new check belongs there, never in one handler, so that no call is easier to reach one way than the other. The library compares the headers `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` with the body (`-32020`), names the served version to a client that asks for another one (`-32022`) and answers an unknown method with 404.
- Tools, prompts and resources are registered once for both servers. `features/mcp-tools/mcp-server.ts` holds the two types; `registerMcpPrompt` and `registerMcpResource` take either. A `read` that returns `null` means that there is no such page or template: `-32602` for the new version, `-32603` for the earlier ones.
- An unexpected failure of the new handler (500) is reported once, without the content of the request. A request the library refuses is not reported.
- A tool result we write ourselves (limits, workspace) goes through `toolResultAnswer`, which adds `resultType` and the server's name for the new version. Refusals before the protocol (401, 403, 413, 429) are the same for both.
- `server/discover` and the lists may be kept for five minutes, `private`, because operators see more tools and templates follow the member's language. `resources/read` is not kept.
- `server/discover` names only what is built: no change notices (`listChanged` is false, so `subscriptions/listen` ends at once), no tasks, no logging, no extensions.
- `mcp-client-negotiation.test.ts` connects the official 2.x client to all three addresses, once choosing the version itself and once with the earlier handshake only. The 1.x client is used in `tests/e2e/workspace-mcp-url.spec.ts`.

### REST JSON boundary

A documented `application/json` body is required. A named REST handler parses it once, as a straight-line declaration inside its sole outer error boundary:

```ts
const data = await request.json().catch(mapRequestJsonError);
```

The outer `catch` returns `handleError(error)`. A `SyntaxError` becomes `InvalidJsonBodyError` (400); other rejections rethrow to the shared unexpected-error path. The OpenAPI operation declares `requestBody.required: true` and an `application/json` 400 response. If the schema allows an empty object, callers send `{}`. `tests/conventions/rest-openapi-coverage.test.ts` fails closed on any drift.

## Authentication and account state

User-facing behaviour (verification banner, resend, sign-in options) is in the product docs ([User Profile Settings](https://customermates.com/en/docs/app-profile)). Implementation rules:

- Protected routes resolve account state from the stored `AuthUser` row, never the session cookie. An unverified account has full access to its own new workspace for 24 hours from creation (`features/auth/email-verification-grace.ts`), then every protected route sends it to the verification page.
- The grace never reaches anything bound to the address, because a membership (`User`) is tied to a login only by the address: joining or registering through an invitation needs a proven address (`JoinWorkspaceInteractor`, `RegisterUserInteractor`; the invitation page sends the person to the code first), and a provider that does not vouch for an address may not create the login of an address that already has a membership (`refuseUnprovenMemberAddress` in `features/auth/better-auth.ts`, shown as `address_not_confirmed`, which tells the person to use a magic link). That check runs for every way a login is created except the password sign-up, which signs nobody in before the address is proven.
- Until the address is verified, everything the account holds is unproven. A provider may sign in an unverified account only if it vouches for the address: Google may link; Microsoft Entra may not (tenant admins can set any address), so Entra sign-in onto an existing account is refused and the user resets the password. No provider allowlist: the vouch is the gate. For Microsoft only its own lists count (`verified_primary_email`, `verified_secondary_email`), no other claim.
- Sign-in methods: password, Google, Microsoft (each provider only when configured) and a magic link sent by email (`features/auth/request-magic-link.interactor.ts`, valid 15 minutes, limited per address). A magic link may also create the account. A server without a mail sender offers no magic link on the sign-in and sign-up forms.
- A sign-up without an invitation goes on to the onboarding, or to one of the two targets in `features/auth/sign-up-way-back.ts`: the address an MCP client starts from and `/connect-agent` (allowed, but nothing in the app links to a sign-up from there yet). The way back travels as `callbackURL` from the sign-in page through the form and the sealed sign-up cookie to the code; every other target is dropped.
- What each proof of the address revokes on an unverified account (`features/auth/better-auth.ts`):

  | Proof | Revokes | Keeps |
  | --- | --- | --- |
  | Linking a vouching provider | Other sign-in methods, all sessions, API keys and connected app codes, tokens and consents (`handOverToProvenOwner`); the holder is emailed what was removed | Nothing else |
  | Magic-link sign-in that verifies the address | The same; Better Auth removes the password and the sessions first, so a login that held nothing else gets no email | Nothing else |
  | Password reset | All sessions, API keys and connected app codes, tokens and consents | Sign-in providers |

  When the magic link removed a password, the `before` hook of the deleted account sets a sealed cookie with the login id (`features/auth/password-removed-mark.ts`, 15 minutes); Better Auth runs `after` hooks once the response is built, too late for a cookie. The app shell shows the notice only to that login and forgets the cookie with it; its button sends the ordinary password mail to the address of the session. `/auth/reset-password` therefore also opens for signed-in people.

  Verified-account resets follow the standard reset flow and end the connected app codes and tokens too. What is already under way ends as well: a new token stays only while the workspace choice of its code does, a new API key only while the session that made it does and, when a login changes hands, a new session only while the password or provider account it came from does.
- The address is verified with a six-digit code sent by email (`features/auth/email-code.ts`): valid 15 minutes, five attempts, at most five sends per hour. Two browsers can enter it: one signed in to the login, and for an hour the one whose password sign-up created the login, which the code then signs in. The latter is remembered in a sealed cookie with the address and the login id (`features/auth/pending-signup.ts`); any other browser gets a sign-in link by mail instead of a code. A self-hosted server without mail writes the code to its log and cannot send that link, so there a new sign-up replaces an unconfirmed login that belongs to no workspace and gets a code of its own, and the sign-up form shows the password at first, because no mail could reset a mistyped one. The former verification link is retired.
- Sign-up with an existing address is answered like any other: the page asks for the code, and the address gets a sign-in link by mail, which keeps the invitation (`features/auth/sign-up-with-email.interactor.ts`).
- Session reads hit the database: the Better Auth cookie cache is enabled only in demo mode (`features/auth/better-auth.ts`). Better Auth rewrites the cookie on every cached read and the navigation shell refreshes on account-state change, which can produce a render loop of about eleven requests per second. After any change to session resolution, count requests on an idle page before trusting it.
- A passkey (`features/passkey/`) confirms a change and never signs anyone in, so it is not the Better Auth plugin. It belongs to the login; its challenge (single use, five minutes) and its confirmation (15 minutes) belong to one browser session (`PasskeySession`), so another session of the same login has to confirm itself. Adding and removing need a sign-in from the last 15 minutes. `BASE_URL` is the origin and its host the domain of the passkeys; browsers refuse an IP address there.
- `RecordConfirmationService` (`features/record-confirmation/`) asks for that confirmation when a record takes a protected value and writes the mark `confirmation` into the record's event. Only the server action of the app gets it (`getMutateRecordInAppInteractor`). REST, MCP, Mate, imports, forms and automations use `getMutateRecordInteractor`, which neither asks nor marks, and `MutateRecordSchema` has no field for it (`tests/conventions/record-confirmation-path.test.ts`).
- On public routes reach Better Auth by building a `Request` through `auth.handler`, forwarding cookie, origin and forwarded-IP headers. Direct `auth.api` calls skip rate limiting and origin checks.

### MCP connector consent

`/auth/mcp-consent` and `DecideMcpConsentInteractor` admit the seven account states in `MCP_CONSENT_MEMBER_STATES` (`features/auth/mcp-access.ts`: `unregistered`, `inactive`, `pending`, `onboarding`, `legal`, `subscription`, `allowed`); `RouteGuardService.resolveMcpConsentState` still applies legal-update and subscription checks for `onboarding`. The screen lists the login's workspaces, each with the reason it cannot be connected, if any (`pending`, `inactive`, `permission`, `plan`, `terms`). What a connection reaches depends on how it was made:

- An API key works in the one workspace it belongs to.
- An OAuth connection made through a workspace URL (`/api/v1/mcp/w/<workspaceId>`) is bound to that workspace; approval needs an active membership there whose role may connect.
- An OAuth connection made through the account URL (`/api/v1/mcp`) is account-wide (`accountWide` on the token): every tool except the account tools (`list_workspaces`, `create_workspace`) takes a `workspace` argument, resolved against the login's own memberships, and may omit it when the login has exactly one usable workspace.

Approval stamps the stored authorization code, and a `hooks.before` guard on `/mcp/token` refuses unstamped codes. The library's `/oauth2/consent` is in `disabledPaths`. Consent is bound to auth user, client, workspace or account scope, expiry, callback, state and PKCE, and never sets `onboardingWizardCompletedAt`. The MCP endpoint has no onboarding gate.

### Onboarding resume

Registration persists profile and company binding; the wizard persists invitation links, the workspace setup step's completion and wizard completion. The steps are in `WIZARD_STEPS` (`app/[locale]/(protected)/onboarding/wizard/components/onboarding-wizard-flow.ts`): an invited member and the demo get only profile and finish. An owner gets profile, then setup (while the AI setup is offered), then invite (teams only), channel (cloud only) and finish. The job from the sign-up is only recorded; it does not change the steps. The setup step is completed by `CompleteOnboardingSetupStepInteractor` (`features/onboarding-wizard/`), which stamps `onboardingWikiStepCompletedAt`. **Start with an empty workspace** completes the setup step and continues with the remaining steps. An owner who starts with an own list lands in the import of the contacts: the finish step waits until the lists and views are built, and `CompleteOnboardingWizardInteractor` returns that address. `User.onboardingWizardProgress` stores only the step after setup (`invite` or `channel`) and the invitation tab (`link` or `email`). The server page resumes there once the setup step is complete; before that the wizard stays on the setup step, and malformed progress falls back to Invite. Within the setup step the answers are saved whenever the owner moves to another question, and the page opens again at the first question without an answer. A part of the build that failed can be built again on the build screen and, for 14 days after the plan was confirmed, from the dashboard (`GetUnfinishedSetupInteractor`, `ee/workspace-setup/`), by whoever may change the lists. Saves are serialized, reject stale callers and stop after completion; failures restore saved choices. Restore never resends invitations. User-facing flow: [Onboarding Wizard](https://customermates.com/en/docs/app-onboarding).

## AI-managed saved views

`manage_data_views` is one shared MCP tool (built-in assistant and external clients) over the existing personal saved-view engine; there is no separate AI preference model.

- Each record list is its own surface (`records:<typeId>`). Discovery derives its fields, operators, sorting, grouping and view modes from the record model through `RecordViewPolicy`; built-in surfaces derive them from their page repositories. Enum and event values come from the validation registries.
- The interactor checks page access, entitlements and ownership. Operator-console surfaces are excluded.
- Updates patch supplied settings and keep omitted ones (including column layout); arrays replace. Callers read fresh state first and send only requested changes.
- Named views belong to one user. All is the user's surface personalization and cannot be renamed. Deleting a view never deletes records; deletion and selection reset are atomic.
- View identity validators used in workflow activity metadata stay separate from database-backed schemas so the workflow sandbox never imports the Prisma client.
- Data-view attachments from the chat composer carry only validated identifiers (surface, view, record, action, optional proposed name), never authorization or settings. The server rejects an attachment that does not match the submitted route target, and hosted tool preparation rejects a mismatched saved-view mutation before approval or persistence. Invalid or duplicate target keys fail closed.
- Saved-view links in chat come only from validated `manage_data_views` navigation metadata; model-authored saved-view Markdown is reduced to inert text. External MCP clients get explicit view links that apply saved settings without stale URL overrides.
- `manage_calendar` applies the same pattern to the personal Calendar page (p13n `combined-calendar`): `options` and `read` use `GetPlannerOptionsInteractor`, `update` and `reset` use `SavePlannerInteractor` (a patch under `config`, validated per supplied source through `RecordViewPolicy` and per calendar against the caller's own calendars), and `subscriptions` and `revoke` use `ManageCalendarSubscriptionsInteractor`. Without a saved setup the page derives a default from the readable lists (`defaultPlannerConfig`).

## Record naming

A workspace names its own lists. Each record type carries `label` and `pluralLabel`; fields, options and both ends of a relationship carry their own labels, all edited through the record model. Stable type, field, option and relationship ids survive renaming.

- Route segments (`/w/<slug>/records/<typeId>`), REST and MCP parameters, saved-view surface keys and per-type role grants address types and fields by id, never by label.
- The demo and seed preset lists come from `features/records/crm-preset.ts` with deterministic per-workspace ids (`presetId`). A new workspace has no preset lists.
- Built-in table columns resolve labels through `useColumnLabel` and `useCanonicalColumnLabel` (`components/data-view/use-column-label.ts`), never string replacement.

## Coding rules

- Prefer explicit local code over abstractions whose only value is less repetition.
- Domain logic stays in interactors and repositories; adapters translate only.
- Inject repositories into interactor constructors, never through helper parameters. One class per file, including abstract ports, dispatchers, listeners and test helpers. Keep constructor signatures and runtime identities; use plain factory test doubles where inheritance is unnecessary.
- Format with `eslint --fix`; Prettier runs through ESLint and reads `.prettierrc.json` (`printWidth: 120`).
- Demo mode hides nothing: render every write control; the interactor refuses the write and the client shows a toast. Never gate UI on `appMode === "demo"`. Reads may refresh derived indexes, also in demo mode: the Knowledge Base reads sync stale links and sections and save the map layout (`features/wiki/get-wiki-graph.interactor.ts`, `search-wiki-pages.interactor.ts`).
- No comments in product code (`tests/conventions/no-comments.test.ts`): the test scans `app`, `components`, `features`, `ee`, `core`, `workflows`, `i18n`, `constants`, `hooks` and `packages` and allows only tool directives (`eslint-`, `@ts-`, `prettier-`) and triple-slash references. `tests/`, scripts, `prisma/` and root configuration files are outside the scan; comments there explain what the code cannot, such as why a convention test or a configuration value exists.
- No `console.*` as production observability. Expected outcomes are typed return values or persisted retry state; a handled unexpected failure is captured once with tenant-safe context.
- Keep user-visible errors localized and actionable. Match the nearest established surface before adding a pattern.
- When review establishes a durable rule, encode it as a convention test if it can be checked mechanically, then update this page only if the test cannot carry the reason.
