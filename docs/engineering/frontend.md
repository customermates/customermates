# Frontend engineering and marketing pages

Next.js App Router pages and external adapters share interactors. Server pages authorize and fetch serializable data; observed client views hydrate MobX stores and derive visible state; Next.js owns route loading and uncaught initial errors. Copy the nearest current sibling before inventing a pattern. The convention tests in `tests/conventions/` are the enforced authority (one file per contract; run `yarn conventions:check`). This page explains what they cannot show. Backend side: [Backend engineering](./backend.md).

## Golden references

- Form: `app/[locale]/(entry)/auth/signin/`.
- Data list: the record list route `app/[locale]/(protected)/w/[workspace]/records/[typeId]/`: `page.tsx` and, in `components/`, `records-route-loading.tsx`, `records-page-view.tsx`, `records-page-skeleton.tsx`, `record-table-columns.tsx` (`useRecordTableColumns`) and `records.store.ts`.
- Detail page: `app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-detail-page.tsx`.

## App Router

- Root `app/layout.tsx` passes children through. `app/[locale]/layout.tsx` renders the document with the URL locale as `lang`, fonts, providers, and only the texts of the public pages (`PUBLIC_PAGE_MESSAGES` in `i18n/message-scopes.ts`).
- `AppShell` (`app/components/navigation/`) loads account state, shell data and the store provider and provides the full message catalogue. The `(public)` layout mounts it; `(protected)/layout.tsx` passes children through, and the workspace, `legal-update`, `onboarding` and `operator` layouts mount it through `ProtectedFrame` (`w/[workspace]/protected-frame.tsx`). It reads the `sidebar_state` and `sidebar_width` cookies server-side, so the first render has the user's sidebar. Width parsing and clamping: `components/layout/sidebar-width.ts`; the resize handle: `components/ui/sidebar.tsx`. The setup checklist in the sidebar's footer comes with the page too: `setupProgress` says which steps are done, `null` for a step the member may not take or may not see, and `get_started_dismissed_<company id>` says that somebody hid the checklist (`get-started-dismissal.ts`). A card that enters the footer later covers the links above it, and a click that has already begun on one of them is lost. Still late are the two plan cards (`trial-sidebar-card.tsx`, `plan-sidebar-cards.tsx`): they load their figures after mounting.
- The `(entry)` group (the sign-in page `auth/signin/`; sign-up lives in `(public)/auth/signup/`) renders in `EntryShell` (`app/[locale]/(entry)/entry-shell.tsx`) with a small store of its own and only its own texts (`ENTRY_PAGE_MESSAGES`), instead of mounting the root store and resolving account state through `AppShell`. `EntryStore` (`app/stores/entry.store.ts`) holds the sign-in form and the few shared stores its components read through `useRootStore`; the form itself comes from `useEntryStore`. A component added to this group may read only stores that `EntryStore` has.
- `connect-agent/` lies in `(protected)` but mounts neither `ProtectedFrame` nor a public shell, so its own layout provides its texts (`CONNECT_AGENT_PAGE_MESSAGES`). `message-scopes.test.ts` finds the nearest layout with texts for every route file and reports a page whose texts are missing there.
- Workspace pages live under `app/[locale]/(protected)/w/[workspace]/`: CRM lists at `records/[typeId]/`, record details at `records/[typeId]/[recordId]/`, plus `configure` (the record model graph), `trash`, `calendar`, `inbox`, `wiki`, `automations`, `notifications`, `dashboard` and `settings`; `routines` redirects to `automations?kind=routine`. `dashboard` and `onboarding/wizard` also exist without a slug and resolve the last used workspace; a legacy unslugged app path redirects through `/dashboard?open=<path>`. `/open/records/<preset>` redirects a retired starter-list link to the workspace's type id. Slug helpers: `core/navigation/workspace-paths.ts`; use `withWorkspaceHref` or `workspacePath` for in-app links.
- `(public)`, `(protected)`, `(static)` and the workspace segment have their own `error.tsx` (`(entry)` falls back to `app/[locale]/error.tsx`); groups that call `notFound()` have their own `not-found.tsx`.
- A signed-out request for an unknown path gets 404, not sign-in: the proxy redirects only when the path matches `PROTECTED_ROUTES` in `i18n/routing.ts` (kept equal to the route tree by `route-classification.test.ts`).
- Protected pages call `requireAccess`; route-group names do not enforce access. A redirect-only entry page whose only job is a fixed `redirect()` (for example `w/[workspace]/routines/page.tsx`) reads no data and does not call `requireAccess`; its target does.
- `NavigationSwitch` derives a blocker state from the path (`account-state-for-path.ts`) and calls `router.refresh()` when it differs from the layout's account state, but only after a client navigation inside the mounted shell. On a server-rendered path the layout and the page resolved the same request, so the page's own guard decides; a refresh there would race the page's streamed redirect, which Firefox aborts, and Next then reloads the old path instead of following the redirect.

