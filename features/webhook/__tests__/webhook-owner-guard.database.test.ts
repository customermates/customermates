import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createTestWebhookOwnerGuard } from "@/tests/helpers/record-delivery";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("pausing a webhook for its owner on PostgreSQL", () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const companyId = randomUUID();
  const formerOwnerId = randomUUID();
  const newOwnerId = randomUUID();
  const webhookId = randomUUID();

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, CURRENT_TIMESTAMP)', [companyId]);
    for (const id of [formerOwnerId, newOwnerId]) {
      await client.query(
        'INSERT INTO "User" ("id", "email", "firstName", "lastName", "companyId", "updatedAt") VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)',
        [id, `${id}@example.com`, "Person", "Example", companyId],
      );
    }
    await client.query(
      `INSERT INTO "Webhook" ("id", "companyId", "ownerUserId", "url", "events", "updatedAt")
       VALUES ($1, $2, $3, 'https://hooks.example.com/stale', ARRAY['messaging.message.received'], CURRENT_TIMESTAMP)`,
      [webhookId, companyId, formerOwnerId],
    );
  });

  afterAll(async () => {
    await client.query('DELETE FROM "Webhook" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "User" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "Company" WHERE "id" = $1', [companyId]);
    await client.end();
  });

  it("leaves a webhook running when it was taken over after its owner check", async () => {
    await client.query('UPDATE "Webhook" SET "ownerUserId" = $2 WHERE "id" = $1', [webhookId, newOwnerId]);

    const paused = await runWithoutTenant(() =>
      createTestWebhookOwnerGuard().pause(companyId, [{ id: webhookId, ownerUserId: formerOwnerId }], "ownerInactive"),
    );

    expect(paused).toEqual([]);
    const { rows } = await client.query('SELECT "enabled", "pausedReason" FROM "Webhook" WHERE "id" = $1', [webhookId]);
    expect(rows[0]).toEqual({ enabled: true, pausedReason: null });
  });

  it("pauses a webhook that still has the owner it checked", async () => {
    const paused = await runWithoutTenant(() =>
      createTestWebhookOwnerGuard().pause(companyId, [{ id: webhookId, ownerUserId: newOwnerId }], "ownerAccessLost"),
    );

    expect(paused).toEqual([webhookId]);
    const { rows } = await client.query('SELECT "enabled", "pausedReason" FROM "Webhook" WHERE "id" = $1', [webhookId]);
    expect(rows[0]).toEqual({ enabled: false, pausedReason: "ownerAccessLost" });
  });
});
