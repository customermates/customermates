import "dotenv/config";

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { getCompanyRepo, getStripeBillingService } from "@/core/di";
import { parseMigrationMapping } from "@/ee/subscription/migration-plan";
import { rebindMovedSubscription } from "@/ee/subscription/moved-subscription-rebind";

const USAGE = `Fallback of the cut-over runbook: binds workspaces whose Lemon Squeezy subscription the toolkit moved to
Stripe, when the subscription_migrated webhook did not. Prints the plan by default and writes nothing.

  yarn billing:migration-rebind --mapping report.csv [--ls-column NAME] [--stripe-column NAME] [--apply]

--apply writes only with BILLING_REBIND_CONFIRMED=yes, and only rows still bound to the moved Lemon Squeezy ID.
Runs with the environment of the app: DATABASE_URL, STRIPE_SECRET_KEY and the Stripe price and product IDs.`;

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
  const apply = values.apply && process.env.BILLING_REBIND_CONFIRMED === "yes";
  if (values.apply && !apply) throw new Error("--apply needs BILLING_REBIND_CONFIRMED=yes");

  const stripe = getStripeBillingService();
  if (!stripe.isConfigured) throw new Error("STRIPE_SECRET_KEY is required");
  const mapping = parseMigrationMapping(readFileSync(values.mapping, "utf8"), {
    lemonSqueezy: values["ls-column"],
    stripe: values["stripe-column"],
  });

  let bound = 0;
  for (const [lemonSqueezyId, stripeId] of mapping) {
    const result = await rebindMovedSubscription(getCompanyRepo(), stripe, { lemonSqueezyId, stripeId, apply });
    if (result.outcome === "bound") bound += 1;
    console.log(result.line);
  }
  console.log(apply ? `\n${bound} workspaces bound.` : "\nNothing was written.");
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : "Rebind failed");
    process.exit(1);
  },
);
