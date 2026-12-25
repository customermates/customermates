# Billing providers: Lemon Squeezy and Stripe

Self-serve plans are sold per seat and month. Prices, limits, the app-owned trial and the plan IDs live in one place, `core/commercial/plan-catalog.ts`; no provider holds a price the catalog does not have. Lemon Squeezy bills today. A Stripe implementation sits beside it, inert until it is configured and switched on.

## The switch

| Setting | Effect |
| --- | --- |
| `STRIPE_SECRET_KEY` empty | Stripe is inert: no client, `/api/webhooks/stripe` answers 404, nothing routes to Stripe. This is Production's state. |
| `BILLING_PROVIDER` (`lemonsqueezy` default, or `stripe`) | Where **new** checkouts go. Strict: any other value fails at start. |
| A workspace bound to `sub_…` | Portal, refresh, seat sync and webhooks of that workspace go to Stripe, whatever `BILLING_PROVIDER` says. Numeric IDs stay with Lemon Squeezy. |
| `STRIPE_MANAGED_PAYMENTS` | `true` creates Checkout Sessions with `managed_payments[enabled]=true` (Stripe is merchant of record) and drops `automatic_tax` and `tax_id_collection`, which Stripe refuses there. |
| `STRIPE_AUTOMATIC_TAX` | Without Managed Payments: Stripe Tax on, VAT IDs collected, billing address required. |

The binding columns keep their names: `Subscription.lemonSqueezyId` holds the provider subscription ID (numeric for Lemon Squeezy, `sub_…` for Stripe) and `lemonSqueezyVariantId` the variant or Stripe price. No migration was needed; renaming them to provider-neutral names (`@map`) is a later, separate change.

## Stripe pieces

- `ee/subscription/stripe-binding-contract.ts`: `STRIPE_PRICE_ID_*` (the checkout price per offer) and `STRIPE_PRODUCT_ID_*`. A subscription's plan is read from its **product**, because the Lemon Squeezy migration toolkit creates a new Stripe price for every moved subscription.
- `stripe-subscription.ts`: status mapping. `trialing` trial; `active` active, or cancelled while `cancel_at_period_end`; `past_due` pastDue; `unpaid`, `paused`, `incomplete` unPaid; `canceled`, `incomplete_expired` expired. Live (bindable) are `trialing`, `active`, `past_due`. The period end comes from the subscription item (API 2025-03-31 and later).
- `stripe-billing.service.ts`: Checkout (mode subscription, quantity = active plus paused members, workspace signed in session and subscription metadata, at least 31 minutes open, idempotency key per checkout claim, no provider trial), portal session for the subscription's customer, seat changes with `create_prorations`, search by `metadata['company_id']`, and the sync into the workspace row.
- `process-stripe-webhook.interactor.ts` and `app/api/webhooks/stripe/route.ts`: `Stripe-Signature` checked against `STRIPE_WEBHOOK_SECRET` (HMAC-SHA256 of `t.body`, five-minute tolerance, any `v1` during a rotation); events of the other mode are ignored. Each event re-reads the subscription from Stripe and writes that state, so duplicates and reordering are harmless. Events of other products in the shared Stripe account are ignored. An unsigned or forged claim, a second live subscription and a payment for a deleted workspace alert the operator, like the Lemon Squeezy path.
- Plan changes go through the customer portal (configuration created by the catalog script: price switch with `always_invoice`, cancel at period end, invoices, payment method, tax ID). The billing page shows Stripe's steps when the workspace is on Stripe.

## Moving subscribers

Lemon Squeezy's migration toolkit moves card subscriptions to Stripe and sends `subscription_migrated` with the new IDs in `meta.migration`. The Lemon Squeezy route rebinds the workspace from the old ID to the `sub_…` ID, guarded by the old binding; later Lemon Squeezy events for a moved workspace are ignored. The field names under `meta.migration` are not documented, so the route takes the first `sub_…` value it finds there. Fallback: `yarn billing:migration-rebind --mapping report.csv` (prints by default; writes only with `--apply` and `BILLING_REBIND_CONFIRMED=yes`).

## Scripts

| Script | Writes | Use |
| --- | --- | --- |
| `yarn billing:stripe-catalog --tax-behavior exclusive\|inclusive` | nothing | Checks the bound prices against the plan catalog. |
| `… --create --base-url ORIGIN` | test mode only | Finds or creates products (tax code `txcd_10103001`), prices (`lookup_key` `customermates_<plan>_monthly_eur`) and a portal configuration, prints the bindings. A live key is refused unless `--live` and `STRIPE_CATALOG_LIVE_CONFIRMED=yes`. |
| `yarn billing:migration-dry-run [--mapping report.csv] [--json] [--offline]` | nothing (READ ONLY transaction) | What would happen to each bound workspace: toolkit moves it, PayPal must subscribe again, lapses before the shutdown, already on Stripe, check by hand. |
| `yarn billing:migration-rebind --mapping report.csv` | only with `--apply` | Fallback binding after the toolkit moved subscriptions, through the same guarded write as the webhook. Runs with the environment of the app. |

## Tests

- Unit: `ee/subscription/__tests__/stripe-*.test.ts`, `process-stripe-webhook.interactor.test.ts`, `lemon-squeezy-migration.test.ts`, `migration-plan.test.ts`, `moved-subscription-rebind.database.test.ts`, `billing-switch.test.ts`, `app/api/webhooks/stripe/__tests__/route.test.ts`. The signature test cross-checks against Stripe's own library.
- Stripe test mode: `STRIPE_CONTRACT_SECRET_KEY=sk_test_… yarn vitest run ee/subscription/__tests__/stripe-test-mode.contract.test.ts` after the catalog script created the test catalog. It creates one `send_invoice` subscription (no payment, no `invoice.paid`, no Checkout Session, so the shared sandbox's website webhooks receive nothing they listen to), exercises reads, seats, portal, cancellation and real event payloads through the route, and deletes the customer. Skipped without the key.
- Browser, switch on: `CRM_E2E_BILLING_PROVIDER=stripe yarn test:e2e tests/e2e/workspace-billing-stripe.spec.ts` starts the server with a local fake Stripe API behind the network guard (`tests/e2e/local-stripe-provider.mjs`). The spec is skipped in the normal matrix, which keeps proving the Lemon Squeezy path with the switch off.
