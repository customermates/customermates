import { createHmac, randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { appApiPath, appPath } from "./app-paths";
import { localWebhookSecret } from "./local-email-provider.mjs";
import { providerRemovals } from "./provider-accounts";
import { addBrowserWorkspace } from "./workspace";
import { e2eAppMode, setActiveWorkspace } from "./workspace-switching";

test.skip(e2eAppMode() !== "cloud", "Channels connect only in the cloud");

function postWebhook(page: Page, payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", localWebhookSecret).update(`${timestamp}.${body}`).digest("hex");
  return page.request.post("/api/webhooks/unipile/v2", {
    headers: {
      "content-type": "application/json",
      "unipile-signature": `t=${timestamp},v0=${signature}`,
    },
    data: body,
  });
}

const hostedState = (userId: string, secret = localWebhookSecret) =>
  `${userId}.${createHmac("sha256", secret).update(userId).digest("hex")}`;

test("one mailbox connected in two workspaces receives mail in both and is removed at the provider only with the last one", async ({
  page,
  database,
  workspace,
}) => {
  test.setTimeout(240_000);
  const second = await addBrowserWorkspace(database, workspace, "Second mailbox workspace");
  const unipileAccountId = `e2e_local_imap_${randomUUID()}`;
  const accountRows = () =>
    database.query<{
      id: string;
      companyId: string;
      status: string;
      emailAddress: string | null;
    }>(
      'SELECT id,"companyId",status,"emailAddress" FROM "ConnectedAccount" WHERE "unipileAccountId"=$1 ORDER BY "createdAt"',
      [unipileAccountId],
    );

  for (const userId of [workspace.userId, second.userId]) {
    const added = await postWebhook(page, {
      type: "account.add",
      account_id: unipileAccountId,
      state: hostedState(userId),
    });
    expect(added.status()).toBe(200);
  }

  await expect
    .poll(async () => (await accountRows()).rows.map((row) => [row.companyId, row.emailAddress]), { timeout: 30_000 })
    .toEqual([
      [workspace.companyId, "onboarding-mailbox@example.test"],
      [second.companyId, "onboarding-mailbox@example.test"],
    ]);
  const failedEvents = await database.query(
    `SELECT error FROM "MessagingInboundEvent" WHERE payload->>'account_id'=$1 AND error IS NOT NULL`,
    [unipileAccountId],
  );
  expect(failedEvents.rows).toEqual([]);

  const subject = `Shared mailbox ${randomUUID()}`;
  const emailId = `e2e_email_${randomUUID()}`;
  const received = await postWebhook(page, {
    type: "email.new",
    account_id: unipileAccountId,
    payload: {
      email: {
        id: emailId,
        message_id: `<${emailId}@example.test>`,
        thread_id: `e2e_thread_${randomUUID()}`,
        subject,
        body: "<p>Hello from one mailbox in two workspaces</p>",
        date: new Date().toISOString(),
        from: [{ display_name: "Paula Prospect", email: "paula@prospect.test" }],
        to: [{ display_name: "Mailbox", email: "onboarding-mailbox@example.test" }],
        cc: [],
        bcc: [],
        folders: ["INBOX"],
      },
    },
  });
  expect(received.status()).toBe(200);

  await expect
    .poll(
      async () =>
        (
          await database.query<{ companyId: string }>(
            'SELECT m."companyId" FROM "MessagingMessage" m JOIN "MessagingThread" t ON t.id=m."messagingThreadId" WHERE t.subject=$1 ORDER BY m."companyId"',
            [subject],
          )
        ).rows.map((row) => row.companyId),
      { timeout: 30_000 },
    )
    .toEqual([workspace.companyId, second.companyId].sort());

  for (const target of [second, workspace]) {
    await setActiveWorkspace(database, workspace, target.companyId);
    await page.goto(appPath(target.slug, "/inbox"));
    await expect(page.getByText(subject).first()).toBeVisible({
      timeout: 30_000,
    });
  }

  const [first, other] = (await accountRows()).rows;
  if (!first || !other) throw new Error("Both workspaces should hold the mailbox");
  const firstRemoval = await page.request.delete(
    appApiPath(workspace.slug, `/api/v1/messaging/connected-accounts/${first.id}`),
  );
  expect(firstRemoval.status()).toBe(200);
  expect((await accountRows()).rows.map((row) => row.companyId)).toEqual([second.companyId]);
  expect(providerRemovals([{ unipileAccountId }])).toEqual([0]);

  const lastRemoval = await page.request.delete(
    appApiPath(second.slug, `/api/v1/messaging/connected-accounts/${other.id}`),
  );
  expect(lastRemoval.status()).toBe(200);
  expect((await accountRows()).rows).toEqual([]);
  expect(providerRemovals([{ unipileAccountId }])).toEqual([1]);
});

// The provider answers a hosted connect for credentials it already holds with account.reconnect of the existing
// provider account, not account.add. Our signed state on that event connects the stated member's workspace.
test("a hosted connect that comes back as account.reconnect connects only the workspace of an active signed member", async ({
  page,
  database,
  workspace,
}) => {
  test.setTimeout(240_000);
  const second = await addBrowserWorkspace(database, workspace, "Reconnect target workspace");
  const inactive = await addBrowserWorkspace(database, workspace, "Reconnect inactive member workspace");
  await database.query('UPDATE "User" SET status=\'inactive\' WHERE id=$1', [inactive.userId]);
  const unipileAccountId = `e2e_local_imap_${randomUUID()}`;
  const accountRows = async () =>
    (
      await database.query<{ id: string; companyId: string; userId: string; status: string }>(
        'SELECT id,"companyId","userId",status FROM "ConnectedAccount" WHERE "unipileAccountId"=$1 ORDER BY "createdAt"',
        [unipileAccountId],
      )
    ).rows;
  const deliver = async (payload: Record<string, unknown>) => {
    const response = await postWebhook(page, { account_id: unipileAccountId, ...payload });
    expect(response.status()).toBe(200);
  };
  const eventsSettled = () =>
    expect
      .poll(
        async () =>
          (
            await database.query<{ processed: boolean; error: string | null }>(
              `SELECT processed,error FROM "MessagingInboundEvent" WHERE payload->>'account_id'=$1`,
              [unipileAccountId],
            )
          ).rows.filter((row) => !row.processed || row.error !== null).length,
        { timeout: 30_000 },
      )
      .toBe(0);

  await deliver({ type: "account.add", state: hostedState(workspace.userId) });
  await expect.poll(async () => (await accountRows()).map((row) => row.companyId), { timeout: 30_000 }).toEqual([
    workspace.companyId,
  ]);

  const unsigned = { type: "account.reconnect" };
  const forged = { type: "account.reconnect", state: `${second.userId}.${"0".repeat(64)}` };
  const foreign = { type: "account.reconnect", state: hostedState(second.userId, "another-environment-secret") };
  const notActive = { type: "account.reconnect", state: hostedState(inactive.userId) };
  for (const payload of [unsigned, forged, foreign, notActive]) await deliver(payload);
  await eventsSettled();
  expect((await accountRows()).map((row) => row.companyId)).toEqual([workspace.companyId]);

  await deliver({ type: "account.reconnect", payload: { state: hostedState(second.userId) } });
  await expect
    .poll(async () => (await accountRows()).map((row) => [row.companyId, row.userId, row.status]), { timeout: 30_000 })
    .toEqual([
      [workspace.companyId, workspace.userId, "ok"],
      [second.companyId, second.userId, "ok"],
    ]);

  await deliver({ type: "account.reconnect", state: hostedState(second.userId) });
  await deliver({ type: "account.reconnect", state: hostedState(workspace.userId) });
  await eventsSettled();
  expect((await accountRows()).map((row) => row.companyId)).toEqual([workspace.companyId, second.companyId]);

  await setActiveWorkspace(database, workspace, second.companyId);
  await page.goto(appPath(second.slug, "/settings/connections"));
  await expect(
    page.locator("#connections-inbox [data-connected-account]", { hasText: "onboarding-mailbox@example.test" }),
  ).toHaveAttribute("data-status", "ok", { timeout: 30_000 });

  const [first, other] = await accountRows();
  if (!first || !other) throw new Error("Both workspaces should hold the mailbox");
  const firstRemoval = await page.request.delete(
    appApiPath(workspace.slug, `/api/v1/messaging/connected-accounts/${first.id}`),
  );
  expect(firstRemoval.status()).toBe(200);
  expect((await accountRows()).map((row) => [row.companyId, row.status])).toEqual([[second.companyId, "ok"]]);
  expect(providerRemovals([{ unipileAccountId }])).toEqual([0]);

  const lastRemoval = await page.request.delete(
    appApiPath(second.slug, `/api/v1/messaging/connected-accounts/${other.id}`),
  );
  expect(lastRemoval.status()).toBe(200);
  expect(providerRemovals([{ unipileAccountId }])).toEqual([1]);
});
