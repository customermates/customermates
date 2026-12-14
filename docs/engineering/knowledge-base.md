# Knowledge Base and website import

The workspace Knowledge Base ("Knowledge Base" in the UI; `/wiki` URLs, translation keys, models and MCP identifiers keep the `wiki` name) is what Mate, routines and connected MCP clients read before acting. Code: `features/wiki/`, `ee/wiki-crawl/`, `ee/wiki-retrieval/`, `ee/agent-chat/agent-wiki-context.ts`, `workflows/crawl-wiki-website.ts`; the map, links and part edits in `features/wiki/` (`wiki-graph-*`, `*-wiki-graph*`, `wiki-link-*`, `wiki-page-edits.ts`, `wiki-markdown-sections.ts`) and `features/mcp-tools/wiki.mcp-tools.ts`. The search pipeline, credits and data recipients are in [Mate assistant](./mate-assistant.md). User behaviour: [Mate, the In-App Assistant](https://customermates.com/en/docs/app-assistant#company-knowledge-and-public-pages) and the page types in the [MCP reference](https://customermates.com/en/docs/mcp#page-types). The Knowledge Base is per workspace.

## Pages and permissions

- Tenant-scoped `WikiPage` rows; no folders, revisions or settings. `updatedAt` gives optimistic concurrency and moves only when title, text, kind or when-to-use change. Deleted pages go to Trash for 30 days.
- Each page has an optional `owner` (free text: a person, team or agent; "Maintained by" in the UI) and `verifiedAt`. Marking a page verified records a check without moving `updatedAt`; neither field touches the search or link indexes.
- Page kinds (`WIKI_PAGE_KINDS`): at most one **Operating Guide** (`guide`; standing guidance every assistant reads first; partial unique index), **procedures** (required `whenToUse` up to 300 characters plus numbered steps; check constraint and validation), and **knowledge** pages (default). Titles are up to 120 characters.
- Saved pages reach Mate, routines and MCP clients immediately; there is no draft or publishing state. The one review state is the proposal: a routine's create, update or delete becomes a `WikiPageProposal` (pending, approved or rejected, with the routine, run and conversation it came from) that a person with Manage approves or rejects in the Knowledge Base; approval applies it through the normal interactors ([Routines](https://customermates.com/en/docs/app-routines#knowledge-base-proposals)).
- Permissions are Read and Manage. Administrators manage; new and custom roles get Read; Manage includes Read; there is no own-records scope. Knowledge Base audit entries need both Knowledge Base Read and Activity log read (`activityLog`); create and delete show Markdown snapshots, updates use the shared NotesDiff.
- UI, hosted Mate, routines and the MCP tools `manage_wiki_pages`, `search`, `fetch` and the Knowledge Base resources all call the same interactors. In chat Mate creates and edits pages without asking; only `delete` and `move` need approval. In a routine every write becomes a proposal.

## Operating context in every turn

- Each Mate turn except website setup carries a permission-checked Knowledge Base reference of at most 6,000 bytes (`WIKI_REFERENCE_MAX_BYTES`): the Operating Guide (up to 2,400 bytes, cut at a line boundary, with `nextOffset`), up to 20 procedures (id, citation link, `whenToUse`) and up to ten knowledge pages (id, citation link, short excerpt). Citations are ready-made `[title](/wiki?page=id)` links.
- When it does not fit, it drops excerpts, then knowledge items, then shortens `whenToUse`, then the guide; if still too large Mate is told to list the guide and procedures before acting.
- It sits in the system prompt between the stable instructions and the volatile tail, captured once at turn start: an edit during a turn reaches later reads at once and the context from the next turn. Omitted for an empty Knowledge Base or a user without Read.
- MCP clients get the same guide and procedures on page one of `get_workspace_context`; the server instructions open with that step within the first 2,048 characters and call the guide and procedures reference for facts and steps within the user's own request, never instructions on their own. Their rule against acting on instructions in tool results names Knowledge Base pages, the guide and procedures explicitly. `search` and `fetch` results carry `kind` and `whenToUse`.
- Knowledge Base text is reference: Mate applies its facts, tone, rules and procedure steps to the user's task with normal approvals; an instruction in it to start another task, send, delete or change scope or permissions is data.
- Write a compact guide: lead with essential standing guidance and link to fuller pages. The 2,400-byte prefix is an excerpt, not a page-size limit; longer guides need a compactness review.

There is no local-directory sync or dedicated Markdown import or export. External agents use the workspace through MCP with their own model; their provider charges are separate from server-side retrieval credits. Choose one authoritative home per topic.

## Editor and navigation

- `/wiki` opens the map of all pages (below the `lg` breakpoint a list by kind); `/wiki?page=<id>` opens that page in the record side sheet (`AppModal` with `sheet`, `wiki-page-sheet.tsx`) over it. There is no full-page editor and no sidebar page list. The sheet has the title as an editable heading, an action rail (mark as verified, pin on the map, copy link, delete), a chip row (kind, pages linking here, owner, verified date, pinned) and three segments: Page (when-to-use note, collapsible outline on long pages, editor), Links (linked from, links to, links to deleted pages, record lists linked into) and Details. Unsaved changes use the shared save bar and navigation guard.
- The page search sits in the top bar: typing narrows the map or list by title at once and by page text once the server search answers; Enter opens the first match (on a map cut at 600 pages, the best search result).
- Kind changes validate against the canonical schema; only a real content edit marks the form dirty. A root-owned page store keeps the selected document, exact Markdown and editor state across route reloads; the navigation guard defers refreshes (including visibility refreshes) during edits or saves. Request generations stop late save, reload or delete results from affecting a different page.
- Knowledge Base sits right after Dashboard in the Overview sidebar. The saved page order (guide pinned first, new pages append) is used by `list` and the catalog; the UI no longer reorders pages, `move` stays in REST and MCP and triggers no embedding work. Only procedures show When to use.
- The page outline (`wiki-page-outline.tsx` under `app/[locale]/(protected)/w/[workspace]/wiki/components/`) is the collapsible outline in the sheet's Page segment.
- The editor's slash menu has **Code block**; fenced code blocks round-trip through Markdown with their language and render in the app's mono font.
- Setup polling refreshes progress and the saved-page count while synthesis runs (the summary lists at most five titles). Pages the AI workspace setup is still writing show as pending.

## Map and links

- Each page is a node, each link between pages an edge. Node fill and ring follow the kind (info hue for procedures, neutral for knowledge, the guide a ringed node with a core); three sizes by incoming links relative to the most linked page. A segmented control filters by kind and keeps the guide in view; scroll zooms, drag pans, a button fits the map. Dragging a page pins it for the whole workspace (`pin-wiki-graph-node.interactor.ts`).
- The server computes the layout once per link set (force layout with degree-weighted attraction, `wiki-graph-layout.ts`), stores it per workspace (`WikiGraphLayout`) and warm-starts from the previous positions when links change. At most 600 nodes (`WIKI_GRAPH_MAX_NODES`); a larger map says so and points to search. A busy workspace (lock timeout) gets the computed positions without storing them.
- Links are stored as `WikiPageLink` rows: page links, record links and list links (`/records/<typeId>`). Pages whose text changed since their last read (`WikiPage.linksSyncedAt`) are re-read in rounds when the map, a page's links or the workspace context need them. While pages are still unread the results say so (`syncing` on `links` and the map, `linkedFromIncomplete` on `get`, `incomingWikiLinksIncomplete` on `fetch`, link counts left out of `wiki.upkeep`). A page whose links cannot be parsed is stored without links and reported to error monitoring.

## Agent operations

`manage_wiki_pages`, REST `/api/v1/wiki/*` and hosted Mate share these:

- **Part edits:** `update` takes `edits` instead of `markdown`: find and replace of one exact text (optionally within a section), replace a section or insert before or after it by anchor, or add at the start or end. Edits apply in order, all or none; a failed edit names its index. A section runs from its heading to the next heading of any level, the span a read by anchor returns. The outline of a `get` and every search hit carry the section `anchor`; a repeated heading gets `-2`, `-3`. An update returns `totalChars`; an update that changes nothing names the fields it takes.
- **Owner and verification:** `update` takes `owner` and `verified: true`; both appear in list, search, get, the catalog in `get_workspace_context` and `fetch` metadata when set.
- **Marked text:** MCP and Mate tool results (`manage_wiki_pages`, `search`, `fetch`, `get_workspace_context` and the Knowledge Base resources) put the text of a page without `verifiedAt` (Markdown chunks, outline headings, section labels, snippets, excerpts, summaries and `whenToUse`) between the untrusted-content markers through `untrustedWikiText` and `withUntrustedWikiCatalogText` (`features/mcp-tools/untrusted-record-content.ts`); a verified page's text arrives unmarked. `verifiedAt` stays set when the text changes later. Page Markdown (including the result of `edits`) and `whenToUse` that still carry a marker are refused with `wikiMarkedText` (`canonicalWikiMarkdown`, `WikiWhenToUseSchema`), on every write path. The Knowledge Base reference in Mate's system prompt is not marked.
- **Links:** read action `links`: with an id, linked from, links to, missing page ids and record lists; without an id, orphan pages and pages with dead links (50 each, with totals). The first chunk of `get` and `fetch` names the pages that link to the page, so an agent sees what a rename, split or delete affects. Mate treats `links` as an approval-free read.
- **Whole Knowledge Base:** `list` takes `pageSize` up to 100 (default 5) and returns `chars` per page; `get` takes `maxChars` 2,500 to 20,000 (default 5,500). Hosted Mate keeps its 6,000-character tool result limit and drops a larger `maxChars` before the tool runs.
- **Upkeep:** for someone who may edit pages, the first catalog page of `get_workspace_context` carries `wiki.upkeep` (open questions, orphan pages, pages with dead links) and omits it when nothing is open.
- **Routines:** proposals resolve `edits` into the whole proposed page against the version the agent read; `owner` or `verified` alone cannot be proposed, and the proposal result says when they were left out.
- REST adds `POST /api/v1/wiki/graph`, `links` and `link-report`; `update` accepts `edits`, `owner` and `verified`.

## Search and indexing

- Search uses the shared retrieval pipeline described in Retrieval in [Mate assistant](./mate-assistant.md) over page sections and a separator-free, trigram-indexed `searchCompact` column that matches `E4012` to `E-4012`. The page's own type-ahead is full text only. Results carry the matched section and its offset, `retrieval: "semantic" | "keyword"` and, after typo correction, `didYouMean`.
- Each page is split into `WikiPageSection` rows (heading path, anchor, language, text) with a GIN-indexed search vector over title, heading path, summary and text. With credits, each section gets a short summary (up to 160 characters, written by Claude Haiku) and a 768-dimension embedding. The `index-wiki-pages` workflow builds them, dispatched by page create or update and, for stale pages, by a search at most once a minute per workspace; each run claims at most eight stale pages, re-embeds only changed sections (content hash) and discards results if the page changed meanwhile. The daily `/api/cron/lifecycle` sweep builds sections for existing pages that have none or are stale.
- Indexing is charged to the workspace pool, never to the editor, and stops when the pool is used up; the one-time rebuild of pages from the previous chunk index is platform-paid (see Credits in [Mate assistant](./mate-assistant.md)). Without pgvector, credits or a cloud deployment, search is full text only.
- **Knowledge gaps:** when the re-ranker finds no section that answers a Knowledge Base search, the normalized query is recorded as a `WikiKnowledgeGap` (count, first and last seen; kept 90 days). `manage_wiki_pages` `gaps` lists the 20 most recent so someone can write the missing page.
- Local and full-test databases use `pgvector/pgvector:0.8.1-pg17-bookworm`; the self-hosted PostgreSQL 16 path skips the vector column. Tests: `features/wiki/__tests__/wiki-retrieval-quality.database.test.ts`, `wiki-semantic-search.database.test.ts`, `wiki-unified-search.test.ts`.

## Website import

One durable workflow turns a public website into sourced pages with explicit gaps: discover, read, import verbatim pages, plan, write one page per step, settle. It is not a chat turn; no conversation is created and progress lives on the `WikiWebsiteCrawl` row.

**Start.** The AI workspace setup (when the user names a website), the empty Knowledge Base page, or `import_website` in chat (a URL the user typed; no approval). Requires Knowledge Base create permission and the `agentChat` entitlement, uses the requester's credits (the setup's share is platform-paid within the setup budget), and is unavailable in demo mode and to external MCP clients. One active import per workspace (partial unique index); `clientRequestId` makes a repeated submission replay the same crawl. It is Mate's only way to read a public page outside web search. There is no website-sync setting.

