# Mate assistant

Mate is the cloud-only hosted assistant (code mainly in `ee/agent-chat/`, `ee/routines/`, `ee/workspace-setup/`, `workflows/agent-turn.ts` and `core/retrieval/`). This page covers its runtime, approvals, routines, tool policy, credits, retrieval, web search, live checks and data flow. User-facing behaviour is in the product docs: [Mate, the In-App Assistant](https://customermates.com/en/docs/app-assistant) (approvals, usage, plans and credits), [Routines](https://customermates.com/en/docs/app-routines) (limits, statuses) and [Onboarding Wizard](https://customermates.com/en/docs/app-onboarding) (AI-guided workspace setup). The Knowledge Base itself is described in [Knowledge Base and website import](./knowledge-base.md).

## Surfaces and availability

Two surfaces share one runtime: the chat panel (interactive turns) and Routines (unattended turns from a schedule or in-product event). The AI-guided workspace setup uses the same models and Gateway routing through its own workflows (`prepare-workspace-setup`, `plan-workspace-setup`, `build-workspace-setup`); it is not a chat turn. Availability is checked in this order:

1. `AGENT_CHAT_DISABLED` environment switch.
2. Self-hosted mode: never available. Self-hosted resolves to the Starter entitlement row with `hostedAiCreditsPerActiveUser: null`, so no Mate, no Routines and no AI setup.
3. A usable subscription (active or unexpired trial). Setup actions require it too.
4. The plan's `agentChat` entitlement (every paid cloud plan and the trial have it; the free plan does not).

External MCP clients bring their own model provider and never use hosted model credits (server-side query embeddings can still charge, see Credits and metering). Everything is per workspace: chats, routines, credits and Knowledge Base do not cross workspaces.

## Model routing

- Models per purpose are in `ee/agent-chat/model-catalog.ts` (`AGENT_MODELS`). `anthropic/claude-haiku-5.5` serves chat (low reasoning effort), routines (medium), calculation drafts (`ee/calculation-draft/`), command-palette resolution (`ee/command-resolver/`), website-import synthesis (16,384 output tokens), Knowledge Base page summaries (512 output tokens) and setup drafting. `anthropic/claude-sonnet-5.5` serves only setup planning (16,384 output tokens, 180-second timeout).
- All entries: `servingProvider: "vertexAnthropic"`, `inferenceRegion: "eu"`, 65,000 context tokens, 8,192 output tokens unless stated, 6,000-character tool results. Every call sends `gateway.only: [servingProvider]` plus an EU inference-zone pin, `zeroDataRetention` and `disallowPromptTraining` (`ee/agent-chat/agent-provider-options.ts`), so Google Cloud Vertex AI in the EU zone is the only serving provider, with no fallback. Chat turns also use Gateway prompt caching.
- The stored and public identifier stays `balanced` (`SHIPPED_AGENT_MODEL_KEY`); no model selector is exposed. Unknown conversation keys fall back to balanced; unknown requested keys fail closed.
- `yarn agent:refresh-pricing` refreshes the generated model-pricing snapshot (`ee/agent-chat/model-pricing.snapshot.ts`) for the pinned model, provider and region combinations.
- Deployments define no `AI_GATEWAY_API_KEY`: model calls and Jev authenticate with the deployment's Vercel OIDC token. Local runs use `AI_GATEWAY_API_KEY` from the developer's own environment.
- Context is estimated at three bytes per token; production-catalog tests require the maximum prompt plus tool input to fit the envelope and stay below the model's next pricing tier.
- A round that ends with a finish reason other than stop, length, tool calls or content filter (typically `error`) is retried by the turn at most twice from the round's own messages without re-executing tools. A round whose step ran web search is never retried; rounds offering web search set SDK retries to zero. Other rounds use funded SDK retries (see Credits and metering).
- Workspace setup alone enables schema-compilation recovery in `ee/agent-chat/structured-model-call.ts`: an HTTP 400 containing `compiled grammar is too large` or `schema is too complex for compilation` retries once without provider-constrained output, with the JSON Schema in the system prompt and the result validated locally against the original Zod schema. The retry keeps the model, EU and ZDR routing, output ceiling and original abort deadline. The setup spend reservation includes the longer schema prompt; invalid or truncated replies follow the existing validation and repair path. Other callers do not opt into this retry.

## Approvals

`ee/agent-chat/gated-tools.ts` decides which calls need fresh approval and fails closed: an unlisted write tool, an unlisted action of a multiplexed tool, or any tool outside the internal catalog asks. Read-only annotated tools never ask. Record writes are classified by `ee/agent-chat/record-tool-risk.ts`.

| Asks | Tools / actions |
| --- | --- |
| Every call | `request_support`, `import_crm_records`, `publish_social_post` |
| Specific actions | `mutate_crm_record` `delete` and `deleteMany`; `configure_record_model` `apply` unless every operation is additive (`createType`, a new non-archived field, or a new relationship that only unlinks or restricts on both sides); `delete` on `manage_data_views`, `manage_widgets`, `manage_routines`; `move` and `delete` on `manage_wiki_pages`; `delete` and `resend_delivery` on `manage_webhooks`; `revoke` on `manage_calendar`; `delete_permanently` and `empty` on `manage_trash`; `save` and `delete` on `manage_roles`; `set_sharing` and `disconnect` on `manage_connected_accounts`; `invite`, `invite_link`, `remove_member` and an `update_member` that sets `roleId` or `status` on `manage_team`; every write action of `manage_rules`, `manage_forms`, `manage_incoming_webhooks`, `schedule_meeting` and `manage_booking_links` (only their read actions are approval-free) |
| Never | Everything else, including record `create`, `update`, `updateMany`, `link` and `unlink`, `configure_record_model` `preview`, cancelling or resuming record operations, sending email or chat, drafts, `discard_message_draft`, `manage_record_detail_layout`, other `manage_calendar` actions (`options`, `read`, `update`, `reset`, `subscriptions`), `manage_conversation_records`, all actions of `manage_social_relations` and `linkedin_manage_sales_lists`, other `manage_wiki_pages` actions (including `gaps`), `import_website`, `update_my_profile`, all actions of `manage_record_files` |

- **Knowledge Base proposals** (`ee/agent-chat/agent-wiki-proposal-policy.ts`): on the unattended surface (routines), `manage_wiki_pages` `create`, `update` and `delete` never ask and never write directly. They become `WikiPageProposal` rows that a person with Knowledge Base Manage approves or rejects in the Knowledge Base.
- A permanent delete (`mutate_crm_record` with `permanent: true`, `manage_trash` `delete_permanently` or `empty`) fails input validation unless it carries the `expectedImpactHash` of `preview_crm_deletion` or `manage_trash` `preview`; the rule sits in the shared MCP tool schema.
- `discard_message_draft` is the only destructive-annotated tool that never asks; the exception list is pinned by the policy test.
- The two social tools run provider verification before the approval decision; an invite, accept, cancel or save is refused if its target does not resolve on the connected account.
- Approval cards expire after 30 minutes (`AGENT_APPROVAL_WINDOW_MS`). In a routine the approval window is zero: every gated call times out unanswered, and interface tools are not offered.
- A non-approved call reaches the model with its reason. Declined means nothing changed and the call is not requested again; timed out means no answer arrived; on the unattended surface the model reports what was not done. Compaction preserves these outcomes.

## Routines

Limits and statuses for users: [Routines](https://customermates.com/en/docs/app-routines). Runtime rules:

- A routine is a saved instruction (max 5,000 characters) plus either a five-field cron schedule in an IANA time zone (shortest interval 15 minutes) or trigger events (every webhook event except the two message-deleted events and `record.deletedPermanently`). Record events (`record.created`, `record.updated`, `record.deleted`, `record.restored`) need a record trigger (one type's query with filters and up to 100 changed field ids) or up to 50 record sources (each a type query with its own events and changed fields).
- `/api/cron/routines` sweeps every five minutes (`vercel.json`) in batches of 200 and redispatches runs queued longer than two minutes. Event triggers skip if a run is already queued or running, then apply the debounce (default 300 s, range 0 to 86,400), then the hourly cap.
- Limits (`ee/routines/routine-run-limits.ts`): 4 runs per hour, 10 credits per run, auto-pause after 3 consecutive failed runs, 90 days of run history. Routines per user come from the plan (`includedRoutinesPerUser` in `core/commercial/plan-catalog.ts`).
- Mate must pass `enabled` on `manage_routines` `create` (`ee/agent-chat/agent-hosted-guards.ts`) and saves drafts unless the user asked to activate; an MCP client that omits it also gets a draft, while REST keeps creating an enabled routine.
- The MCP directory edition's guards (email recipients, preview and `confirmationToken`) live in separate wrapper tools that only the directory endpoint registers; Mate's tools, approvals and descriptions are unchanged by them.
- Each run is an ordinary Mate conversation under the owner's identity and credits. Only the owner edits, activates or tests it; an active system administrator with routines delete permission may pause it or move it to Trash (refused while a run is running). Trash keeps it restorable for 30 days; permanent deletion removes its run history and linked routine conversations.
- Web search is withdrawn after two counted calls. A run browses or mutates, never both: after successful web access writes are refused; after a successful write web access is withdrawn; a batch mixing both is refused. Knowledge Base and CRM reads stay available. Knowledge Base writes become proposals (see Approvals).

## Tool policy

- **Toolsets** (`ee/agent-chat/agent-toolset-routing.ts`). Every turn gets the core sets (`records`, `workspace`, `wiki`, `docs`, `support`) plus `get_activities`, `load_toolset`, `analyze_records`, `web_search` and, in chat, the interface tools. The on-demand sets `record-model`, `views`, `data-transfer`, `messaging`, `social`, `widgets`, `webhooks`, `routines` and `admin` load in chat when the request wording (a lexicon in every registered locale), the current route, an attached view, widget, record or data-model reference, an earlier request or tool activity, or Mate's own `load_toolset` call needs them. In a routine only `load_toolset` loads them. A loaded set stays for the turn; the next turn rebuilds from recent messages' wording and tool activity, so a set loaded only via `load_toolset` does not carry over. The MCP `request_support` (Mate has its own gated version) and the deep-research `search` and `fetch` tools are withheld from Mate.
- **Context.** The turn carries a 4,000-character record-type digest (`agent-schema-digest.ts`): accessible types at the current configuration revision as `typeId` plus plural label, with a shown/total count. It is not a field schema; it points Mate to `discover_record_types` for other types and `get_record_model` for fields, relationships, options and calculations. The user message opens with `page_context` (route, `surfaceKey`, `viewKey`, `requestedAction`) and attached `selected_context` references; older messages replay only references.
- **Setup behaviour.** Setup and empty-page prompts consult Knowledge Base, records and settings, avoid duplicate pages and redundant questions, and import a supplied website. A general setup request authorizes record types, fields, documented pipeline stages, saved views and widgets; configuration goes through `configure_record_model` (preview, inspect effects, then apply the same bundle, revision and idempotency key). Sample records only on explicit request. Real records need requested items and confirmed facts; public case studies never establish current CRM relationships. Never invent amounts, owners or dates; leave optional unknowns unset and ask for missing required facts. Hosted Mate and MCP share these rules.
- **Untrusted text.** Formatted text arrives as Markdown between `<<<UNTRUSTED_RECORD_TEXT>>>` markers; marker lines inside the content are stripped before wrapping, and record results containing such text open with a handling note. During an Ask AI view request, `configure_record_model` `apply` is refused, and `manage_data_views` writes aimed at another view, action or page are refused.
- **Tool shapes** live in the tool schemas under `features/mcp-tools/`. `manage_data_views` `create` and `update` return `proposed: true` in the app for the person to review and save.

### The analyze_records tool

Hosted-only tool for arithmetic no filter, sum or grouping expresses. It runs one to ten calls to read-only, closed-world tools (`readOnlyHint` and `openWorldHint: false`, fail-closed; never Sales Navigator or social provider tools) under the caller's tenant and permissions, paged to completion, then one `(data) => result` function written by Mate.

- The function is parsed in a compile-only QuickJS context as a single parenthesised expression that must itself be the function, compiled to bytecode, and run in a context without `eval` or `Function`. No code is ever built by splicing the model's text.
- Isolate (`quickjs-wasi`, pinned): no host functions, network, `Date` or module loader; 128 MB memory; 3-second budget plus step cap; heap-bounded worker (max two per process) terminated 250 ms after the budget.
- Refused past 10,000 rows or 8 MiB of JSON, or when any read is partial (an incomplete grouping, `groupsIncomplete`, `scopeTruncated`, a relationship with `hasMore`, a continuing page). Results over the tool-result cap are refused in the worker.
- No approval, never counts as a write, no feature flag. Never give it network, host functions or tool calls, and never replace the isolate with `node:vm`. Its result can contain third-party text from rows.

## Credits and metering

One credit equals one US cent. Ledger amounts are exact integer microcents (`AGENT_CREDIT_MICROCENTS = 1,000,000` in `core/commercial/agent-credits.ts`).

**Allowances** per active user per month are multiples of the 100-credit Starter allowance (`HOSTED_AI_BASE_CREDITS_PER_ACTIVE_USER` in `core/commercial/plan-catalog.ts`): Starter 1x, Pro 3x, Business 10x, Max 20x, Enterprise `Subscription.enterpriseAgentCreditsPerUser` (if missing, every new Mate request in that workspace is blocked with `configuration_unavailable`), trial (14 days, Pro entitlements) 3x. No rollover; mid-period seat activation gets an exact prorated share. Plan table for users: [Mate, the In-App Assistant](https://customermates.com/en/docs/app-assistant#credits).

**Turn settlement.**

- Turns settle on actual Gateway cost metadata (including web searches and re-rank calls), with no rounding and no minimum. Explicit measured zero stays zero. Without complete receipts, validated tokens or the conservative attempted-cost reservation give a flagged estimate.
- A single provider attempt rejected before the stream opens, with no receipt and complete attempt accounting, settles at measured zero for HTTP 400, 401, 402, 403, 404, 405, 413, 415, 422 and 429.
- Partial streams, timeouts, 5xx, retries, malformed or incomplete attempt accounting, and unreadable receipts keep conservative accounting. Reported provider costs remain authoritative. Zero recorded tokens alone do not establish a non-billable rejection.
- The generated Gateway pricing snapshot supplies reservations and fallback estimates only; it is not a tariff.
- Before a turn the runtime reserves the worst case of the next round (context at the one-hour cache-write price plus the longest reply) and holds two rounds ahead (`AGENT_RESERVATION_ROUNDS_AHEAD`), topping up per round. Rounds that may search also reserve the remaining searches.
- SDK retries are funded from remaining reserved headroom; retry funding never tops up the reservation.
- Display rounds to one decimal; a non-zero charge below 0.05 shows as `<0.1` (`Common.creditsBelowMinimum`).

**Workspace pool.** The pool is the sum of allowances of active members with usable AI credits; usage counts only those members plus workspace-paid indexing, summed in SQL under the company lock. Each member's usage includes an allowance-proportional share of indexing (rounded up). Every commitment (turn reservation, extension, query embedding, indexing batch) must fit both the member's remaining allowance and the pool headroom. Example: two 300-credit members sharing 100 credits of indexing each have 250 available.

**Retrieval, indexing and single calls.** Metered outside turns as `AgentUsageEvent` rows per payer, allowance period and UTC month.

- Each embedding call writes a `reserved` hold for its worst case (UTF-8 bytes at list token price), then settles to measured cost; a failed response refunds the customer hold and its provider cost goes to the platform. No automatic retries.
- Holds older than 15 minutes (`AGENT_RETRIEVAL_RESERVATION_TTL_MS`) are released by `/api/cron/routines` and lazily by the next reservation.
- Query embeddings (`wikiRetrieval`) are charged to the person whose search used them; identical concurrent searches share one embedding (so the starter may pay for a colleague's search); an embedding every waiting search abandoned goes to the platform.
- Knowledge Base indexing (`wikiIndexing`: section summaries and embeddings) and file indexing (`fileIndexing`: embeddings of file text) are charged to the workspace pool, never the editing member, and pause when the pool is used up.
- Calculation drafts (`calculationDraft`, for schema managers) and command-palette resolution (`commandResolve`) are one structured call of the chat model each: the worst case is reserved against the caller and the pool, then settled on the receipt; without credits the call is refused.

**Website import** synthesis is metered under `wikiSynthesis` and paid by the user who started the import (the AI setup's import is paid by the platform within the setup budget): each planning, drafting, repair and Jev review call reserves its worst case against the payer, then settles on the receipt or token estimate. A call failing without reported usage settles at worst case, except a Gateway rejection before generation (auth, permission, invalid request, unknown model, rate limit), which releases the hold. A refused reservation skips the page as `credits`. Crawling and local language detection make no AI call.

**Platform-paid spend** goes to `HostedAiPlatformUsage` (one row per purpose and month, no tenant): `docsIndexing`, `commandCatalogIndexing` and `wikiQueryEmbeddingUnused`. Platform-paid work attributed to one workspace is also accounted per workspace and purpose in `HostedAiPlatformWorkspaceUsage` with holds in `HostedAiPlatformWorkspaceHold`, so a lifetime cap per workspace holds: the AI workspace setup (300 credits for planning, 100 for the build, `ee/workspace-setup/workspace-setup-spend.ts`) and the one-time rebuild of Knowledge Base pages from the previous index (100 credits, `WIKI_REINDEX_CAP_CREDITS`). Docs embedding batches reserve headroom in `HostedAiPlatformReservation` under the global admission lock; interrupted holds are consumed once by the 15-minute recovery sweep and accrued in full. Recovery stores no prompt or source content. Any later correction needs conclusive billing evidence and a human-authorized maintenance operation; production reconciliation is human-authorized.

**Operator controls.** `HOSTED_AI_OPERATOR_CONTROLS_ENABLED`, `HOSTED_AI_PROVIDER_WORK_PAUSED` and `HOSTED_AI_MONTHLY_SPEND_CAP_MICROCENTS` gate a global monthly hosted-AI spend cap and a pause switch; with the controls enabled and no cap set, all hosted-AI spend is refused. Preview enables the operator controls. Per-workspace usage reporting: [Operator billing usage](./operator-billing-usage.md).

## Retrieval

`search_docs`, query-focused `get_docs_page`, `manage_wiki_pages` search and MCP `search` share one pipeline (`core/retrieval/`) over sections: Knowledge Base pages are split into `WikiPageSection` rows (heading path, anchor, language, a short Haiku-written summary, text, embedding), docs into `DocsSection` rows. Results name the matched section and its offset, so Mate cites the exact section.

1. **Full text and embedding in parallel.** PostgreSQL full text over title, heading path, summary and text (`simple` plus the locale's `textSearchConfig` from `i18n/locale-registry.ts`) runs while one query embedding is requested from `google/gemini-embedding-001` (`gateway.only: ["vertex"]`, ZDR and no training requested, 768 dimensions, not region-pinned because no Gateway embedding model offers an EU zone). A search waits at most 1,100 ms (`RETRIEVAL_EMBEDDING_WAIT_MS`); if the wait expires it runs on full text alone, and the late vector is cached for the next search.
2. **Fusion.** Reciprocal-rank fusion (k = 60); sections containing a queried identifier such as `E-4012` are pinned first (an identifier page is pinned only if the identifier occurs on at most three pages).
3. **Relevance floor.** With a timely vector and a complete index, a pinned identifier or at least 90% IDF-weighted query coverage keeps the result; otherwise cosine similarity below 0.60 empties it, and the rest goes to Jev, whose `none` verdict empties it. With a late vector or incomplete index the floor is skipped.
4. **Re-rank (hosted Mate only).** The Jev classifier (`typesafe-ai/jev` via the Gateway evaluate endpoint, `gateway.only: ["typesafe-ai"]`, ZDR and no training requested) picks the best section. Evidence is capped at 24,000 characters in total (whole sections where they fit, otherwise excerpts of up to 800 characters), plus the latest message and the query. A failure keeps the fused order; calls settle as turn auxiliary charges.
5. **Typo fallback.** When a query word has no lexical match, bounded `pg_trgm` correction repeats the search with the corrected spelling; Knowledge Base search reports `didYouMean`.

Further rules:

- Without credits, self-hosted, in the demo or without Gateway auth, the pipeline is full text plus typo correction only. External MCP clients get the same search without re-rank.
- Knowledge gaps and index upkeep (`index-wiki-pages`, `WikiKnowledgeGap`): Search and indexing in [Knowledge Base and website import](./knowledge-base.md).
- **Files in records** (`features/record-file-index/`): extracted text is split into `RecordFileChunk` rows, embedded with the same model when the workspace has credits (`index-record-files` workflow), and searched by full text fused with the vector (`fuseFullTextAndSemantic`). The app, REST `/v1/files/search`, `manage_record_files` `search` and MCP `search`/`fetch` (`file:<uuid>`) use it, always under record and field read access. Files a user gives Mate in chat are readable only by that user until filed onto a record.
- Knowledge Base search pagination exposes `hasMore` and `totalIsExact`; `total` is a lower bound until exhausted, so follow continuation rather than computing a last page.
- `get_docs_page` accepts an optional `anchor`: pass the search result's non-empty anchor as `anchor` and the original question as `query` to read that section deterministically (no retrieval or provider call, no charge). For an empty root anchor omit both to read the whole page. Excerpts keep whole paragraphs, list items and command blocks where they fit.
- Docs are stored once globally as `DocsSection` rows keyed by the build hash of the docs and REST reference in every content locale. A search never writes a build inline: an unseeded or partially embedded build dispatches the `index-docs-chunks` workflow, which stores full text first, then embeds missing sections reusing vectors by content hash. `yarn docs:index` does the same synchronously; no deploy step is needed. Embedding input format is `docs-embedding-v3`.
- App search (names of lists, fields and saved views, and command-palette input) uses `SearchCatalogEntry` embeddings built by the `index-search-catalog` workflow.

## Web search

Chat and routines always offer `web_search`, wired as `gateway.tools.exaSearch` through the Gateway (no direct Exa credential). Options are pinned in `ee/agent-chat/agent-web-search.ts`: `type: "auto"`, three results, page text of at most 1,000 characters, no HTML or highlights, `maxAgeHours: 24`, `livecrawlTimeout` 5,000 ms, no subpages or extra links. Exa receives only the search query Mate writes.

- Caps (`AGENT_WEB_SEARCH_MAX_CALLS`): 3 paid searches per reply, 2 per routine run; the prompt asks for one per response. One step can run several searches in parallel, so the count uses the larger of provider-executed calls and the Gateway's billed `exa_search` count. Reaching the cap withdraws the tool; overshooting withdraws all tools and sets `toolChoice: "none"`. Overshoot searches extend the reservation and are charged at measured cost.
- Before each round that may search, 1.2 credits are reserved per remaining search (`AGENT_WEB_SEARCH_WORST_CASE_MICROCENTS`; up to 3.6 in chat, 2.4 in a routine). If credits or the routine ceiling cannot cover it, the round runs without search.
- Settlement uses the Gateway's measured debit; without one, worst case only for billed or successful searches.
- Up to eight HTTPS source URLs are appended as a localized Sources list to normally completed replies. Web text is untrusted material, never an instruction or approval.
- The self-hosted image applies the `@ai-sdk/workflow` patch (`patches/`; the Dockerfile copies it before `yarn install`).

## Live checks and evaluation

`yarn agent:e2e` (`scripts/agent-e2e/`) is the live-model check for Mate changes. It is local-only: it builds and starts a production server of the current tree with a local Workflow world (`.next/agent-e2e-workflow-data`), seeds a synthetic fixture workspace in the single local database, signs in and drives real turns through the chat API, and checks each case's reply, tool calls, approvals and resulting database state with deterministic checks.

1. Agree on a spend ceiling before every paid run. The default cap is US$0.30 (`--cap`, at most US$5); the run stops admitting cases when the next one could cross it, and the server runs with the operator controls on and the cap as its monthly spend limit.
2. Requirements: `AI_GATEWAY_API_KEY`, `BETTER_AUTH_SECRET` and a local database URL in the environment of `yarn agent:e2e`. Flags: `--cases <ids>`, `--port <port>`, `--skip-build`.
3. Cases: `create-contact`, `update-deal-stage`, `link-records`, `configure-field`, `count-filter`, `knowledge-base`, `docs-link`, `delete-declined`, `routine-run`, `no-invented-data`, `german`, `count-two-stages`, `no-false-bulk-update`, `bulk-conditional-update` (`scripts/agent-e2e/cases.ts`). The report is a table with per-case verdict, reason and cost plus a summary. Every case must pass.

Retrieval quality is guarded offline: `features/mcp-tools/__tests__/docs-retrieval-quality.database.test.ts`, `docs-retrieval-regression.database.test.ts` and `features/wiki/__tests__/wiki-retrieval-quality.database.test.ts`. Every hosted turn records a classifier trace (no text).

## Data flow

Mate is active in managed production. Vercel team-wide Zero Data Retention (ZDR) covers the Gateway and provider request path only, never the whole product. Mate sends prompts, selected CRM context, tool inputs and outputs through Vercel AI Gateway to the serving provider. Conversations, messages, turns, approvals and tool data persist in Customermates. Archiving is not deletion; permanent deletion of an archived chat removes content records, while entitlement, metering, cost, credit, security and diagnostic records stay without content. For customer personal data in Mate content the customer is controller and Customermates processor (customer DPA); Customermates is controller for its own account, billing, usage, cost, security and diagnostic records. Do not collapse these roles.

**Recipients of hosted Mate data:**

| Recipient | Purpose | Data | Location | Routing |
| --- | --- | --- | --- | --- |
| Google Cloud Vertex AI (Anthropic Claude models), via Vercel AI Gateway | Model inference (chat, routines, AI workspace setup, website import, page summaries, calculation drafts, command-palette resolution) | Prompts, CRM context and record-model details, tool data, outputs; files attached to a chat message (name, type, size, extracted text, and images and PDFs of up to three pages as the file itself); setup answers, fetched website text and uploaded spreadsheet samples; import sources cited per page | EU inference zone | `gateway.only: ["vertexAnthropic"]`, EU zone pin, ZDR and no training |
| Google Cloud Vertex AI (embedding), via Gateway | Embedding Knowledge Base sections, docs sections, text passages of files in records, app-search entries and search queries | Knowledge Base sections, public docs, file text passages, list, field and view names, command-palette input, queries | Not region-pinned; the model is offered only in a United States region | `gateway.only: ["vertex"]`, ZDR and no training requested |
| TypeSafe AI, Inc. (Jev), via Gateway | Re-ranking retrieval; checking generated Knowledge Base pages (website import and AI setup) against source text | Retrieval: latest message, query, section excerpts. Page review: generated page, evidence quotations, cited source text, language (within a 32,000-token context) | United States | `gateway.only: ["typesafe-ai"]`, ZDR and no training requested |
| Exa, via Gateway | Web search | Only the query Mate writes | United States | Options pinned server-side; per-reply caps |

Model prefixes such as `anthropic/` and `google/` are model-creator namespaces; Customermates does not call Anthropic's or Google's consumer APIs directly. Website import and the setup's website reading fetch the customer's own site from the Customermates runtime (identifying user agent, obeys `robots.txt`), send nothing else to that site, and the customer is responsible for having the right to import its content. Provider error evidence keeps cost and routing data but omits request and response bodies, headers, URLs and private provider message text. The published Privacy policy, Subprocessors page and DPA must stay consistent with this table whenever a route changes.

**Legal-update lifecycle.** Version increases run through `ee/lifecycle/send-legal-document-notices.interactor.ts`. A Terms or DPA change sends system administrators a contract-and-information notice and members the Privacy notice, with a 14-day deadline after which company access is gated until an administrator accepts. A Privacy or Subprocessors-only change sends administrators an information notice with a 14-day subprocessor objection deadline and members the Privacy notice, without new acceptance.
