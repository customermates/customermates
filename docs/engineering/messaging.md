# Messaging and Unipile

Enterprise messaging connects Gmail, Outlook, IMAP, WhatsApp, LinkedIn (Classic, Sales Navigator, Recruiter), Instagram, Telegram and Facebook Messenger (provider `facebook`, since PR #328 on 2026-11-18) through Unipile. The code lives in the publicly visible but separately licensed `ee/messaging/` tree. Exact plan limits are in `core/commercial/plan-catalog.ts`; channel setup for users: [User Profile Settings](https://customermates.com/en/docs/app-profile).

## Pipeline

```text
provider event or backfill
  -> normalize
  -> persist raw failure evidence when needed
  -> ingest message and thread state
  -> resolve participants against record identities
  -> expose inbox, activities, send and draft operations
```

- `MessagingService` (`ee/messaging/messaging.service.ts`) wraps the Unipile API and maps its failures.
- `PrismaMessagingRepo` (`ee/messaging/persistence/prisma-messaging.repository.ts`) owns ingestion and mapping state, inbox thread and message reads, drafts and their sends, review drafts, attachment metadata and folder moves.
- `workflows/backfill-connected-account.ts` orchestrates durable backfill.
- Unipile calls the webhook route `POST /api/webhooks/unipile/v2` (HMAC-signed with `UNIPILE_WEBHOOK_SECRET`, five-minute clock skew); the API key is `UNIPILE_API_KEY`.

## Identity, tenancy and access

- A thread belongs to one connected account. Participants resolve to records through normalized identities (`RecordIdentity`) held in a list's channels field, read through `RecordIdentityReader`; one identity may be associated with records of several lists. There is no separate thread-contact ownership record. Email providers share one email identity class for read matching; send lookup is provider-specific. WhatsApp identifiers are canonical E.164.
- Connected accounts are workspace-scoped and user-owned; a user's accounts in one workspace are not visible in another. Product permissions and repository tenant guards are the authority.
- "One inbox" means one list of the conversations the signed-in user may access: their own accounts, accounts shared under plan and owner controls, and individually shared threads. Whole-account sharing is Business and above (`sharedAccounts`). Pro allows the owner's own accounts plus individually shared threads. Starter and self-hosted have no connected messaging account entitlement (`core/commercial/plan-catalog.ts`).
- Identity association is not pipeline linkage: participants map to the records that hold their identities, but a thread is attached to any other record (for example a deal) only through an explicit conversation link (`MessagingThreadRecordLink`). A relationship's message switches (`messagesOnSource`, `messagesOnTarget`) show the messages of directly linked records on a record's timeline. Product copy must not claim that every conversation is logged automatically to a contact, account or deal.

## What each provider supports

| Provider | Supported in product | Never claim |
| --- | --- | --- |
| WhatsApp | Hosted connect; backfill and ingest of individual and group chats; read and reply; start a chat from an E.164 number; drafts on existing threads; provider-supported attachments; unread/open/closed/spam state in Customermates; contact association by phone | Broadcast/newsletter chats (excluded), templates, campaigns, sequences, chatbots, bulk sending, official WhatsApp Business/Cloud API positioning, guaranteed delivery or retention, provider-side state sync, automatic deal/organization linkage |
| Instagram | Generic chat connect, ingest, send/reply, draft, state, contact association | Comments, story replies, automation, assignment, specific account types |
| Telegram | Same generic chat paths | Bots, ticketing, automation, shared-support semantics |
| Facebook Messenger | Hosted connect (Unipile v2 provider `facebook`, products `messaging` and `page`); backfill of personal Messenger chats plus every activated Facebook Page inbox (`PAGE_<id>_INBOX`, Page chats are not in the account-wide chat list); read, reply, drafts, state, contact association by Facebook profile link; the account stays usable while one Page product is down (status `partial` or `degraded`) | Comments, ads, Page publishing, bots, automation, guaranteed history (encrypted history can be withheld by Meta). Not yet tested with a real Facebook account: chat ids between API and webhooks and Page inbox replies are confirmed only against Unipile's documentation |
| LinkedIn | Classic, Sales Navigator, Recruiter, chat and InMail surfaces | Official CRM Sync, automatic enrichment, scraping, bulk import or outreach |
| Gmail, Outlook, IMAP | Send/reply/drafts and configured folder access in the inbox | Gmail/Outlook add-in, contact sync, calendar writes |

The commercial plan catalog and subscription entitlement service govern limits.

## Draft review deck

The Inbox top bar shows **Review drafts** with the number of saved drafts the signed-in user may send (own channels and channels shared with them; a draft already handed to the provider is left out until edited). It opens them one card at a time with the last two messages: swipe right or Cmd/Ctrl+Enter sends, swipe left or ← keeps it for later, E edits, Discard deletes. Sending goes through the normal draft send path (`sendSavedDraft`), so each draft version is sent at most once. `?review=drafts` on the Inbox URL opens the deck directly, so an integration can point its user at the drafts it prepared. Code: `app/[locale]/(protected)/w/[workspace]/inbox/components/draft-review-*`, `ee/messaging/outbound/list-review-drafts.*`. Since PR #328 on 2026-11-18.

## Publishing posts

`publish_social_post` (MCP and Mate) publishes a post from a connected LinkedIn or Instagram account through Unipile: text (up to 3,000 characters), up to 10 attachments from CRM files the caller can read (several images as a carousel, or one video or document; 25 MB in total; Instagram needs at least one image or video), LinkedIn visibility `anyone` or `relations_only`, and an optional first comment (up to 1,250 characters) posted right after. Account ownership and status checks match `send_chat_message`. A failed first comment leaves the post published and returns the reason. With an `idempotencyKey` (UUID) a repeated call returns the first result instead of posting again. Mate asks before every call; MCP clients get the user's confirmation themselves.

## Ingestion guarantees

- Never silently drop a provider message: persist valid empty shells as hidden; dead-letter unprocessable input with non-secret evidence.
- Ingestion and raw webhook persistence are idempotent.
- A thread's latest-message pointer advances by original message time.
- Ingest runs outside the per-company transaction lock.
- Expected provider failures recover through webhook, refresh, resync or workflow retry, never repeated in-request retries.

## Webhooks and backfill

- **Backfill time is not message freshness.** `connectedAccount.lastSyncedAt` records when a backfill claim was last released as complete, which a finished historical backfill and every inbox refresh do (a refresh releases its claim as complete even when it stopped on a rate limit); new-message webhooks do not advance it (`ee/messaging/persistence/prisma-connected-account.repository.ts`, `releaseBackfillClaimUnscoped`). An old value alone proves neither stale current messages nor complete coverage. To assess a reply or send, re-read the current full native thread and account state, including newer actual messages and reconnect or ingestion errors. Investigate a specific missing body, missing history or provider failure where present, rather than inferring a gap from the backfill date alone.
- **A new email is stored and announced with its body.** An `email.new` webhook without a body (headers and snippet only) reads the full email from Unipile before it is stored, so `messaging.email.received` and the rules and routines it starts never see a preview-only email; a stored email never gains its body from a later delivery. A brief Unipile failure (429, 5xx, timeout) defers the webhook to the reprocess cron with nothing stored; an email the provider no longer has is stored from the webhook copy (`ee/messaging/webhooks/email/process-email-new-webhook.interactor.ts`).
- The DI handler registry is authoritative for webhook events; `tests/conventions/unipile-webhook-registry-coverage.test.ts` fails on unknown or unrouted events.
- Persist the raw event before dispatch, then read defensively through the registered handler; payload nesting varies by event.
- Backfill waits for provider readiness, drains each source with its pagination contract and keeps workflow cursors. An intentional provider exclusion may be skipped; an unprocessable record is a dead letter.
- Deferred webhook events are reprocessed by the cron `/api/cron/reprocess-webhook-events` (every five minutes; see Cron in the [architecture page](./architecture.md)).

## Provider transport rules

- Optional-body POSTs still send `{}`; an undefined body can drop the content type and cause a `400`.
- After a cursor is returned, later pages send only cursor and limit. LinkedIn uses cursors; WhatsApp, Telegram and Instagram use offsets.
- Rate limits are short-window and daily. A `429` and its retry delay are workflow evidence; recover through backfill, resync, refresh or webhook, never by retrying in the request.
- Unipile (v1 and v2, OpenAPI 2.61.0 checked 2026-10-23) cannot create, rename or delete Sales Navigator lists or saved searches; lead and account lists can only be listed, browsed and saved into. A human creates the lists in Sales Navigator, and the undocumented LinkedIn pass-through is too fragile to rely on.

## Failure semantics

Each provider failure maps to one error code, and that code alone decides what users and integrations are told.

- **Retry helps:** rate limit (with provider wait when known) and Unipile or provider outage on reads and folder moves. Only these carry `retryable: true` (server-action result and MCP `_meta.failure`) and only these show Retry on a failed inbox send. A failed move may still have moved something; reread before deciding.
- **Outcome unknown, never resend blindly:** send timeout, provider 5xx or proxy timeout, unreadable success, or accepted but not recorded locally. The message says it may already be out; no Retry is offered. In the inbox the text of a chat message goes back into its empty field only when it is certain that nothing went out (`providerSendOutcome` in `ee/messaging/draft-send.ts`, `wasNotSent` in the composer store); after an unknown outcome it stays with the failed message, because it would invite a second sending.
- **Each draft revision is sent at most once:** sending a saved draft claims that revision in a `MessagingDraftSend` record (ids, state and content hashes, never the content), so a repeated or concurrent send of the same revision sends nothing and returns the recorded message with `repeated: true`. Send endpoints answer `202` with a receipt only while the sent message is not recorded yet. A stale `draftRevision` or changed recipients answer `409` with `draftChanged` or `draftRecipientsChanged`. After an unconfirmed send the draft is not sent again until it is edited; for email, once the sent copy arrives from the mailbox, the draft counts as sent and leaves the inbox. Records are deleted 30 days after their last change once the draft is gone (`ee/messaging/draft-send.ts`).
- **Repeating won't help:** provider rejection, restricted account, disconnected account. A locally known credentials or permissions problem is reported before any provider call, telling the caller the channel owner must reconnect under Channels. Unclassified errors are reported as application errors without claiming anyone was notified.
- **Success is acceptance:** a send result means the provider accepted it, not that it was delivered.
- **Batches:** Refresh reports the caller's channels needing reconnection and channels that could not refresh. A folder move reports moved, skipped and failed counts plus stop reason; it returns a plain failure when the first message fails.

REST errors are localized plain strings; provider-routed operations return 409 for rejected, restricted or disconnected channels. Server-rendered catalog messages use plain placeholders only; ICU `select`/`plural` belongs in client-formatted messages.

## Connected-account lifecycle

Each provider connection creates a distinct Unipile account; Unipile neither deduplicates nor pauses accounts. One Unipile account may be bound in several workspaces (one `ConnectedAccount` per workspace, unique on `companyId` and `unipileAccountId`); its webhooks are processed for every bound workspace, and removing one binding deletes the Unipile account only when no other live binding remains (`delete-connected-account.interactor.ts`). Every account has one owner, and removal is the only way to stop its provider cost. LinkedIn variants must be requested at connection time and persisted from the normalized account result. Leaving or being removed from a workspace, an expired trial and an inactive owner remove the owner's connected accounts (lifecycle cron). Any change to account removal, limits or billing needs product and commercial review together.

The daily lifecycle cron deletes every Unipile account of the application that is older than 24 hours and not referenced by a local `ConnectedAccount`, so never run the cron or a production-mode server against a fresh local database while the development application's fixture accounts are unbound. Bind the fixtures first (a signed `account.add` through the product's own webhook handler) or refuse Unipile DELETE calls, and never remove those `ConnectedAccount` rows through the product UI or API, which deletes the provider account; destroy the database instead.