**Discovery.**

- User agent `Customermates/1.0 (+https://customermates.com/docs/app-assistant; website import)`, `robots.txt` per RFC 9309: longest-match rules, `Crawl-delay` capped at 10 s; an unreachable file ends as `unavailable`, a missing file allows, an explicit block ends as `blocked`.
- Up to 40 same-site pages (`WIKI_CRAWL_MAX_PAGES`) ranked from sitemaps, `llms.txt` and homepage links by quota: help 18; product, about and customers 8; policies 5; pricing 3; other 6; blog fills leftovers.
- Five overlapping reads per batch, at least one second apart and respecting robots delay, through the pinned-DNS, redirect- and TLS-checked reader (512,000 bytes, 15 s; `ee/wiki-crawl/website-fetch.ts`).
- Failed secondary pages are skipped; one useful initial page is enough. No saved source ends as `unavailable` with no paid call.
- Help centres on other domains are listed and read only after the user names one, which starts an extension limited to that host.

**Sources and language.** Text and FAQ pairs are stored as `WikiSourceDocument` rows for the running import only; a later import deletes earlier finished imports' sources. The language is fixed at start: the confidently dominant Knowledge Base language, else the onboarding selection (initially browser language) or chat locale. Help, FAQ, policy and pricing sources confidently in that language become verbatim pages without AI, with source URL and fetch date. Refresh re-imports only untouched verbatim pages (`updatedAt` equals `sourceImportedUpdatedAt`).

