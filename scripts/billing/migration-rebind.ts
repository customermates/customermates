import "dotenv/config";

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { Client } from "pg";
import Stripe from "stripe";

import { parseMigrationMapping } from "@/ee/subscription/migration-plan";
import {
  parseStripeBindings,
  stripeOfferOf,
  STRIPE_PRICE_ENV_KEYS,
  STRIPE_PRODUCT_ENV_KEYS,
  type StripeBindingEnvironment,
} from "@/ee/subscription/stripe-binding-contract";
import { stripeSubscriptionState } from "@/ee/subscription/stripe-subscription";

const USAGE = `Fallback of the cut-over runbook: binds workspaces whose Lemon Squeezy subscription the toolkit moved to
Stripe, when the subscription_migrated webhook did not. Prints the plan by default and writes nothing.

  yarn billing:migration-rebind --mapping report.csv [--ls-column NAME] [--stripe-column NAME] [--apply]

--apply writes only with BILLING_REBIND_CONFIRMED=yes, and only rows still bound to the moved Lemon Squeezy ID.`;

async function main() {
  const { values } = parseArgs({
    options: {
      mapping: { type: "string" },
      "ls-column": { type: "string" },
      "stripe-column": { type: "string" },
      apply: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help || !values.mapping) {
    console.log(USAGE);
    return;
  }
  const databaseUrl = process.env.DATABASE_URL;
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!databaseUrl || !key) throw new Error("DATABASE_URL and STRIPE_SECRET_KEY are required");
  const apply = values.apply && process.env.BILLING_REBIND_CONFIRMED === "yes";
  if (values.apply && !apply) throw new Error("--apply needs BILLING_REBIND_CONFIRMED=yes");

  const bindings = parseStripeBindings(
    Object.fromEntries(
      [...Object.values(STRIPE_PRICE_ENV_KEYS), ...Object.values(STRIPE_PRODUCT_ENV_KEYS)].map((name) => [
        name,
        process.env[name],
      ]),
    ) as StripeBindingEnvironment,
  );
  const mapping = parseMigrationMapping(readFileSync(values.mapping, "utf8"), {
    lemonSqueezy: values["ls-column"],
    stripe: values["stripe-column"],
  });
  const stripe = new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "Customermates rebind" } });
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    let bound = 0;
    for (const [lemonSqueezyId, stripeId] of mapping) {
      const { rows } = await client.query<{ companyId: string; plan: string }>(
        'SELECT "companyId", plan::text AS plan FROM "Subscription" WHERE "lemonSqueezyId" = $1',
        [lemonSqueezyId],
      );
      const workspace = rows[0];
      if (!workspace) {
        console.log(`skip ${lemonSqueezyId} -> ${stripeId}: no workspace holds the Lemon Squeezy subscription`);
        continue;
      }
      const state = stripeSubscriptionState(await stripe.subscriptions.retrieve(stripeId));
      const offer = stripeOfferOf(bindings, state);
      if (!offer) {
        console.log(
          `skip ${workspace.companyId}: ${stripeId} is on product ${state.productId ?? "none"}, no plan product`,
        );
        continue;
      }
      const line = `${workspace.companyId}: ${lemonSqueezyId} -> ${stripeId}, ${workspace.plan} -> ${offer.plan}, ${state.status}, ${state.quantity ?? "?"} seats`;
      if (!apply) {
        console.log(`would bind ${line}`);
        continue;
      }
      const result = await client.query(
        `UPDATE "Subscription"
            SET "lemonSqueezyId" = $3, "lemonSqueezyVariantId" = $4, status = $5::"SubscriptionStatus",
                plan = $6::"SubscriptionPlan", quantity = COALESCE($7, quantity),
                "currentPeriodEnd" = COALESCE($8, "currentPeriodEnd"), "updatedAt" = now()
          WHERE "companyId" = $1 AND "lemonSqueezyId" = $2`,
        [
          workspace.companyId,
          lemonSqueezyId,
          stripeId,
          state.priceId,
          state.status,
          offer.plan,
          state.quantity ?? null,
          state.currentPeriodEnd ?? null,
        ],
      );
      bound += result.rowCount ?? 0;
      console.log(`${result.rowCount ? "bound" : "changed meanwhile, skipped"} ${line}`);
    }
    console.log(apply ? `\n${bound} workspaces bound.` : "\nNothing was written.");
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Rebind failed");
  process.exitCode = 1;
});