## Attachments and display

A send with attachments uploads them as multipart, whatever their size; downloads go through an authenticated application proxy (`/api/messaging/attachments/<messageId>/<attachmentId>`). Render media by MIME type, not the provider's broad category. Thread titles and representative participants are provider- and group-aware.

## Inbox reconciliation

- A visible inbox rereads persisted list and conversation state every ten seconds and on focus, without triggering provider backfill. Hidden tabs pause polling.
- Folder moves show progress in the folder picker (not the global loading overlay), suppress duplicate moves for the same conversation, and reconcile list and transcript after complete or partial results.
- The sidebar badge counts unread conversations (not messages, not the saved view's filter) using the inbox list's access, activity and selected-folder rules. Folder configuration, completed moves and read-state changes refresh it; outside the inbox the visible sidebar refreshes it every ten seconds and on focus. Older count responses never overwrite newer ones.
- Messages outside the account's selected folders disappear from the transcript; an email conversation with no visible messages leaves the list and closes if there is no unsaved reply.
- Background reads never overwrite optimistic sends, unsaved replies, completed thread or participant mutations, in-flight sharing or older-message loads, and responses from an earlier selection never replace the current conversation. Completed list mutations use the shared store mutation method.

## Data handling rule

Never put provider tokens, customer message bodies, webhook samples with personal data or incident payloads in documentation, a repository or an issue. Link the error report's event id or fingerprint and use the product's local fixtures for reproducible tests.

Stored provider events (`MessagingInboundEvent`: every webhook delivery and every unusable backfill item, with its payload) are kept for 30 days, the window in which the reprocessing job may still pick one up (`INBOUND_EVENT_RETENTION_DAYS` and `WEBHOOK_REPROCESS_MAX_AGE_DAYS` in `ee/messaging/webhooks/webhook-event.repo.ts`). The daily lifecycle job deletes older ones (`PruneInboundEventsInteractor`). When a user disconnects an account that no other workspace uses, the events of that provider account are deleted at once (`DeleteConnectedAccountInteractor`). Accounts removed in any other way (plan change, provider removal, workspace deletion) leave their events to the 30-day job.

## Unipile development verification

Use this when a maintainer names a non-production Unipile application and a bounded account set to set up, test end to end, or clear. The stated scope covers the whole enumerated run (setup, controlled test sends, reversible provider mutations, readback, cleanup). Stop if the scope expands or a step reaches Production, a real recipient or public write, money, or a legal or provider restriction.

### Boundaries

- The Unipile API key belongs to the named development application and is injected only into the process that needs it. Never print it, pass it as a command argument, commit it or copy it anywhere.
- Controlled test accounts hold no customer, prospect or third-party correspondence. Autonomous sends go only between the controlled accounts designated for the run, with synthetic, uniquely marked content.
- Customermates runs on a disposable loopback PostgreSQL database. If any real-identity content is ingested, destroy that database before finishing.
- A Cloudflare Quick Tunnel may expose the whole local UI only while every attached account is a controlled fixture and the exposure was allowed. A real mailbox or LinkedIn identity authorized for the run is read and backfill only: keep the UI on loopback, tunnel only the webhook route, and never send, post, invite or alter public content through it.
- Real-identity login, MFA, CAPTCHA, checkpoint or OAuth consent is a human step. The only autonomous credential submission is the controlled test-mailbox fixture: two maintainer-controlled mailbox identities at an IMAP and SMTP provider, with fixture-only credentials. The test variables are `UNIPILE_API_KEY`, `UNIPILE_TEST_RECEIVER_EMAIL`, `UNIPILE_TEST_SENDER_EMAIL` and `UNIPILE_TEST_MAIL_PASSWORD`; the product's own live checks use the same fixture ([Verifying a product change](./verifying-a-change.md)). A structured Unipile Custom Auth request may submit each identity with the provider's IMAP and SMTP endpoints, `config.initial_sync_enable: true` and the product-signed user state; stop for a human on any OTP, CAPTCHA, consent or other checkpoint. An initial sync that hangs starts afresh only when the same `account_id` is submitted once with `false` and then with `true` again; reconnecting alone changes nothing. When the fixture is retired, remove its secrets from wherever they are kept and rotate the key and password.

### Procedure

1. **Fix the scope once.** Record the development application and expected application id, accounts to create or remove, controlled senders and recipients, any read-only real identity, tests, exposure mode, cleanup end state and evidence location. A correction replaces the earlier scope.
2. **Prove the application.** Check the key shape without revealing it and match its embedded application segment to the stated id. With the V2 SDK, page through all accounts and `/v2/webhooks/endpoints/` before any mutation (zero rows is valid). Endpoint responses contain signing secrets: report only sanitized counts, statuses and scopes. Stop if any `application_id` differs. If the run is to clear the application, delete exactly the inventoried accounts and endpoints, reread both, and reconcile ambiguous results by readback, never by a blind second delete.
3. **Start Customermates locally.** Use the change's isolated worktree, or a clean checkout. Provision a disposable loopback database, install locked dependencies with the required Node version, reset and seed, and pick a free loopback port. The seed company is on Pro with synthetic connected-account rows; set only that local company's `Subscription.plan` to `enterprise`, verify it is active with no billing-provider id, and record the baseline row count. Never touch billing, Preview or Production for capacity. Start the app, verify the port belongs to it, then the tunnel: `cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate`. For a read-only real identity, front the product with a loopback reverse proxy that allows only `POST /api/webhooks/unipile/v2` with a bounded body, tunnel that, and prove allowed and rejected requests. Never commit the tunnel hostname.
4. **Create and bind the webhook.** Use the V2 `/v2/webhooks/endpoints/` API (the separate `/v2/webhooks` path and the V1 account DSN are not for development). Create one endpoint for the product's webhook route with the smallest event set for account connection (`account.add`, reconnect and remove, status, initial sync), taking event names from the product handler registry. Capture the secret only in the creating parent process, inject it as `UNIPILE_WEBHOOK_SECRET`, restart the product with key and secret, and re-prove local and public readiness. If injection or readback fails, disable or delete that endpoint. After accounts exist, scope the endpoint to their ids and add only needed events. An endpoint from an earlier run can be repointed to the new tunnel; it keeps its secret. Its delivery log separates "never emitted" from "never received".
5. **Authenticate.** Use the real local Connected Accounts UI for the seeded user. For the test-mailbox fixture, submit both identities via Custom Auth with the running product's user id and secret, and require the signed `account.add` webhook to create local rows. Every other identity uses product-generated Hosted Auth with a human entering credentials; deliver short-lived links only to that human and never log them. Verify account status, endpoint scope, webhook delivery, local rows, workflow dispatch and backfill before testing.
6. **Run the matrix.**
   - Email send and receive between controlled inboxes: provider acceptance, receipt, webhook ingestion, thread identity, Sent and backfill state.
   - IMAP delete and move regression: prove no delete events in the previous 60 seconds, send eleven signed no-op `email.delete` envelopes (real fixture `account_id`, nonexistent `payload.email.id`) through the gated webhook, then move one real Inbox message to Archive via IMAP `MOVE` in the mailbox. After the 8-second grace the real event must stay unprocessed with `attemptCount = 1` and an error starting `Unipile webhook deferred for a later attempt:`. After the five-minute eligibility age, run the reprocessor and verify same local message and thread, same RFC Message-ID, Archive folder, and new provider id if rekeyed. Then move a fresh message to Trash and prove first-attempt deletion of only its row.
   - LinkedIn post regression: list posts, pass the composite id unchanged to Get a Post, compare activity and `ugcPost` components, comments and reactions; record only statuses, error types and request ids.
   - Failure paths: inject synthetic 422, 429, 5xx, 504, 401, 403 or network errors with a fetch preload in the local process; verify the inbox message, Retry visibility, MCP text and `retryable`, no persisted message row, and restore anything a partial move moved. If every send from a fixture fails with `provider/unprocessable_entity`, test direct SMTP before suspecting the product.
   - Backfill: inspect terminal workflow state and cursors; compare provider and local counts without copying bodies.
7. **Close the run.** With product and tunnel still up, delete disposable accounts, process removal events and verify readback. Disable the temporary webhook and confirm before stopping the tunnel and server. If the environment is to be kept, leave the two fixture accounts and the disabled endpoint; the next run repoints, proves and then enables it. Destroy the database if it ingested real-identity content. Report outcomes, provider defects, rollback state and the human step of revoking the temporary API key.