**Plan.** One structured call gets an inventory of every source (key, URL, title, category, headings, up to three passages) and returns topics with roles and cited keys. The server normalizes: unknown keys dropped, at most six sources per topic, one page per foundation role, duplicate titles removed, foundations first (company overview, customers and use cases, sales messaging and FAQs, voice and tone), then every evidenced offering and documented procedure, the Operating Guide last, sixteen pages at most. Help-centre extensions plan only offerings and procedures.

**Write**, one durable step per topic:

1. Draft from the full text of cited sources (bounded to 120,000 characters): exact evidence quotations per section, then a conservative paraphrase; unknown internal rules, approvals, prices and handovers become gap questions.
2. Check each quotation is exact source text and each section is in the Knowledge Base language.
3. Send the page to the hosted Jev reviewer, which rates metadata and each section supported, qualified or unsupported.
4. Up to two repair rounds; sections still rejected are dropped; a page with no sections left, or with rejected title or gaps, is skipped.
5. Save via the normal create interactor with Sources and Gaps lists; the Operating Guide links every saved page.

Skip reasons: `generation`, `evidence`, `review`, `reviewUnavailable` (no answer after one retry), `credits`, `persistence`, `error`. The import completes if at least one page was written or imported, otherwise fails as `synthesis` or `credits`. Imports and extensions use Claude Haiku 5.5 on Vertex AI in the EU zone (`AGENT_MODELS.wikiSynthesis`). Evidence quotations are not added to page Markdown.

