import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { PermissionService } from "@/core/base/permission.service";
import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";
import { DomainEvent } from "@/features/event/domain-events";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createTestMessagingRepo } from "@/tests/helpers/messaging-repository";

import { SweepEmailPresenceInteractor } from "../../ingest/backfill/sweep-email-presence.interactor";
import { PrismaConnectedAccountRepo } from "../../persistence/prisma-connected-account.repository";
import { PrismaUnipileWebhookRepo } from "../../persistence/prisma-unipile-webhook.repository";
import { PrismaThreadRecordsRepo } from "../../thread-records/prisma-thread-records.repository";
import { ProcessEmailDeleteWebhookInteractor } from "../email/process-email-delete-webhook.interactor";
import { ProcessEmailNewWebhookInteractor } from "../email/process-email-new-webhook.interactor";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("an email the provider reports as deleted, then lists again, keeps its history", () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const companyId = randomUUID();
  const accountId = randomUUID();
  const ownerId = randomUUID();
  const unipileAccountId = `unipile-${accountId}`;
  const folders = [
    { id: "F_INBOX", name: "INBOX", role: "INBOX", totalCount: null, unreadCount: null },
    { id: "F_REFERENZ", name: "Referenz", role: null, totalCount: null, unreadCount: null },
  ];
  const account = {
    id: accountId,
    companyId,
    unipileAccountId,
    provider: "mail",
    status: "ok",
    emailAddress: "owner@example.test",
    sentFolderIds: [],
    folders,
  };
  const accountRepo = { findAccountByUnipileIdUnscoped: () => Promise.resolve(account) };
  const publish = vi.fn().mockResolvedValue(undefined);

  const newEmail = () =>
    new ProcessEmailNewWebhookInteractor(createTestMessagingRepo(), accountRepo as never, { publish } as never, () => ({
      synchronize: () => Promise.resolve(),
    }));
  const deleteEmail = () =>
    new ProcessEmailDeleteWebhookInteractor(
      createTestMessagingRepo(),
      accountRepo as never,
      { publish } as never,
      {
        listEmails: () => Promise.resolve({ data: [] }),
        listFolderEmails: () => Promise.resolve({ data: [] }),
      } as never,
      { countRecentEmailDeletesUnscoped: () => Promise.resolve(1) } as never,
    );

  function received(emailId: string, receivedAt: Date) {
    return {
      type: "email.new" as const,
      account_id: unipileAccountId,
      receivedAt,
      payload: {
        email: {
          id: emailId,
          message_id: `<${emailId}@example.test>`,
          thread_id: `thread-${emailId}`,
          subject: "A test for Customermates",
          body: "Could you try our router?",
          date: "2026-11-24T15:51:30.000Z",
          folders: ["F_REFERENZ"],
          from: [{ email: "vendor@example.test", display_name: "Vendor" }],
          to: [{ email: "owner@example.test", display_name: "Owner" }],
        },
      },
    };
  }

  const deleted = (emailId: string) => ({
    type: "email.delete" as const,
    account_id: unipileAccountId,
    payload: { email: { id: emailId }, folder_id: "F_REFERENZ" },
  });

  async function stored(emailId: string) {
    const { rows } = await client.query<{ id: string; folderIds: string[]; isHidden: boolean }>(
      'SELECT id, "folderIds", "isHidden" FROM "MessagingMessage" WHERE "connectedAccountId" = $1 AND "unipileMessageId" = $2',
      [accountId, emailId],
    );
    return rows;
  }

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, CURRENT_TIMESTAMP)', [companyId]);
    await client.query(
      'INSERT INTO "User" ("id", "email", "firstName", "lastName", "companyId", "updatedAt") VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)',
      [ownerId, `keeps-history-${ownerId}@example.com`, "History", "Owner", companyId],
    );
    await client.query(
      'INSERT INTO "ConnectedAccount" ("id", "companyId", "userId", "provider", "unipileAccountId", "status", "folders", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)',
      [accountId, companyId, ownerId, "mail", unipileAccountId, "ok", JSON.stringify(folders)],
    );
  });

  afterAll(async () => {
    await client.query('DELETE FROM "Company" WHERE "id" = $1', [companyId]);
    await client.end();
  });

  it("hides the email instead of deleting it, and brings it back silently when the provider lists it again", async () => {
    const emailId = `mail-${randomUUID()}`;
    publish.mockClear();
    await runWithoutTenant(() => newEmail().invoke(received(emailId, new Date(Date.now() - 1000))));
    const [original] = await stored(emailId);
    expect(original).toMatchObject({ folderIds: ["F_REFERENZ"], isHidden: false });

    await runWithoutTenant(() => deleteEmail().invoke(deleted(emailId)));

    expect(await stored(emailId)).toEqual([{ id: original.id, folderIds: [], isHidden: true }]);
    expect(publish.mock.calls.map(([event]) => event)).toEqual([
      DomainEvent.MESSAGING_EMAIL_RECEIVED,
      DomainEvent.MESSAGING_EMAIL_DELETED,
    ]);

    await runWithoutTenant(() => deleteEmail().invoke(deleted(emailId)));
    expect(publish).toHaveBeenCalledTimes(2);

    await runWithoutTenant(() => newEmail().invoke(received(emailId, new Date())));

    expect(await stored(emailId)).toEqual([{ id: original.id, folderIds: ["F_REFERENZ"], isHidden: false }]);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it("brings a hidden email back in the presence sweep when another folder lists it under a new id", async () => {
    const emailId = `mail-${randomUUID()}`;
    publish.mockClear();
    await runWithoutTenant(() => newEmail().invoke(received(emailId, new Date(Date.now() - 1000))));
    const [original] = await stored(emailId);
    await runWithoutTenant(() => deleteEmail().invoke(deleted(emailId)));
    expect(await stored(emailId)).toEqual([{ id: original.id, folderIds: [], isHidden: true }]);

    await client.query(
      `UPDATE "MessagingMessage" SET "createdAt" = NOW() - INTERVAL '1 hour', "updatedAt" = NOW() - INTERVAL '1 hour' WHERE id = $1`,
      [original.id],
    );
    const listings: Record<string, { id: string; message_id: string }[]> = {
      F_INBOX: [{ id: `${emailId}-inbox`, message_id: `<${emailId}@example.test>` }],
      F_REFERENZ: [],
    };
    const service = {
      listFolders: () =>
        Promise.resolve({
          data: Object.keys(listings).map((id) => ({ id })),
          total_count: Object.keys(listings).length,
        }),
      listFolderEmails: ({ folderId }: { folderId: string }) =>
        Promise.resolve({ data: listings[folderId] ?? [], next_cursor: null }),
    };
    const sweeper = new SweepEmailPresenceInteractor(
      new PrismaConnectedAccountRepo(
        new PermissionService(),
        new PrismaUnipileWebhookRepo(),
        new PrismaBillingUsageRepo(),
      ),
      service as never,
      createTestMessagingRepo(),
      new PrismaThreadRecordsRepo(),
    );
    let cursor: string | null = null;
    for (;;) {
      const result = await sweeper.invoke({ connectedAccountId: accountId, cursor });
      if (result.done) {
        expect(result.complete).toBe(true);
        break;
      }
      cursor = result.nextCursor;
    }

    expect(await stored(emailId)).toEqual([{ id: original.id, folderIds: ["F_INBOX"], isHidden: false }]);
    expect(publish).toHaveBeenCalledTimes(2);
  });
});