### Static marketing pages

Every `(static)` page is prerendered and edge-cached. The layout sets `revalidate = 86400`, the layout calls `enableMarketingShellLocale(params)`, and pages call `enableStaticLocale` or `enableMarketingLocale` (`i18n/static-locale.ts`). Any request-bound read above a page (`cookies()`, `headers()`, `searchParams`, `connection()`, the account-state resolver) makes the route dynamic; `static-marketing-rendering.test.ts` forbids them. Consequences:

- No theme cookie. next-themes sets the class before hydration; theme-aware images render both variants and hide one with `dark:hidden` / `not-dark:hidden`.
- The signed-in navbar resolves on the client. `MarketingShell` mounts no store. An inline script in `RootDocument` (`sessionHintDocumentScript` in `features/auth/session-hint.ts`) sets `data-session-hint` on the document before paint when the `app.session_hint` cookie (set or cleared by the proxy, removed on sign-out) is present, so the navbar reserves the signed-in slot instead of flashing the signed-out buttons. After hydration `useMarketingAccountState` calls `readMarketingAccountAction`, which returns the account state plus name, email and avatar (`marketingAccountOf` in `features/auth/marketing-account.ts`), then removes the attribute. Docs pages skip the lookup.
- Hub pagination is a path segment, not a query.
- `PublicScrollport`, not the document, scrolls. When it mounts it keeps a position the browser has already set, because a reset cancels the browser's jump to a `#section` or to the passage a search result links to (`#:~:text=`). On every path change after that it goes to the top at once, and then in both cases to the section the hash names, if the page has one. A page the reader comes back to opens where they left it: positions are kept per history entry (the key of the browser's Navigation API) until the site is loaded anew, so this also works after the docs or the sign-up page, which have other shells. A link to a section of the same page is a plain anchor whose history entry has no router state, and Next ignores such an entry on the way back; `useSectionLinkHistory` gives it the state of its page. The scrollport never scrolls smoothly, links to a section jump: `scroll-behavior: smooth` also animates the scroll Next makes on a path change, and the browser finishes a glide after our reset, so the new page opens somewhere in its middle.
- The trial stays one tap away: `HeaderTrialLink` sits in the header below the `xl` breakpoint and, for visitors who are not signed in, in the docs header on Cloud. Every blog post shows one `ArticleOffer` before its first H2, after the short answer. The offer's topic comes from `blog/article-offer-topic.ts`, its text from `offers` in `content/blog/<locale>/blog.mdx`.
- Directories that list us are linked from the homepages only (`directoryListings` on `Footer`): several ask for a link back, and one homepage per language meets that without sending link weight out of every page. The badge row links each directory once; the repeated copies that keep the row moving are plain images. A directory that lists us without asking for a link back gets `nofollow`.

`robots.txt` on Cloud allows every page and disallows only the router's prefetch payloads (`?_rsc=`). They repeat pages crawlers already read as HTML, so fetching them spends crawl requests without showing a crawler anything new. The API reference is `noindex` and gets no rule there, because a crawler only sees `noindex` on a page it may fetch.

