# Patterns

One answer for each question that comes back: how a file, a request, a screen and a test look in this repository. Copy the file a row names. **Checked by** names the convention test (`tests/conventions/<name>.test.ts`) that stops a violation; "review" means that only a reader notices. Reasons and traps are in [Backend engineering](./backend.md), [Frontend engineering](./frontend.md) and [Product architecture](./architecture.md).

The rules hold for new code and for code a change touches anyway. Older code answers some questions in another way: [Two answers, one counts](#two-answers-one-counts) says which one to copy. A pull request that changes a pattern changes this page.

## Files and folders

| Rule | Copy | Checked by |
| --- | --- | --- |
| Imports point down: `app` → `components` → `features`, `ee`, `workflows` → `core`. What a lower layer needs from above is passed in. | `docs/engineering/architecture.md` | `dependency-direction` |
| One container wires everything, with one getter `get<ClassName>()` per interactor, repository and service. It is read inside functions, never at the top of a file. | `core/di.ts` | `di-boundaries` for the imports, otherwise review |
| No file loads itself again through the files it imports; only the container may. What two files both need stands in a third that loads neither, as the query that a chart's measure and the record list both compile. | `features/records/record-query-base.ts` | `import-circles` |
| A feature is one folder per business noun, its files lie flat. From about 50 files it gets folders per group of use cases, never per technical kind. | `features/webhook/` | review |
| `<verb>-<noun>.interactor.ts` holds the input schema, its type and one class `<Verb><Noun>Interactor` with one public method `invoke`. | `features/webhook/upsert-webhook.interactor.ts` | review |
| A constructor names exactly the methods it calls: a small port `<verb>-<noun>.repo.ts` with one abstract class, or a `Pick` of a wider one. | `features/webhook/upsert-webhook.repo.ts` | review |
| `prisma-<noun>.repository.ts` holds `Prisma<Noun>Repo`, implements the ports and is the only file that writes its tables. | `features/webhook/prisma-webhook.repository.ts` | `prisma-model-ownership`, `di-boundaries` |
| One class per file, and the file has its name. | `features/webhook/get-webhooks.interactor.ts` | `one-class-per-file` |
| The ending says what is inside: `.schema.ts`, `.service.ts`, `.store.ts`, `.listener.ts`, `.openapi.ts`, `.mcp-tools.ts`. | `features/webhook/webhook-owner-access.listener.ts` | `openapi-colocation` |
| A page folder holds `page.tsx`, `actions.ts` and `components/` with the view, its skeleton, its column hook and its store. Only what a second area uses moves up to `components/<area>/`. | `app/[locale]/(protected)/w/[workspace]/records/[typeId]/page.tsx` | review |
| `components/ui` holds the primitives, `components/forms` the fields that bind to a store, `components/shared` small parts without a business word. A primitive is never rebuilt elsewhere, and a button or a field never written as a plain element. | `components/ui/button.tsx` | `design-system`, `design-unification`, `native-controls` |
| A server action lives in `actions.ts` in the nearest folder of `app` that all callers share; a second noun gets `<noun>-actions.ts` in the same folder. A store or component below `components/` takes its actions from the root store, one object per area. | `app/stores/root.store.ts` | `dependency-direction` |
| A hook used in more than one area lives in `hooks/`, a hook of one area beside its component. In `core` lives only one that `core` itself needs, or that hands out something `core` holds, such as a store, beside it. | `hooks/use-media-query.ts` | review |
| Named exports, and only what another file imports. `default` is left to files Next.js reads. | `features/webhook/webhook-headers.ts` | review |
| A new file stays below 500 lines and a function below 150. A longer one gives its reason in the pull request. | `features/webhook/prisma-webhook.repository.ts` | review |
| No comments in application code. The reason belongs into the commit, the pull request or `docs/engineering/`. | `features/webhook/get-webhooks.interactor.ts` | `no-comments` |
| An exception is a named entry, with a reason, in the test that makes it. The lists only shrink. | `tests/conventions/exception-registry.ts` | `exception-membership` |
| A rule that came later than the code counts today's places per file in `tests/conventions/open-places/`, and no file gets more, except from files that no longer exist. A rule that the app keeps already lists public pages only. `RECORD_OPEN_PLACES=1 npx vitest run --project node tests/conventions/<name>.test.ts` writes the list again: after a repair, after a file has moved and after two branches came together. | `tests/conventions/open-places.ts` | `exception-membership` |
| A script lies in `scripts/<area>/`, starts from `package.json` as `area:verb` and shares helpers through `scripts/lib/`. | `scripts/verify/verify.mjs` | review |
| A file on the list `shared-files.json` is kept equal in several repositories. A change for all of them is recorded there and taken over on the other side; a change for this product alone goes into a file of its own. | `scripts/shared/files.mjs` | `shared-files` |

## The path of a request

| Rule | Copy | Checked by |
| --- | --- | --- |
| A page, or the layout above it, checks access. The page reads the address, asks interactors from the container and hands plain data to one view. It never touches a repository. | `app/[locale]/(protected)/w/[workspace]/settings/(workspace)/webhooks/page.tsx` | `page-state-contract`, `route-classification`, `di-boundaries` |
| A server action is one line: container, `invoke`, serializer. `serializeResult` answers a form with a tree of errors per field, `serializeTypedResult` everything else with one failure of a known kind. | `app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions.ts` | review |
| A REST route reads the body with `mapRequestJsonError`, invokes, answers a failure with `interactorFailureResponse` and everything unexpected with `handleError`. | `app/api/v1/webhooks/route.ts` | `rest-openapi-coverage`, `request-interactor-validation` |
| All REST operations of a feature are described in one `<feature>.openapi.ts`, because they are read together. Only a description that would grow beyond 500 lines is split, by resource, as in `features/records/`. | `features/webhook/webhook.openapi.ts` | `openapi-colocation` |
| An MCP tool calls the same interactor as the page and the route. | `features/mcp-tools/webhook.mcp-tools.ts` | `mcp-docs-fidelity`, `mcp-tool-descriptions` |
| Exactly one decorator on the class says who may call it: `@TenantInteractor`, `@SystemInteractor`, `@OperatorInteractor` or `@OperatorReadInteractor`. The checks in `core` that run inside another interactor carry none. | `features/webhook/get-webhooks.interactor.ts` | `interactor-error-contract`, `operator-access-boundary` |
| Input from outside passes a Zod schema on the method: `@Validate` for a read, `@Write` for a change. | `features/webhook/upsert-webhook.interactor.ts` | `request-interactor-validation` |
| A check that needs the database is a `precheck` and answers with the path of the field, so the form shows it there. | `features/webhook/upsert-webhook.interactor.ts` | review |
| The answer passes an output schema: `@ValidateOutput`, or `output` in `@Write`. | `features/webhook/get-webhooks.interactor.ts` | review |
| A change runs in one transaction on the interactor, and a returned failure rolls it back. Mail, jobs and calls to others wait for `afterCommit`. | `core/decorators/transaction-runner.ts` | `interactor-error-contract` |
| An expected failure is returned as `Validated<T>` through `fail` or one of its kinds (`failNotFound`, `failConflict` and the others), never thrown. | `core/validation/interactor-failure-server.ts` | `interactor-error-contract`, `docs-failure-kinds` |
| Every query carries the workspace. A method that leaves it out is named `…Unscoped` or `…CompanyWide`, one that throws `…OrThrow`. | `features/webhook/prisma-webhook.repository.ts` | `tenant-write-scoping`, `raw-sql-tenancy`, `repo-naming` |
| After a change the interactor publishes one event and listeners react to it. Nobody calls a listener directly. | `features/webhook/upsert-webhook.interactor.ts` | review |
| A scheduled route asks `cronRequestRefusal` first, then starts a system interactor or a workflow. | `app/api/cron/free-plan/route.ts` | review |
| Nothing calls `revalidatePath`: the store takes the answer of the action or asks again. | `components/data-view/use-data-view-sync.ts` | review |

## Screens and client state

| Rule | Copy | Checked by |
| --- | --- | --- |
| A page is a server component. `"use client"` starts at the view, as low as possible. | `app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhooks-page-view.tsx` | `page-state-contract` |
| A server file renders an observed component through `serverRenderedClient`, never directly. Otherwise a refresh throws away what the visitor typed. | `core/utils/server-rendered-client.ts` | `server-rendered-client-roots` |
| State with more than one field lives in a store beside its component, on `BaseStore`, `BaseFormStore`, `BaseModalStore` or `BaseDataViewStore`, with an explicit `makeObservable` list. What can be calculated is a getter. | `app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhook-modal.store.ts` | review |
| A form is a store plus fields from `components/forms`, bound by `id`. Each field finds its own mistakes in the error tree, also inside lists and nested objects, shows them in words below and names them in `aria-describedby`. | `app/[locale]/(entry)/auth/signin/sign-in.store.tsx` | `form-footer-actions`, `form-field-labels`, `field-error-association` |
| While a form is being saved its text fields are read-only and keep the cursor. On a touch device they are locked, so that the keyboard closes. A field outside of an `AppForm` takes both from `useSavingLock`. | `components/forms/use-form-field.ts` | review |
| Filters, sorting, page and view stand in the address and pass through one pair of functions. | `core/utils/get-params.ts` | `data-view-surface-registry` for the pages, otherwise review |
| A change shown before the server agrees keeps the old value and puts it back, with a message, when the answer is no. | `app/components/keyboard-shortcuts/keyboard-shortcuts.store.ts` | review |
| The server page delivers the first data. A later request takes a number, and an answer with an old number is dropped. | `app/[locale]/(protected)/w/[workspace]/inbox/components/thread-records.store.ts` | `technical-id-loading-contract` for the screens it names, otherwise review |
| A click that starts work goes through `runUserAction`, so a failure is always seen. | `core/errors/report-application-error.ts` | `user-action-boundary` for calls a component starts with "void", otherwise review |
| After a server action the app leaves a page through `leavePage` or `reloadPage`, never through `window.location`. The browser cuts off what is still on its way, and while the next page is coming that is no error. Only the public form keeps `window.location`: its answer carries no page, and "back" has to show that it was sent. | `core/browser/leaving-page.ts` | `leaving-a-page` |
| A public page takes type, corners, cards and motion from the `mk-*` classes and `--mk-*` tokens, and from plain utilities where none fits. The documentation keeps the type of the app. | `styles/marketing.css` | `public-vocabulary` |
| A page below `(static)` ships no Zod, no database code and only the texts it uses. Of these pages only the docs ship a store library, for their sidebar. | `i18n/message-scopes.ts` | `static-client-graph`, `message-scopes` |
| A card of a public page that leads to another page is `LinkCard`. Its heading holds the only link, and the link covers the whole card. | `components/marketing/link-card.tsx` | `acquisition-ui-contract` |
| Every article stands in exactly one topic of the blog, and the page that shall answer a search and the pages on its subject link to each other: in the text, or with four, six or eight `relatedHrefs`. A whole family of pages leads to its overview through `OverviewLinks`, and an overview shows its own related pages through `RelatedSection`. A new article gets its topic in `blog-topics.ts`, and a new page of such a subject its row in the test. | `components/marketing/overview-hrefs.ts` | `blog-topics`, `owner-links`, `related-links` |
| Text that opens and closes on a public page is a `Disclosure`, a native `<details>`: a crawler reads what is closed, it works before the page is hydrated, and nothing jumps while the page loads. | `components/shared/disclosure.tsx` | `faq-component` for the questions, otherwise review |
| A large title of a public page (`mk-hero`, `mk-display`) that comes from a content file goes through `HeadingText` (`TwoToneTitle` does it already), which keeps a short word with a hyphen on one line. | `components/marketing/heading-text.tsx` | review |
| Facts of a public page that stand in a row with dots between them are `FactLine`, which breaks between two facts only. | `components/marketing/fact-line.tsx` | review |
| A public page that shows its path does so with `Breadcrumbs`. The structured data come from the same list, so both name the same pages. | `app/[locale]/(static)/blog/[slug]/page.tsx` | review |
| A long text (article, legal page, docs) gets its size, line height and width from its paragraphs and lists, never from the frame around them. | `components/docs/markdown-base-components.tsx` | `acquisition-ui-contract` |
| A page that shows one form or one booking to somebody without an account (sign-in, sign-up, public form, booking page) stands on a small store and gets only its own texts. | `app/stores/visitor.store.ts` | `entry-client-graph`, `message-scopes` |
| A page that mounts neither the app shell nor a shell of the public pages hands out its own texts in its layout. | `app/[locale]/(protected)/connect-agent/layout.tsx` | `message-scopes` |
| Work that can wait until a page is loaded and quiet goes through `whenPageRests`. The function it returns calls the work off when the component leaves. | `core/utils/when-page-rests.ts` | review |
| Loading, empty, filtered empty and error are one switch over a named page state. The skeleton has the shape of the page. | `components/page-state/page-state.tsx` | `page-state-contract`, which names the views that are an exception |
| A turning circle is `Spinner`, which says a word to a screen reader, or `ButtonSpinner` beside a text that says it already. An icon that turns itself takes `SPIN_CLASS`. All three stand still for somebody who asked for less motion. | `components/ui/spinner.tsx` | `design-unification` |
| A date or number that depends on the reader is written only after hydration, through `useHydratedIntlStore`. The app writes the month of a date as a word (`formatDescriptiveShortDate`, `formatDescriptiveShortDateTime`); figures alone appear only where a date field is set to them. Start and end of an appointment or a range field go through `formatDateRange` or `formatDateTimeRange`, sizes of files through `formatFileSize`. | `core/stores/use-hydrated-intl-store.ts` | `hydration-safe-intl` |
| A dialog, drawer or menu is one of the shared parts and takes focus, safe areas and height limits from there. Its title says what is open, by its name where it has one. A window that starts with something to fill in names that field in `initialFocus`. | `components/modal/app-modal.tsx` | `design-system`, `overlay-contract`, `drawer-side` |
| A window that only one page opens belongs to that page: the view makes its store (`register: false`), makes it known with `useModalRegistration` and draws the window beside the layout with the store as a prop. So the window closes when the page is left, and nothing of it stays behind. | `app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/role/roles-page-view.tsx` | `workspace-client-graph` for what every page loads, otherwise review |
| The buttons of a side window stand at the bottom of the window, however much its content grows: its body is a flex column that the card fills (`bodyClassName`). | `app/[locale]/(protected)/w/[workspace]/configure/components/model-change-sheet.tsx` | `overlay-contract` |
| The last part of the path in the top bar is the first-level heading of a page in the app. The page itself has none. Only a page that cannot be shown names itself and says so with `useHeadedByPage`. | `app/components/app-topbar.tsx` | `page-heading` |
| Every page of the app names its browser tab with `pageTitle` and the text of its heading; the few that keep the title of the app stand in `PAGES_WITHOUT_OWN_TITLE`. A page that shows one record or conversation puts that name first with `openedTitle`, and `useOpenedTitle` follows the name while the page is open. | `core/navigation/next/page-title.ts` | the test beside the pages |
| Below `sm` a list shows rows, no table. Its page says in `phoneRow` which column is the status and which ones stand below the name. | `app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhooks-page-view.tsx` | `design-system` |
| A cell of a list stays the same component while the list is open. A new cell function throws away the control in it, with the focus, with the text of an open cell and with a click that has begun. So what a column hook gets from outside is stable, a function handed to it as well, and state that changes per row is read inside the cell. | `app/[locale]/(protected)/w/[workspace]/automations/components/automation-switch.tsx` | `design-system` for functions written into the call, otherwise review |
| A settings page is one column, `SettingsPage`, with a `SettingsPanel` for each section. | `components/shared/settings-panel.tsx` | `settings-area-and-contact-values` |
| The mark that shows where the keyboard is comes from the shared classes, never from a component's own. | `components/ui/focus-line.ts` | `focus-mark`, `control-contrast` |
| Whoever moves an entry with the keyboard hears its name and its new place: a list that can be sorted hands `useSortableAnnouncements` to its `DndContext`. | `components/shared/use-sortable-announcements.ts` | `drag-announcements` |
| Choices in a row that show no panel of their own are no tabs. They say so with `controls: false`, otherwise a screen reader is sent to a panel that does not exist. | `app/components/notifications/notifications-panel.tsx` | `radix-id-references` |
| A focus set after a frame or an answer goes through `lateFocus`, after a removal through `useFocusAfterRemoval`. It moves only if nobody has gone on to another place meanwhile, so whoever writes keeps the cursor. | `components/ui/late-focus.ts` | review |

## Everywhere

| Rule | Copy | Checked by |
| --- | --- | --- |
| Server code reads a setting from `env`, which refuses a value of the wrong form. What a production server cannot run without is checked when it starts, in `core/config/start-refusal.ts`, and not when it is built. The edition is `env.APP_MODE`, in the browser `rootStore.appMode` or, where there is no store, `data-app-mode` on the document. The address never says it. | `env.ts` | `env-config` for the list of settings, otherwise review |
| Our name, domain and addresses stand in one file, and everything else imports them from there. | `core/config/brand.ts` | `site-config-single-source` for the domain and the addresses, otherwise review |
| A secret is sealed with a binding and compared in constant time. | `core/security/secret-box.ts` | review |
| Minutes, hours and days in milliseconds come from one file. A test may write them by hand, and so may the runner package, which cannot import that file. A date without a reader's time zone names its zone. | `core/utils/date.ts` | ESLint with `time-spans`, `hydration-safe-intl` |
| A number a person types is read by one function, which knows the notation of the reader and answers "no number" instead of guessing or taking 0. Where nobody knows the notation (answers to a form, a booking or a webhook, pasted field options), the first comma is the decimal point, `commaAsDecimalPoint` in the same file. A cell of an imported table has its own, `features/data-transfer/spreadsheet/spreadsheet-values.ts`. | `core/utils/localized-number.ts` | `single-number-reader` |
| Texts stand in the message files, one word per action, complete in every language. | `i18n/locales/en.json` | `i18n-parity`, `i18n-key-resolution`, `ui-wording` |
| The locale in an address is put in and taken out by one file, never by hand. | `i18n/locale-paths.ts` | `locale-registry` for the functions, their use: review |
| An address that goes for good gets a line in the list of retired routes and leads to its successor for ever. | `core/seo/route-aliases.ts` | `sitemap-membership`, `sitemap-reachability` |
| A mail is a template with example data, listed in the preview inventory. | `components/emails/booking-email.tsx` | review |
| `EmailService` sends every mail and words the sender; how it leaves the server is a transport, which a test replaces by a plain object. Only a production server with a key gets the one that sends. | `features/email/resend-mail.transport.ts` | review |
| Scheduled and long work is a workflow in the registry, started through `BackgroundTaskService` after the commit. Each step may run twice. | `workflows/deliver-webhook.ts` | `di-boundaries`, `workflow-sandbox-imports`; that a step may run twice: review |
| An unexpected error goes to `captureException`, an event to `logRuntimeEvent`. Both remove personal data. `console` stands only in the files that the test names. | `core/observability/server.ts` | `runtime-console`, `error-report-paths` |
| What a plan includes stands in the plan catalogue, and an interactor asks the entitlement service for it. A page may ask for the free plan to choose what it shows. | `ee/subscription/entitlement.service.ts` | `hosted-ai-pricing-contract` |
| Generated files are built by an `area:generate` script and never edited. The CI job `static` fails when they are old. | `core/openapi/openapi-spec.ts` | review |
| Visits are counted on the production deployment only, without personal parts of the address. | `components/shared/site-analytics.tsx` | review |

## Tests

| Rule | Copy | Checked by |
| --- | --- | --- |
| A unit test lies beside the code: `__tests__/<file>.test.ts`. Below `tests/` lie only conventions, browser tests and helpers. | `features/webhook/__tests__/webhook-interactors.test.ts` | `tests-beside-code`, `test-runner-coverage` |
| A test that needs the database ends in `.database.test.ts` and starts with `describeDatabase`, which refuses every address that is not local. | `tests/helpers/database-test.ts` | `database-test-suffix` |
| A test that needs a browser document ends in `.dom.test.ts` or `.dom.test.tsx`. The ending alone puts it into the jsdom project. | `components/ui/__tests__/segmented-control.dom.test.tsx` | `dom-test-suffix` |
| An interactor test runs the real decorators. Only the user, the environment and the ports are replaced, ports by plain objects. | `tests/helpers/interactor-test-setup.ts` | review |
| A repository test runs against PostgreSQL. Its data is invented and lives in a workspace of its own. | `features/webhook/__tests__/webhook-deliveries-by-webhook.database.test.ts` | `database-test-suffix` |
| A convention test reads the code through `walk.ts` and `module-graph.ts`, has a small example that must fail, and an exception list that only shrinks. | `tests/conventions/dependency-direction.test.ts` | `exception-membership` |
| How a rule of several repositories finds a violation stands in `tests/conventions/rules/`, with its small examples in `__tests__/`. The folders, names and exceptions of this product stay in the convention test that calls it. | `tests/conventions/rules/interactor-contract.ts` | `interactor-error-contract` |
| A browser test describes one journey, `<journey>.spec.ts`; steps used twice are functions beside it. It runs against a production build and cannot reach the outside. | `tests/e2e/record-filters.spec.ts` | `e2e-durations` |
| A repaired mistake brings a test that fails without the repair. What else a change must bring is the table "Minimum proof per change". | `docs/engineering/making-a-product-change.md` | review |
| A test checks behaviour. It does not repeat the class names or the code of a component. | `components/forms/__tests__/form-field-errors.test.ts` | review |

## Two answers, one counts

| Question | Copy | Not for new code |
| --- | --- | --- |
| How is a change decorated? | `@Write` | `@Validate`, `@Transaction` and `@ValidateOutput` by hand, because their order can be wrong |
| What does a read return? | `Validated<T>` | `Promise<{ ok: true; data }>` or no type |
| Which check stands behind a server action? | `@Validate`: a wrong input is an answer | `@Enforce`, which throws and is for calls from our own server code |
| Does an interactor name the port or the class? | The port, so a test can pass a plain object | The concrete `Prisma…Repo` |
| Where is a store made? | The view makes it with `useState(() => new XStore(…))`; the root store keeps what two areas use or what must survive leaving a page | A getter in `app/stores/root.store.ts` for a store of one area |
| How is the number of a request called? | `generation` | `request`, `sequence` |
| Is the browser ready? | `useClientReady` from `core/utils/use-client-ready.ts` | A copy of it, or a flag that an effect sets: it is one drawing late on every step inside the app |

## Design

Fill says which plane, a border says where it ends, a thin wash says state. Colour is the brand or a status, never decoration. Tokens, variants and the marketing visual system are described in [Frontend engineering](./frontend.md#design-system).

- Three planes: canvas, page, raised. Nothing one can press is darker at rest than the surface under it; darker means disabled.
- Under the pointer: the hover wash. A control with a ground of its own keeps it and takes the wash on top (`bg-secondary-hover`, `bg-background-hover`, `bg-input-background-hover`, `bg-card-hover`); one without takes `bg-hover`. Never the wash in place of the ground. What is chosen takes `bg-selected`. A wash is thin already, so it is taken as it is and never as `bg-accent/50`.
- Text in a status colour uses the text colour of that status. `text-destructive` does so by itself; the others are `text-success-soft-foreground`, `text-warning-soft-foreground` and `text-info-soft-foreground`. The signal colours are for icons and fills.
- Sizes, corners, shadows and layers are a step of the scale (`w-88`, `text-micro`) or a token. `tests/conventions/design-steps.test.ts` names the step that a number in square brackets stands for (`h-[22px]` is `h-5.5`) and counts the sizes, corners and shadows that still have one. A new one needs a reason in the pull request.
- One main button per view (`default`), neutral ones `secondary`, in bars `ghost`, in text `link`. Red is for the final delete, as an outline on the button that asks first, never for the way back from an error page.
- On a phone at most two buttons stand beside the title of the page, the others in the menu "More actions", in the same order. `components/shared/top-bar-action-buttons.tsx` sees to that when a page hands its actions over as data.
- New code never builds a button, field, table, dialog or menu by hand where a shared part exists.
- A field has a label, shows its mistake in words below it, and names both hint and mistake with `aria-describedby`.
- Before something is lost, `ConfirmDialog` asks: the name of the thing, Cancel at the left, the verb at the right.
- One can always see where the keyboard is. What opens by a press takes the keyboard, and Escape gives it back to the button that opened it. A switch that saves takes `pending`, not `disabled`: a disabled control loses the focus.
- A click has an area of 24 px, however small the thing looks. `components/ui/hit-area.ts` lays it around it.
- Something new is "New …", in the bar, on the empty page, as the last row of a settings panel and as the title of the dialog. "Add …" is for something that exists already, such as a member or a field.
- An empty page says what will stand here and offers the way to start.
- Every text a person reads is written by us, never by a validator, and never a key.

Before a change to a screen is merged, compare pictures of the touched pages before and after, light and dark, at 1440 and 390 px. A change nobody should see shows no difference. Pictures do not show the keyboard, so go through the page once with the tab key.
