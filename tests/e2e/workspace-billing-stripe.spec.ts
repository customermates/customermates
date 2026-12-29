import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";
import type { Client as Database } from "pg";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { appPath, appUrlPattern } from "./app-paths";
import { cloudOnly, collectPageErrors, expect, test } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";
import { localStripePrices, localStripeWebhookSecret } from "./local-stripe-provider.mjs";
import { rowOpener } from "./record-rows";
import {
  billingWithStripe,
  changeStripeSubscription,
  completedCheckout,
  deliverStripeEvent,
  failedInvoice,
  postStripeEvent,
  startStripeSubscription,
  stripeCheckoutsFor,
  stripePortalSessionsFor,
  stripeSubscription,
  stubStripePages,
} from "./stripe";
import { choosePlan } from "./workspace-setup";
import { clickHydrated } from "./workspace-switching";

cloudOnly("Plans, checkout and the trial exist in the cloud only");
test.skip(!billingWithStripe, "Runs with the billing switch on: CRM_E2E_BILLING_PROVIDER=stripe");

type StoredSubscription = {
  status: string;
  plan: string;
  lemonSqueezyId: string | null;
  lemonSqueezyVariantId: string | null;
  quantity: number | null;
  currentPeriodEnd: Date | null;
};

async function subscriptionOf(database: Database, companyId: string): Promise<StoredSubscription> {
  const { rows } = await database.query<StoredSubscription>(
    'SELECT status::text,plan::text,"lemonSqueezyId","lemonSqueezyVariantId",quantity,"currentPeriodEnd" FROM "Subscription" WHERE "companyId"=$1',
    [companyId],
  );
  if (rows.length !== 1) throw new Error("The workspace subscription is missing");
  return rows[0];
}

async function awaitFirstPlan(database: Database, companyId: string) {
  await database.query(
    'UPDATE "Subscription" SET status=\'expired\',"trialEndDate"=NULL,"currentPeriodEnd"=NULL,"lemonSqueezyId"=NULL,"lemonSqueezyVariantId"=NULL,quantity=NULL WHERE "companyId"=$1',
    [companyId],
  );
}

async function expectBilling(page: Page, slug: string, plan: string, status: string, seats: number) {
  const expectedUrl = appUrlPattern(slug, "/settings/billing$");
  if (!expectedUrl.test(page.url())) await page.goto(appPath(slug, "/settings/billing"));
  await expect(page).toHaveURL(expectedUrl);
  const planField = page.getByRole("textbox", { name: englishMessages.Subscription.plan, exact: true });
  await expect(planField).toContainText(plan);
  await expect(planField).toContainText(status);
  await expect(page.getByRole("textbox", { name: englishMessages.Subscription.quantity, exact: true })).toHaveText(
    String(seats),
  );
}

async function approveMember(page: Page, slug: string, name: string, status: "Active" | "Inactive") {
  await page.goto(appPath(slug, "/settings/members"));
  await clickHydrated(rowOpener(page, name));
  const member = page.getByRole("dialog", { name, exact: true });
  if (status === "Active") {
    await member.locator("#member-modal-role").click();
    await page.getByRole("option", { name: "Admin", exact: true }).click();
  }
  await member.locator("#member-modal-status").click();
  await page.getByRole("option", { name: status, exact: true }).click();
  await member.getByRole("button", { name: "Save", exact: true }).click();
  await expect(member).not.toBeVisible();
}

