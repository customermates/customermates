import "dotenv/config";

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { getSubscription, lemonSqueezySetup } from "@lemonsqueezy/lemonsqueezy.js";
import { Client } from "pg";
import { z } from "zod";

import { SUBSCRIPTION_MOVE } from "@/constants/legal-documents";
import { DomainEvent } from "@/core/types/domain-event";
import {
  parseLemonSqueezyBindings,
  type LemonSqueezyBindingEnvironment,
} from "@/ee/subscription/lemon-squeezy-binding-contract";
import {
  migrationStep,
  migrationSummary,
  parseMigrationMapping,
  toolkitMayStart,
  type LemonSqueezyFacts,
  type MigrationWorkspace,
} from "@/ee/subscription/migration-plan";

const USAGE = `Prints what the move from Lemon Squeezy to Stripe would do to each paying workspace. Reads only.

  yarn billing:migration-dry-run [--mapping report.csv [--ls-column NAME] [--stripe-column NAME]] [--json] [--offline]

DATABASE_URL names the database to read (a READ ONLY transaction). LEMONSQUEEZY_API_KEY and the
LEMONSQUEEZY_VARIANT_ID_* bindings read each subscription from Lemon Squeezy; --offline skips Lemon Squeezy.
--mapping reads the subscription mapping report of the Lemon Squeezy migration toolkit.`;

const NO_TERMS_VERSION = "9999-12-31";

const ProviderAttributes = z.looseObject({
  status: z.string(),
  payment_processor: z.string().nullish(),
  variant_id: z.number().nullish(),
  renews_at: z.string().nullish(),
  ends_at: z.string().nullish(),
  test_mode: z.boolean().nullish(),
  first_subscription_item: z.looseObject({ quantity: z.number().nullish() }).nullish(),
});

const WorkspaceRow = z.object({
  companyId: z.string(),
  workspaceName: z.string().nullable(),
  plan: z.string(),
  status: z.string(),
  quantity: z.number().nullable(),
  subscriptionId: z.string().nullable(),
  variantId: z.string().nullable(),
  currentPeriodEnd: z.date().nullable(),
  activeMembers: z.coerce.number(),
  moveAccepted: z.boolean(),
});

const WORKSPACES_SQL = `
  SELECT s."companyId", c.name AS "workspaceName", s.plan::text AS plan, s.status::text AS status, s.quantity,
         s."lemonSqueezyId" AS "subscriptionId", s."lemonSqueezyVariantId" AS "variantId", s."currentPeriodEnd",
         (SELECT count(*) FROM "User" u WHERE u."companyId" = s."companyId" AND u.status = 'active') AS "activeMembers",
         EXISTS (SELECT 1 FROM "EventLog" e
                  WHERE e."companyId" = s."companyId" AND e.kind = $1
                    AND e.payload->>'movedSubscriptionId' = s."lemonSqueezyId"
                    AND e.payload->'versions'->>'terms' >= $2) AS "moveAccepted"
    FROM "Subscription" s
    JOIN "Company" c ON c.id = s."companyId"
   WHERE s."lemonSqueezyId" IS NOT NULL
   ORDER BY c.name NULLS LAST, s."companyId"`;

function date(value: string | null | undefined): Date | null {
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}

async function readWorkspaces(databaseUrl: string): Promise<MigrationWorkspace[]> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    const { rows } = await client.query(WORKSPACES_SQL, [
      DomainEvent.LEGAL_DOCUMENTS_ACCEPTED,
      SUBSCRIPTION_MOVE?.termsVersion ?? NO_TERMS_VERSION,
    ]);
    await client.query("ROLLBACK");
    return rows.map((row) => WorkspaceRow.parse(row));
  } finally {
    await client.end();
  }
}

async function readProvider(subscriptionId: string): Promise<LemonSqueezyFacts | null | "unreadable"> {
  const result = await getSubscription(subscriptionId);
  if (result.error) return result.statusCode === 404 ? null : "unreadable";
  const attributes = ProviderAttributes.parse(
    (result.data as { data?: { attributes?: unknown } } | null)?.data?.attributes,
  );
  return {
    status: attributes.status,
    paymentProcessor: attributes.payment_processor ?? null,
    variantId: attributes.variant_id ? String(attributes.variant_id) : null,
    quantity: attributes.first_subscription_item?.quantity ?? null,
    renewsAt: date(attributes.renews_at),
    endsAt: date(attributes.ends_at),
    testMode: Boolean(attributes.test_mode),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      mapping: { type: "string" },
      "ls-column": { type: "string" },
      "stripe-column": { type: "string" },
      json: { type: "boolean", default: false },
      offline: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const apiKey = process.env.LEMONSQUEEZY_API_KEY;
  if (!values.offline && !apiKey) throw new Error("LEMONSQUEEZY_API_KEY is required unless --offline is given");

  const bindings = parseLemonSqueezyBindings(
    Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.startsWith("LEMONSQUEEZY_VARIANT_ID_")),
    ) as LemonSqueezyBindingEnvironment,
  );
  const mapping = values.mapping
    ? parseMigrationMapping(readFileSync(values.mapping, "utf8"), {
        lemonSqueezy: values["ls-column"],
        stripe: values["stripe-column"],
      })
    : new Map<string, string>();
  if (apiKey && !values.offline) lemonSqueezySetup({ apiKey });

  const workspaces = await readWorkspaces(databaseUrl);
  const steps = [];
  for (const workspace of workspaces) {
    const provider =
      values.offline || !workspace.subscriptionId || workspace.subscriptionId.startsWith("sub_")
        ? "unreadable"
        : await readProvider(workspace.subscriptionId);
    steps.push(
      migrationStep({
        workspace,
        provider,
        offerOfVariant: (variantId) => bindings.byVariant.get(variantId) ?? null,
        movedTo: workspace.subscriptionId ? (mapping.get(workspace.subscriptionId) ?? null) : null,
      }),
    );
  }

  const summary = migrationSummary(steps);
  const mayStart = !values.offline && toolkitMayStart(summary);
  if (values.json) {
    console.log(JSON.stringify({ summary, toolkitMayStart: mayStart, steps }, null, 2));
    return;
  }
  for (const step of steps) {
    const name = step.workspaceName ?? "(unnamed)";
    console.log(`${step.action.padEnd(26)} ${name} [${step.companyId}] ${step.subscriptionId ?? ""}`);
    for (const note of step.notes) console.log(`${" ".repeat(27)}- ${note}`);
  }
  console.log("\nSummary:", JSON.stringify(summary));
  console.log(
    mayStart
      ? "The toolkit may start: administrator-must-accept and check-by-hand are both 0."
      : "Do not start the toolkit: administrator-must-accept and check-by-hand must both be 0 in a run that reads Lemon Squeezy.",
  );
  console.log("Nothing was written.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Migration dry run failed");
  process.exitCode = 1;
});
