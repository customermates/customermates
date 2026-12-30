# Browser suite

The Playwright journeys in this folder run against a production build of the app. How to run them, the targets, the known-failure baseline, flaky tests and the browser diagnostics are described in [Verifying a product change](../../docs/engineering/verifying-a-change.md); what CI runs is in [Making a product change](../../docs/engineering/making-a-product-change.md).

The [Playwright config](../../playwright.config.ts) starts the server through [start-server.ts](start-server.ts) with its own workflow directory, paused hosted AI and the [loopback network guard](network-guard.mjs) (the [live guard](live/live-egress-guard.mjs) for `yarn verify:live`). It never reuses a running server.

## Helper map

Specs are the `*.spec.ts` files. The other files are shared helpers:

| File | Use |
| --- | --- |
| [fixtures.ts](fixtures.ts) | The `test` every spec imports: browser diagnostics, a database client, a fresh synthetic workspace with its `companyId` and `slug`, and a signed-in context |
| [workspace.ts](workspace.ts), [workspace-membership.ts](workspace-membership.ts), [second-user.ts](second-user.ts), [workspace-names.ts](workspace-names.ts) | Create workspaces, logins, memberships and a second user |
| [workspace-setup.ts](workspace-setup.ts), [onboarding-login.ts](onboarding-login.ts), [plan-state.ts](plan-state.ts), [workspace-switching.ts](workspace-switching.ts) | Onboarding, plans and switching between workspaces |
| [sign-up-form.ts](sign-up-form.ts) | Filling and submitting the password sign-up form once it has settled |
| [slow-line.ts](slow-line.ts) | Leaving a page on a slow line: scripts and answers that are cut off, and the check that the old page stays until the next one is there |
| [tabs.ts](tabs.ts) | Switching to another tab and back |
| [app-paths.ts](app-paths.ts), [demo-seed.ts](demo-seed.ts) | Workspace paths and the ids of the seeded demo and team workspaces |
| [api.ts](api.ts), [api-key.ts](api-key.ts), [workspace-credentials.ts](workspace-credentials.ts), [server-actions.ts](server-actions.ts) | REST calls, creating records, API keys and server-action checks |
| [record-rows.ts](record-rows.ts), [item-actions.ts](item-actions.ts), [add-palette.ts](add-palette.ts), [filter-palette.ts](filter-palette.ts), [keyboard-drag.ts](keyboard-drag.ts) | Record lists: rows, row and item menus, the add and filter palettes, keyboard drag |
| [views-menu.ts](views-menu.ts), [view-changes.ts](view-changes.ts), [view-sharing-helpers.ts](view-sharing-helpers.ts) | Saved views and sharing |
| [configure.ts](configure.ts), [calculation-flow.ts](calculation-flow.ts) | Configure and the calculation editor |
| [booking-pages.ts](booking-pages.ts) | Connected calendars, booking pages and bookings seeded straight into the database |
| [layout-checks.ts](layout-checks.ts) | The audited viewport sizes and the checks that nothing pokes out sideways, that no frame cuts a control, that the text of a phone row stays in its row, that a finger can scroll to an element, that small controls take a click in an area of 24 px and that every control shows one whole mark when the keyboard reaches it |
| [popover-keyboard.ts](popover-keyboard.ts) | Opens a popover with the keyboard, walks through it and leaves it with Escape |
| [sidebar.ts](sidebar.ts), [top-bar.ts](top-bar.ts), [trash.ts](trash.ts), [agents-page.ts](agents-page.ts) | Sidebar, the actions of the top bar, Trash and the agents page |
| [search-palette.ts](search-palette.ts) | Opens the search and waits until its field has the focus |
| [consent-bar.ts](consent-bar.ts) | Scrolls a public page until the ad consent bar shows |
| [page-refreshes.ts](page-refreshes.ts) | Follows the refreshes of a page's server data, so a test leaves the page only once they have ended |
| [browser-diagnostics.ts](browser-diagnostics.ts), [browser-noise.ts](browser-noise.ts) | The diagnostics every test fails on, and the browser noise they ignore |
| [transactional-mail.ts](transactional-mail.ts), [social-sign-in.ts](social-sign-in.ts), [lemonsqueezy.ts](lemonsqueezy.ts), [provider-accounts.ts](provider-accounts.ts) | Sent email, social sign-in, Lemon Squeezy and provider accounts |
| `local-*-provider.mjs`, [local-environment.ts](local-environment.ts) | Local stand-ins for the external providers and the environment that points the server at them |
| [known-failures.json](known-failures.json), [durations.json](durations.json) | The known-failure baseline and the recorded durations the matrix balances shards by |

Scale tools for the record engine live in `scripts/record-scale-local.ts` and `scripts/record-scale-engine-local.ts`.