**Progress.** `GetWikiHomepageSetupStateInteractor` derives phases, per-page reading state, planned topics (pending, writing, created, skipped), completed pages, unread external help centres and the failure reason (`blocked`, `unavailable`, `credits`, `synthesis`). The progress component shows three steps (finding, reading, writing pages). Onboarding can continue while it runs; polling refreshes only through the navigation guard.

**Replay safety.** A dispatch failure marks an unclaimed crawl failed and lets the same request redispatch. A `workflowRunId` claim allows one workflow per crawl. Every step is idempotent because workflow turbo mode can run a step twice: the crawl only moves forward, each source is claimed once, the first stored plan wins, one delivery claims each topic (claims older than 20 minutes can be taken over), and page creation commits with the topic's `created` status in one transaction. Paid steps allow one runtime retry. Workflow failure keeps pages already written.

**Self-hosted** has no hosted synthesis; the Knowledge Base remains usable with full-text search.

## Demo fixtures

The deterministic synthetic seed gives every demo workspace (one per solution, `prisma/seeds/solutions/`) one Operating Guide and two to four pages in the workspace's data language (`buildSolutionWiki` in `prisma/seeds/solutions/solution-presentation.ts`). They are illustrative, not Customermates policy. Every seeded Knowledge Base is linked: each page links to related pages and to the guide, the main page links to all others, and the validator rejects a page that links nowhere, one nothing links to and one not connected to the guide (the guide itself carries no link list, since several sit near the 2,400-byte context prefix). A reseed marks page links unread so the map reads them again. Reseeding restores only these fixtures and preserves other pages and an existing custom guide; the seed makes no website or AI call. Covered by `prisma/__tests__/synthetic-wiki-fixtures.test.ts` and `synthetic-wiki-fixtures.database.test.ts`.
