import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { getCompanyRepo } from "@/core/di";
import { describeDatabase, getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import {
  newStripeSubscriptionId,
  stripeSubscriptionObject,
  stripeTestBindings,
} from "@/tests/helpers/stripe-subscription";

import { rebindMovedSubscription } from "../moved-subscription-rebind";
import { parseStripeBindings } from "../stripe-binding-contract";
import { StripeBillingService } from "../stripe-billing.service";

describeDatabase("binding a workspace to its moved Stripe subscription on PostgreSQL", { timeout: 60_000 }, () => {
  const client = new Client({ connectionString: getLocalDatabaseTestUrl() ?? undefined });
  const companyId = randomUUID();
  const lemonSqueezyId = `9${Date.now()}`;
  const stripeId = newStripeSubscriptionId();
  const retrieve = vi.fn();
  const stripe = new StripeBillingService(
    getCompanyRepo(),
    { subscriptions: { retrieve } } as never,
    { managedPayments: false, automaticTax: false, portalConfigurationId: undefined },
    () => parseStripeBindings(stripeTestBindings),
  );

  const rebind = (apply: boolean, from = lemonSqueezyId) =>
    rebindMovedSubscription(getCompanyRepo(), stripe, { lemonSqueezyId: from, stripeId, apply });

  async function stored() {
    const { rows } = await client.query<Record<string, unknown>>(
      'SELECT "lemonSqueezyId","lemonSqueezyVariantId",status::text,plan::text,quantity FROM "Subscription" WHERE "companyId"=$1',
      [companyId],
    );
    return rows[0];
  }

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" ("id","name","updatedAt") VALUES ($1,$2,CURRENT_TIMESTAMP)', [
      companyId,
      "Moved workspace",
    ]);
    await client.query(
      'INSERT INTO "Subscription" ("id","companyId","status","plan","updatedAt") VALUES ($1,$2,\'active\',\'pro\',CURRENT_TIMESTAMP)',
      [randomUUID(), companyId],
    );
  });

  beforeEach(async () => {
    retrieve.mockResolvedValue(stripeSubscriptionObject({ id: stripeId, plan: "business", quantity: 3 }));
    await client.query(
      'UPDATE "Subscription" SET "lemonSqueezyId"=$2,"lemonSqueezyVariantId"=\'1\',plan=\'pro\',quantity=1 WHERE "companyId"=$1',
      [companyId, lemonSqueezyId],
    );
    await client.query('UPDATE "Company" SET "deletingAt"=NULL WHERE "id"=$1', [companyId]);
  });

  afterAll(async () => {
    await client.query('DELETE FROM "Company" WHERE "id"=$1', [companyId]);
    await client.end();
  });

  it("prints the plan and writes nothing without apply", async () => {
    await expect(rebind(false)).resolves.toEqual({
      outcome: "planned",
      line: `would bind ${companyId}: ${lemonSqueezyId} -> ${stripeId}, pro -> business, active, 3 seats`,
    });
    expect(await stored()).toMatchObject({ lemonSqueezyId, plan: "pro", quantity: 1 });
  });

  it("writes binding, price, plan and seats of the moved subscription", async () => {
    await expect(rebind(true)).resolves.toMatchObject({ outcome: "bound" });
    expect(await stored()).toEqual({
      lemonSqueezyId: stripeId,
      lemonSqueezyVariantId: stripeTestBindings.STRIPE_PRICE_ID_BUSINESS,
      status: "active",
      plan: "business",
      quantity: 3,
    });
    await expect(rebind(true)).resolves.toMatchObject({ outcome: "unknownSubscription" });
  });

  it("leaves a workspace alone whose binding changed while Stripe answered", async () => {
    retrieve.mockImplementation(async () => {
      await client.query('UPDATE "Subscription" SET "lemonSqueezyId"=$2 WHERE "companyId"=$1', [companyId, "777"]);
      return stripeSubscriptionObject({ id: stripeId, plan: "business", quantity: 3 });
    });

    await expect(rebind(true)).resolves.toMatchObject({ outcome: "changedMeanwhile" });
    expect(await stored()).toMatchObject({ lemonSqueezyId: "777", plan: "pro", quantity: 1 });
  });

  it("leaves a workspace alone that is being deleted", async () => {
    await client.query('UPDATE "Company" SET "deletingAt"=CURRENT_TIMESTAMP WHERE "id"=$1', [companyId]);

    await expect(rebind(true)).resolves.toMatchObject({ outcome: "changedMeanwhile" });
    expect(await stored()).toMatchObject({ lemonSqueezyId, plan: "pro" });
  });

  it("skips a product that is no plan and an unknown Lemon Squeezy subscription", async () => {
    retrieve.mockResolvedValue(
      stripeSubscriptionObject({ id: stripeId, productId: "prod_other", priceId: "price_other" }),
    );

    await expect(rebind(true)).resolves.toMatchObject({ outcome: "unknownProduct" });
    await expect(rebind(true, "404404")).resolves.toMatchObject({ outcome: "unknownSubscription" });
    expect(await stored()).toMatchObject({ lemonSqueezyId, plan: "pro" });
  });
});