test("with Stripe on, a workspace goes from sign-up to paid through a signed checkout, once, however often Stripe delivers", async ({
  page,
  request,
  database,
  workspace,
}, testInfo) => {
  test.setTimeout(240_000);
  const errors = collectPageErrors(page);
  const { baseUrl } = localE2eEnvironment();
  await awaitFirstPlan(database, workspace.companyId);
  const visited = await stubStripePages(page);

  await page.goto(appPath(workspace.slug, "/dashboard"));
  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/subscription-expired$"));
  await choosePlan(page, "Business");
  await expect.poll(() => stripeCheckoutsFor(workspace.companyId).length).toBe(1);
  const [checkout] = stripeCheckoutsFor(workspace.companyId);
  await expect(page).toHaveURL(checkout.url);
  expect(visited).toEqual([checkout.url]);
  expect(checkout).toMatchObject({
    price: localStripePrices.business,
    quantity: 1,
    clientReferenceId: workspace.companyId,
    successUrl: `${baseUrl}${appPath(workspace.slug, "/settings/billing")}`,
    cancelUrl: `${baseUrl}${appPath(workspace.slug, "/settings/billing")}`,
    metadata: { company_id: workspace.companyId, company_signature: expect.stringMatching(/^[0-9a-f]{64}$/) },
    automaticTax: "true",
    taxIdCollection: "true",
    managedPayments: null,
    idempotencyKey: expect.stringMatching(new RegExp(`^checkout:${workspace.companyId}:\\d+$`)),
  });
  expect(checkout.subscriptionMetadata).toEqual(checkout.metadata);
  expect(checkout.expiresAt * 1000 - Date.now()).toBeGreaterThan(29 * 60 * 1000);

  await page.goto(checkout.successUrl as string);
  await expect(page.locator("#settings-billing-payment-pending")).toContainText(
    englishMessages.CheckoutPending.descriptionStripe,
  );
  await page.screenshot({ path: testInfo.outputPath("stripe-payment-pending.png"), fullPage: true });

  const paid = startStripeSubscription(workspace.companyId, "business", 1);
  const forged = await postStripeEvent(
    request,
    "checkout.session.completed",
    completedCheckout(checkout, paid.id),
    "whsec_wrong",
  );
  expect(forged.status()).toBe(401);
  expect((await subscriptionOf(database, workspace.companyId)).status).toBe("expired");

  await deliverStripeEvent(request, "checkout.session.completed", completedCheckout(checkout, paid.id));
  const activated = await subscriptionOf(database, workspace.companyId);
  expect(activated).toMatchObject({
    status: "active",
    plan: "business",
    lemonSqueezyId: paid.id,
    lemonSqueezyVariantId: localStripePrices.business,
    quantity: 1,
  });
  for (const type of ["customer.subscription.created", "customer.subscription.updated", "invoice.paid"]) {
    const object = type === "invoice.paid" ? { ...failedInvoice(paid), status: "paid" } : paid;
    await deliverStripeEvent(request, type, object);
    expect(await subscriptionOf(database, workspace.companyId)).toEqual(activated);
  }
  await deliverStripeEvent(request, "checkout.session.completed", completedCheckout(checkout, paid.id));
  expect(await subscriptionOf(database, workspace.companyId)).toEqual(activated);

  await expectBilling(page, workspace.slug, "Business", "Active", 1);
  await expect(page.locator("#settings-billing-manage")).toContainText(englishMessages.Subscription.manageBilling);
  await page.screenshot({ path: testInfo.outputPath("stripe-billing-active.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("with Stripe on, upgrade and downgrade open Stripe's portal with Stripe's steps and the plan follows the subscription", async ({
  page,
  request,
  database,
  workspace,
}, testInfo) => {
  test.setTimeout(240_000);
  const errors = collectPageErrors(page);
  const paid = startStripeSubscription(workspace.companyId, "starter", 1);
  await deliverStripeEvent(request, "customer.subscription.created", paid);
  await expectBilling(page, workspace.slug, "Starter", "Active", 1);

  const visited = await stubStripePages(page);
  const change = page.locator("#settings-billing-plan-change");
  await expect(change).toContainText(
    englishMessages.Subscription.changeStripe.billingNote.replace(
      "{billing}",
      englishMessages.Subscription.manageBilling,
    ),
  );
  await clickHydrated(change.locator('[data-plan="max"] button[data-direction="upgrade"]'));
  const steps = page.getByRole("alertdialog", {
    name: englishMessages.Subscription.changeStripe.title.replace("{plan}", "Max"),
  });
  await expect(steps.getByRole("listitem")).toHaveText([
    englishMessages.Subscription.changeStripe.stepPlan,
    englishMessages.Subscription.changeStripe.stepSelect.replace("{plan}", "Max"),
    englishMessages.Subscription.changeStripe.stepConfirm,
  ]);
  await page.screenshot({ path: testInfo.outputPath("stripe-plan-change-steps.png"), fullPage: true });
  await steps.getByRole("button", { name: englishMessages.Subscription.changeStripe.open }).click();
  await expect.poll(() => stripePortalSessionsFor(paid.customer as string).length).toBe(1);
  const [portal] = stripePortalSessionsFor(paid.customer as string);
  expect(portal.configuration).toBe("bpc_e2elocal");
  await expect(page).toHaveURL(portal.url);
  expect(visited).toEqual([portal.url]);

  await deliverStripeEvent(
    request,
    "customer.subscription.updated",
    changeStripeSubscription(paid.id, { plan: "max" }),
  );
  expect(await subscriptionOf(database, workspace.companyId)).toMatchObject({
    status: "active",
    plan: "max",
    lemonSqueezyVariantId: localStripePrices.max,
  });
  await expectBilling(page, workspace.slug, "Max", "Active", 1);

  await deliverStripeEvent(
    request,
    "customer.subscription.updated",
    changeStripeSubscription(paid.id, { plan: "starter" }),
  );
  expect(await subscriptionOf(database, workspace.companyId)).toMatchObject({ status: "active", plan: "starter" });
  await page.reload();
  await expectBilling(page, workspace.slug, "Starter", "Active", 1);
  expect(errors).toEqual([]);
});

test("with Stripe on, approving and deactivating a member changes the billed seats on the Stripe subscription", async ({
  page,
  request,
  database,
  workspace,
}) => {
  test.setTimeout(240_000);
  const errors = collectPageErrors(page);
  const paid = startStripeSubscription(workspace.companyId, "pro", 1);
  await deliverStripeEvent(request, "customer.subscription.created", paid);
  const pendingId = randomUUID();
  await database.query(
    'INSERT INTO "User" (id,"companyId",email,"firstName","lastName",status,"agreeToTerms","onboardingWizardCompletedAt","updatedAt") VALUES ($1,$2,$3,\'Mara\',\'Lind\',\'pendingAuthorization\',true,NOW(),NOW())',
    [pendingId, workspace.companyId, `mara-${pendingId}@example.test`],
  );

  await approveMember(page, workspace.slug, "Mara Lind", "Active");
  await expect.poll(() => stripeSubscription(paid.id).items.data[0].quantity).toBe(2);
  await approveMember(page, workspace.slug, "Mara Lind", "Inactive");
  await expect
    .poll(() => stripeSubscription(paid.id).quantityUpdates)
    .toEqual([
      { quantity: 2, proration: "create_prorations" },
      { quantity: 1, proration: "create_prorations" },
    ]);

  await deliverStripeEvent(request, "customer.subscription.updated", stripeSubscription(paid.id));
  expect(await subscriptionOf(database, workspace.companyId)).toMatchObject({ quantity: 1, plan: "pro" });
  expect(errors).toEqual([]);
});

test("with Stripe on, a cancelled subscription runs to its period end and a failed payment marks the workspace past due", async ({
  page,
  request,
  database,
  workspace,
}) => {
  test.setTimeout(240_000);
  const errors = collectPageErrors(page);
  const paid = startStripeSubscription(workspace.companyId, "business", 1);
  await deliverStripeEvent(request, "customer.subscription.created", paid);

  const failing = changeStripeSubscription(paid.id, { status: "past_due" });
  await deliverStripeEvent(request, "invoice.payment_failed", failedInvoice(failing));
  expect(await subscriptionOf(database, workspace.companyId)).toMatchObject({ status: "pastDue", plan: "business" });

  await deliverStripeEvent(
    request,
    "customer.subscription.updated",
    changeStripeSubscription(paid.id, { status: "active", cancelAtPeriodEnd: true }),
  );
  const cancelled = await subscriptionOf(database, workspace.companyId);
  expect(cancelled).toMatchObject({ status: "cancelled", plan: "business" });
  expect(cancelled.currentPeriodEnd?.getTime()).toBe(paid.items.data[0].current_period_end * 1000);
  await expectBilling(page, workspace.slug, "Business", "Cancelled", 1);

  await deliverStripeEvent(
    request,
    "customer.subscription.deleted",
    changeStripeSubscription(paid.id, { status: "canceled", endedAt: new Date() }),
  );
  expect(await subscriptionOf(database, workspace.companyId)).toMatchObject({
    status: "expired",
    lemonSqueezyId: paid.id,
  });
  expect(errors).toEqual([]);
});

test("with Stripe on, Refresh finds an ended subscription and the plan cards start a new one", async ({
  page,
  request,
  database,
  workspace,
}, testInfo) => {
  test.setTimeout(240_000);
  const errors = collectPageErrors(page);
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const first = startStripeSubscription(workspace.companyId, "business", 1, { createdAt: yesterday });
  await deliverStripeEvent(request, "customer.subscription.created", first);
  await expectBilling(page, workspace.slug, "Business", "Active", 1);
  await expect(page.locator("#settings-billing-plan-picker")).toHaveCount(0);

  const ended = changeStripeSubscription(first.id, { status: "canceled", endedAt: new Date() });
  await clickHydrated(page.locator("#settings-billing-refresh"));
  await expect.poll(async () => (await subscriptionOf(database, workspace.companyId)).status).toBe("expired");
  await expect(page.locator("#settings-billing-plan-picker")).toBeVisible();
  const afterRefresh = await subscriptionOf(database, workspace.companyId);
  expect(afterRefresh.lemonSqueezyId).toBe(first.id);
  await deliverStripeEvent(request, "customer.subscription.deleted", ended);
  expect(await subscriptionOf(database, workspace.companyId)).toEqual(afterRefresh);

  await page.goto(appPath(workspace.slug, "/settings/billing"));
  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/subscription-expired$"));
  await expect(page.locator("#settings-billing-plan-picker")).toBeVisible();

  await database.query('UPDATE "Subscription" SET "trialEndDate"=$2 WHERE "companyId"=$1', [
    workspace.companyId,
    yesterday,
  ]);
  await page.goto(appPath(workspace.slug, "/settings/billing"));
  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/settings/billing$"));
  await expect(page.locator("#settings-billing-plan-picker")).toBeVisible();
  await expect(page.locator("#settings-billing-refresh")).toBeVisible();
  await expect(page.locator("#settings-billing-manage")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("stripe-billing-ended.png"), fullPage: true });

  await stubStripePages(page);
  await choosePlan(page, "Pro");
  await expect.poll(() => stripeCheckoutsFor(workspace.companyId).length).toBe(1);
  const [checkout] = stripeCheckoutsFor(workspace.companyId);
  expect(checkout).toMatchObject({ price: localStripePrices.pro, quantity: 1 });
  await expect(page).toHaveURL(checkout.url);

  const second = startStripeSubscription(workspace.companyId, "pro", 1);
  await deliverStripeEvent(request, "checkout.session.completed", completedCheckout(checkout, second.id));
  expect(await subscriptionOf(database, workspace.companyId)).toMatchObject({
    status: "active",
    plan: "pro",
    lemonSqueezyId: second.id,
  });
  await deliverStripeEvent(request, "customer.subscription.deleted", ended, { ignored: true });
  await expectBilling(page, workspace.slug, "Pro", "Active", 1);
  await expect(page.locator("#settings-billing-plan-picker")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("with Stripe on, events of the shared account's other products and of test mode change nothing", async ({
  request,
  database,
  workspace,
}) => {
  const before = await subscriptionOf(database, workspace.companyId);
  const website = await postStripeEvent(request, "checkout.session.completed", {
    id: "cs_site",
    object: "checkout.session",
    mode: "payment",
    metadata: {},
  });
  expect(await website.json()).toEqual({ ignored: true });
  const wrongSecret = await postStripeEvent(
    request,
    "invoice.paid",
    { id: "in_x", object: "invoice" },
    localStripeWebhookSecret("other"),
  );
  expect(wrongSecret.status()).toBe(401);
  expect(await subscriptionOf(database, workspace.companyId)).toEqual(before);
});