Not-found has three entry points: root `app/not-found.tsx` (reads nothing from the request, English, client-resolved navbar, must never mount `AppShell`); `app/[locale]/not-found.tsx` for a locale route's `notFound()`; and the global not-found page (`experimental.globalNotFound`) for unmatched URLs, reached by the proxy rewriting missing pages. The global page resolves the account on the server and passes it to `MarketingShell` as `account`, so its navbar posts no lookup: a server action posted from a 404 URL answers 404 itself, which loses the avatar and logs console errors.

### Marketing client bundle

Marketing pages must not load the CRM runtime (`marketing-client-graph.test.ts`; docs pages still load MobX via `DocsSidebar`). The sign-in page keeps MobX for its form but loads neither the root store nor Zod nor the Prisma enums (`entry-client-graph.test.ts`). `message-scopes.test.ts` reads the message keys out of the browser files of both groups: a text that a component uses and the scope omits fails there, and so does an entry nobody uses. Rules the tests do not spell out:

- Import enums and store types with `import type`; one value import of a Prisma enum ships the client to the browser.
- Keep components on the server unless they hold state or handlers (`useTranslations` and `useLocale` work on the server).
- `next/dynamic` with SSR still ships the chunk; only `ssr: false` or not rendering removes it.
- Validate with Zod on the server; browser checks reuse the schema's literals (as `features/acquisition/ad-click-url.ts` does with `ad-attribution.constants.ts`).

## State and forms

- Stores use explicit `makeObservable`, singleton `RootStore` getters, `useRootStore()` and `observer()`. A class that extends `BaseStore` or one of its subclasses always uses `makeObservable`, because MobX does not allow `makeAutoObservable` in a subclass. Five plain classes that extend nothing use `makeAutoObservable`: `IntlStore`, `OnboardingWizardStore`, `WorkspaceSetupStore`, `AiConnectionStore` and `AgentContextRegistry`.
- MobX owns shared and domain data and its request lifecycle; `useState` owns ephemeral interaction; visible page state is derived by a pure selector and stored nowhere.
- Forms use Zod, `BaseFormStore`, `AppForm` and shared `Form*` primitives. Field ids map to store state, also into lists and nested objects (`slots[0].start`); labels resolve from `Common.inputs.<id>`, and a field without such a text passes its own `label` (`form-field-labels.test.ts`). The server schema is the validation authority and failures use shared error handling, not custom toasts.
- Every shared field reads its own errors from the tree by its id (`useFormFieldErrors`), shows them in words below the control and names hint and error in `aria-describedby` (`FormFieldNotes`, `components/forms/field-ids.ts`). A page never passes these ids, and an error text only for a check its store does not know (the `error` prop of `FormInput` and `FormTextarea`). A field without a frame of its own takes `flush`. A control that is not a shared field uses the same two helpers. Client checks (like `ThreadComposeStore.validateEmails`) feed a Zod schema to `z.treeifyError`, never a hand-built tree; a schema without its own words is parsed with `parseInWords` (`core/validation/issue-text.ts`), so browser and server say the same.
- Declare every optional key in an empty-form constant, including `id: undefined`. `BaseFormStore.onInitOrRefresh` merges rather than replaces, so an omitted key survives from the previous record and turns a create into a silent overwrite.
- The `(static)` contact form is the exception: React state validated only in its server action.
- Typed Wiki failures use shared field errors; only revision conflicts show stale-editor recovery. Polling preserves stores, message keys and dirty content.
- A page open in a stale workspace (another tab switched it) gets `WorkspaceChangedError` and a reload prompt; never write into a different workspace than the page was rendered for.

## Resource and loading states

Every protected resource follows one chain (`page-state-contract.test.ts`):

1. `page.tsx` authorizes and fetches the initial result.
2. The nearest `loading.tsx` composes a server-compatible feature skeleton through `PageState`.
3. The owning `*PageView` reads the store, calls a pure state resolver and renders one exhaustive switch.

Redirect-only entry pages are the exception: a page whose only job is `redirect()` has no `loading.tsx`, so its server redirect can answer HTTP 307 before a loading shell commits a 200. The list is `redirectOnlyPages` in `page-state-contract.test.ts`, which checks that every other protected page has a loader. Resource pages keep their skeletons. The public token pages (`f/[token]`, `p/[token]`, `book/[token]`, `book/manage/[token]`) answer an unknown or disabled token with `notFound()` and HTTP 404, and their own `not-found.tsx` shows the existing "not available" card; for that reason `(public)` keeps loaders only under `auth/` and `notification-emails/`. A token link pasted at the end of a sentence often arrives with the full stop, comma, closing bracket or closing quote inside it; `proxy.ts` answers such a path for these pages and `invitation/[token]`, with or without a locale prefix, with a 308 to the clean link (`core/navigation/public-token-paths.ts`; every token there is base64url, nanoid or hex, so none of those characters belongs to a token). The record list and record pages (`records/[typeId]/page.tsx`, `records/[typeId]/[recordId]/page.tsx`) have no `loading.tsx` either: each first checks that the list or record exists and calls `notFound()` (HTTP 404) when it does not, then renders its skeleton (`RecordsRouteLoading`, `EntityDetailRouteLoading`) as the fallback of its own `Suspense` boundary around the rest of the page.

On a self-hosted instance (`APP_MODE=self-hosted`) `robots.txt` disallows every path and names no sitemap, `/sitemap.xml` answers 404, the root layouts mark every page without its own robots metadata `noindex, nofollow` (`core/seo/edition-robots.ts`), `proxy.ts` adds `X-Robots-Tag: noindex, nofollow` to every response it handles, and sends `/` and `/<locale>` to the sign-in page; marketing and docs pages stay reachable by their own paths. The rendered-page crawl in CI therefore reads the Cloud build.

- Collections distinguish `error | loading | filtered-empty | true-empty | content`. A refresh failure with usable rows stays content. Independent resources keep independent switches (Inbox list and transcript). Submit and delete stay named command states.
- Feature wrappers bind route semantics (for example `records-page-skeleton.tsx`, `configure-graph-skeleton.tsx`); `SkeletonShape`, `DataViewSkeleton` and family primitives own geometry, motion and accessibility. The same skeleton renders animated while loading and with `animated={false}` behind a true-empty state. There is no central route-to-skeleton registry.
- `BaseDataViewStore.dataRequest` is the single `uninitialized | ready | refreshing | refresh-error` union. Switching saved view enters `refreshing` synchronously and shows the skeleton. Latest request wins; stale completions are ignored; prior records survive a failed refresh. `useDataViewSync` applies server props during render, then wires URL and linked-store subscriptions in `useEffect`; use it only for query-backed collections.
- A view must leave `uninitialized` during its first render, not in an effect, or the server HTML shows a second skeleton that replays the entry animation. The record detail page builds its `RecordEditorStore` from the server result in a `useState` initializer during render and applies later server props once per change with `useApplyOnChange`.

## Design system

- Tailwind v4 tokens in `styles/globals.css` are authoritative, with the token scale explained in the comment block there. `cn()` is in `core/utils/cn.ts`; primitives in `components/ui`. Use full class literals so Tailwind can discover them.
- `protected-shell.tsx` imports the style sheets of the parts it loads after the page (`editor.scss`; `shell-style-sheets.test.ts`). A sheet that such a part brings along itself is still loading when somebody leaves the page at once, and WebKit reports that as an unhandled rejection.
- Fill says which plane, border says where it ends, a translucent wash says state. Nothing interactive is darker at rest than the surface beneath it; recession means read-only or disabled. Washes are for state (hover, selection), never resting elevation. Borders do delineation and affordance only; action importance comes from variants (primary, neutral, destructive, ghost).
- `tailwind-merge` resolves conflicts only within one modifier, so a bare `border` does not override `last:border-b-0`, and overriding a background does not displace `hover:` counterparts.
- `useMediaQuery` (`hooks/use-media-query.ts`) returns `true` on the server and during hydration, so `useIsMobile()` is `false` in the server render and the desktop layout renders first.
- A page hands its top bar actions over as data. A list uses `DataViewToolbar`: `actions` are buttons, `menuActions` always stand in the menu **More actions**, `shareMenu` holds the rows of the share menu. Any other page uses `TopBarActionButtons`; `main` takes the id of the action that stays a button on a phone, without it the first one does. `TopBarPrimaryButton` and `TopBarMenuButton` are for a single button or menu beside them.
- Below the `md` breakpoint at most two of these buttons stay beside **More actions** (`TopBarMoreButton`), so the page title keeps its room. The others become rows of that menu, in the same order and with the same element id; a menu that would hold a single plain action is left out. The menu button shows a spinner while a row is busy and a dot while a row is marked, pressed or carries a number. It names the ids of its rows in `data-menu-anchors`, and `findAnchorElement` uses them, so that Mate, a guided tour and a `?focus=` link reach the menu when the control itself is folded away; Mate and the card of the tour then name the menu to open. The bar can fold late, once Mate turns out to be available, so the mark of a `?focus=` link moves along.
- A row runs its action once the menu has closed (`useAfterTopBarMenu` for rows of your own), so an overlay it opens gives the focus back to the menu button. An action that changes which buttons there are has to put the focus on its own control again, as Customize on the record page does.
- Overlays: `components/ui/overlay-contract.md` is the authority. Compose shared wrappers (`AppModal`, `ResponsiveOverlay`, `ConfirmDialog`, the only product user of AlertDialog; the overlay test gallery also renders it), never raw Radix roots or hand-positioned layers. Runtime containment and focus still need browser evidence.

## Editor and data views

- Record-list **Add from file** accepts JSON, `.xlsx`, legacy `.xls` and `.csv`. The picker includes filename extensions so an empty or platform-specific MIME type does not hide a supported spreadsheet. `features/data-transfer/import/xlsx/xlsx-workbook.ts` selects the reader from the file contents and feeds the existing preview, mapping and import flow; the spreadsheet limit is 10 MiB and 5,000 nonblank data rows per sheet, with oversized sheets rejected. CSV uses the shared delimiter and encoding reader (including BOM-aware UTF-8/UTF-16 and legacy Mac Roman/Windows-1252 fallback); XLS uses the shared SheetJS reader. `patches/exceljs+4.4.0.patch` resolves XML names by namespace URI in both the Node reader and browser bundle, so valid prefixed XLSX documents parse consistently. Preserve the original paired regression fixtures and their hashes under `tests/fixtures/spreadsheet-import/mac-2026-11-02/`; reader and browser tests cover both forms. MCP `import_crm_records` remains a structured JSON import, not a file-upload entry point.
- Record file uploads show the localized percentage as visible text beside an accessible progress bar, with cancellation in `RecordFileInput`. Shared file previews use `components/records/record-file-video-preview.tsx` for browser-supported MP4 and WebM: native controls, metadata preload, inline playback, no autoplay and a download fallback. Playback pauses on close or file change; media arrow keys stay with the player. User behaviour and limits: [Record attachments](https://customermates.com/en/docs/app-records#how-do-i-attach-files-to-a-record).
- Notes editing shares `components/editor/editor-extensions.ts`; verify Markdown round trips. `setEditable(value, false)` toggles read-only without edit events. Visibility refreshes use `requestRouteRefreshWhenSafe` while dirty or saving.
- List surfaces extend `BaseDataViewStore`; feature `use*Columns` hooks own columns; `DataViewLayout` owns rails and scroll; `DataViewContent` maps table or board, and below the `sm` breakpoint renders the table as phone rows (`DataPhoneRows`) when the surface supplies a card. Board is enabled only when the store supports boards and has groupable fields (`canBoard`).
- The saved-view rail (`components/data-view/views/data-view-views-rail.tsx`) is the first child of `DataViewLayout`; with `joinsTopBar` it registers its views with the root `viewPickerStore`, through which the view picker and global search switch views.
- List state is resolved server side per field from URL params, then the active view or the user's All-tab state, then surface defaults. Every read returns the All-tab state so returning to All is optimistic. Durable changes autosave through one debounced `saveDataViewStateAction`; a GET never writes personalization.
- The filter popover is a cmdk command palette for list-shaped pages; text, number and date pages render outside `Command` (it swallows Enter, Home, End, arrows).
- Ask AI entries (view rail menu, view edit dialog, Filters and Appearance headers) open the chat composer with one structured data-view attachment; nothing is sent or saved until the user sends. Backend rules: AI-managed saved views in [Backend engineering](./backend.md).
- Dashboard widgets come in four kinds (`WidgetKind`: chart, activity timeline, calendar, map). One `WidgetModalStore` (`app/[locale]/(protected)/w/[workspace]/dashboard/components/`) creates and edits every kind, each with its own `record-*-widget-editor.tsx` and `record-*-widget-card.tsx`; the editor preview renders the card at dashboard size. The map draws its basemap from static files in `public/maps/v1/` (`components/map/`), so no map request leaves the app's origin.

## Internationalization

`i18n/locale-registry.ts` is the only place a locale is declared; consumers derive these domains from capability flags (plus `ASSET_LOCALES`, below).

| Domain | Meaning | Consumers |
| --- | --- | --- |
| `APP_LOCALES` | Display language | Profile language, emails, app copy |
| `CONTENT_LOCALES` | Has published MDX | Fumadocs, sitemap, hreflang, public language selector, raw docs, MCP docs |
| `PARTIAL_MARKETING_LOCALES` | Not a content locale; publishes only the marketing paths listed in its `marketingPaths` | `marketingLocalesForPath`, `partialMarketingPaths` |
| `MARKETING_LOCALES` | Content locales plus partial marketing locales | Sitemap, marketing and template pages |
| `FORMATTING_LOCALES` | Regional formatting | Dates, times, numbers |
| `ROUTING_LOCALES` | Union of app and content | URL prefixes, message loading |

App, formatting and public content locales (`hasPublishedContent` on every row of `i18n/locale-registry.ts`): English, German, French, Italian, Spanish, Portuguese (Brazil), Polish and Dutch. Documentation uses only the content locales; Fumadocs never falls back to another language.

A blog article may exist in some content locales only: `CONTENT_LOCALES_BY_PATH` names them for its path. `isMarketingPathPublished` then answers for the page, the sitemap, hreflang, the language selector, the blog list and related pages; elsewhere the address answers 404, and links and the redirect of an address without a locale lead to the English article, marked as English.

Each registry row also names an `assetLocale`: the locale whose screenshots, demo workspaces, visual fixtures and goldens it uses (`AssetLocale`, `assetLocaleFor`, `ASSET_LOCALES`). English, German, Spanish, Portuguese, Polish and Dutch have their own assets; French and Italian use the English set. Per-locale asset maps (homepage captures, solution captures and stage, `SolutionDataLocale`, visual fixtures, goldens) are keyed by asset locale, never by content locale; page copy stays keyed by content locale. Each row also names a `textSearchConfig` used by Knowledge Base and docs full-text search.

- Validation uses stable error codes; labels resolve through `Common.inputs`. Keys, ICU placeholders and rich-text tags stay identical across bundles. Mappings use exhaustive `Record` types from the registry; dynamic key sites register their key domain.
- A semantic change to a message key updates every `i18n/locales/<locale>.json` in the same pull request; any deliberate exception is stated in the pull request.
- `yarn i18n:audit` is advisory (`--strict` to fail); parity and registry tests are the hard gates.
- Convention tests that pin legal or docs wording keep one entry per content locale (`{ en, de, fr }[locale]`), never an English-or-German branch.
- Content, messages, `llms.txt` and the MCP listings call Customermates source-available (German "quellverfügbar", the other locales as on `/docs/licence`), never open source. `tests/conventions/source-available-wording.test.ts` fails on a sentence, title or table cell that calls Customermates open source; other products, questions and the "not open source" explanation pass, and the licence pages are exempt. `/blog/open-source-crm` compares other projects, so its title may say "open source" as long as it does not name Customermates (`COMPARES_OTHER_PROJECTS` in `tests/conventions/source-available-scan.ts`). On feature, industry, comparison and blog detail pages a sentence that does not name Customermates or otherwise point at it can pass, so read those by eye.

Adding a locale capability:

1. Add one registry row with only the capabilities being shipped, including its `assetLocale`.
2. Every routing locale needs a complete bundle, a `Common.locales` label in every bundle, and green registry, parity, key-resolution and audit checks.
3. An app locale also needs the Prisma `Locale` enum migration, validation, timeago and DayPicker adapters (`components/ui/calendar-locales.ts`), `i18n/global-error-copy.ts`, and audit glossary stems.
4. A formatting locale needs a formatting tag, the enum migration, and date, time, number, parsing and collation coverage.
5. A content locale needs matching MDX in every `content/` collection (except the articles `CONTENT_LOCALES_BY_PATH` limits to other locales), generated OpenAPI and raw-docs outputs, and the legal pages in `content/legal/` translated from the binding German originals, each with a line under the H1 saying the German version is binding, plus an independent sentence-by-sentence fidelity review recorded in the pull request.
6. After the deploy, the changed sitemap is submitted to search engines and the new pages are queued for indexing automatically; nobody requests indexing by hand.

Disabling `offeredAsDisplayLanguage` hides a locale from selection without deleting stored values.

Docs rules: translated pages keep the English H2 and H3 anchors in order as explicit `[#anchor]`s and the same Link routes; docs name no fixed customermates.com host (use relative routes and `<BASE_URL>/api/v1/mcp`). French typography uses a non-breaking space before `: ; ? !` so punctuation never starts a line.

Check hydration and layout for relative time, client state and sticky containers in a real browser; component tests alone do not prove the interface.

## Marketing visual system

Authorities in the repository: the noindex style guide (`/styleguide`, `/styleguide/foundations`, `/styleguide/building-blocks`, `/styleguide/patterns`, `/styleguide/visuals`, source in `app/[locale]/(static)/styleguide/`) for still compositions, and `components/marketing/visuals/` (`visual-contract.ts` for the brief schema and reference-system version, `goldens.ts`, `native-fixtures.ts`) for brand illustrations.

Every public-page section has one of three honest visual outcomes:

| Kind | Meaning | Selection |
| --- | --- | --- |
| `brand-illustration` | Editorial fragments from Customermates tokens and approved native vocabulary | Default when a section earns an explanatory visual |
| `product-proof` | Actual capture of reachable state in the locally running product | Explicit only; never inferred or replaced by a drawing |
| `none` | Clearer without media | Whenever a visual would duplicate copy or imply unsupported behaviour |

- A brand illustration may not draw a full app window, navigation, sidebar, paragraph or invented screen, nor import product UI components. A designed composition is never product evidence. References inform focal hierarchy, crop and depth only; never copy wording, marks, colours, fonts, layouts or trade dress.
- A third-party mark identifies an actor only, never an integration, endorsement or result. Show exactly one named AI provider as the active agent.
- Review loop: one validated brief per section; `yarn marketing:visual-catalog` lists the approved synthetic fixtures; `yarn marketing:visual-review --input <brief.json>` (or `--golden <pathway> --locale <locale>`) renders light and dark in every placement to a temporary sheet outside `app/` and `public/`.
- The homepage is the reference adopter; its copy, order, fixtures, geometry and media placement are route-owned, not a template. `BrowserFrame` is a lazy live product embed (`DEMO_RECORD_LIST_PATHS` in `components/marketing/product-demo-src.ts`, re-exported by `product-demo.tsx`); each new live embed needs its own route-level decision.

The visual guide documents [Profile heroes](https://customermates.com/en/styleguide/visuals#profile-heroes) and [Product stills](https://customermates.com/en/styleguide/visuals#product-stills): device geometry, safe zones, complete UI boundaries, theme tokens and one primary accent. Marketing sections follow the active page theme; there is no inverted contrast band.

The homepage renders hero, workspace generator, use cases, integrations, follow-up, pillars, the product film (`ProductFilm`, `#film`), proof and partners, plans, FAQ and closing, in the order `homepage-visual-system.test.ts` pins. The film's `HomepageViewportVideo` starts muted when at least 35% visible, pauses outside the public scrollport and resumes on return; it preserves a user's pause and sound choice and respects reduced motion.

### Product-proof capture

Product proof is a still captured from the locally running product with public fixture data. Read-only capture uses demo mode; mutating setup uses a disposable local PostgreSQL in non-demo local mode. Never mutate the hosted demo. Record product ref, route, setup, viewport, theme, scenario, reset command, authenticity class, claim boundary and output checksum beside the artifact.

The homepage stills live in `public/captures/{light,dark}/` per asset locale (en, de, es, pt, pl and nl, desktop and mobile; French and Italian pages show the English set), listed in `app/[locale]/(static)/components/homepage-captures.ts`; `homepage-capture-provenance.ts` (same folder) records ref, date, environment, renderer, claim, route and viewport. Recapture a set from one product ref and update the provenance in the same change (today two runs are recorded: the base set and, under `localeRun`, the Spanish, Portuguese, Polish and Dutch captures with their own ref); wait for skeletons and focus highlights to settle before each shot.

Capture entry points are `scripts/capture-homepage.ts` (`yarn captures:homepage`), `scripts/capture-solutions.ts` (`yarn captures:solutions`) and `scripts/capture-solution-stage.ts` (`yarn captures:solution-stage`). Solution main, navigation and stage images live under `public/captures/solutions/`; `core/solutions/solution-capture-manifest.json`, `solution-capture-provenance.json` and `solution-stage-captures.json` record their integrity and source. Capture complete panels and columns, including phone variants; no crop may cut through text. The saved reply has one violet draft ring.

On desktop, product stages can overlay their capture poster with the public live demo. Inspect the poster and the live iframe separately: a new capture can be correct while the live demo still uses a different seed. The demo is rebuilt from `main` only by the nightly Demo reseed workflow, or by running it by hand; a merge alone does not update the live demo.

### Motion

Shared visuals are static. Motion is allowed only page-locally (outside `components/marketing/visuals/`), currently on the homepage; any other route needs its own decision. Motion explains one existing relationship, handoff or state change; loops run only while visible and the document is active; `prefers-reduced-motion: reduce` gets the complete static state. Never simulate a click or send, invent records, numbers or claims, or add particles or ambient pulsing. The one particle field is the hero's (`homepage-hero-particles-engine.ts`, shared by every page hero through `HeroParticleField`); it keeps its full shape through the centre but dims the dots behind the text column (badge, claim, lede, actions, assurances) so the text reads easily, steps back to 30 % while the homepage hero's call to action has focus, and is pushed aside by the homepage's floating app tiles, which are labelled links to their feature pages.

### Verification

Verify in a real browser in both themes at 390, 896, 1024, 1440 and 1920 px and every locale: usable chapter navigation, unique deep links, no horizontal overflow or clipping, no English fallback or German truncation, one focal object, no console, hydration or error overlay. For motion also prove stable heading size, complete reduced-motion state, and stopped timers when inactive. Keep captures outside tracked and public paths.
