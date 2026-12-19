import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

const MIGRATION = "20261215120000_webhook_owner";
const migrationsRoot = join(process.cwd(), "prisma/migrations");

function migrationNames() {
  return readdirSync(migrationsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

async function applyMigrations(client: Client, names: string[]) {
  for (const name of names) await client.query(readFileSync(join(migrationsRoot, name, "migration.sql"), "utf8"));
}

async function withTemporaryDatabase<T>(databaseUrl: string, fn: (client: Client) => Promise<T>) {
  const databaseName = `webhook_owner_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: databaseUrl });
  let database: Client | undefined;

  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    const isolatedUrl = new URL(databaseUrl);
    isolatedUrl.pathname = `/${databaseName}`;
    database = new Client({ connectionString: isolatedUrl.toString() });
    await database.connect();
    return await fn(database);
  } finally {
    await database?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await admin.end();
  }
}

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

function requiredDatabaseUrl() {
  if (!databaseUrl) throw new Error("Database tests must be enabled for this test");
  return databaseUrl;
}

async function seedCompany(client: Client) {
  const companyId = randomUUID();
  await client.query(`INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, NOW())`, [companyId]);
  return companyId;
}

async function seedRole(client: Client, companyId: string, isSystemRole: boolean) {
  const roleId = randomUUID();
  await client.query(
    `INSERT INTO "UserRole" ("id", "name", "isSystemRole", "companyId", "updatedAt") VALUES ($1, $2, $3, $4, NOW())`,
    [roleId, isSystemRole ? "Admin" : "Member", isSystemRole, companyId],
  );
  return roleId;
}

async function seedUser(
  client: Client,
  companyId: string,
  roleId: string,
  createdAt: string,
  status: "active" | "inactive" = "active",
) {
  const userId = randomUUID();
  await client.query(
    `INSERT INTO "User" ("id", "email", "firstName", "lastName", "companyId", "roleId", "status", "createdAt", "updatedAt")
     VALUES ($1, $2, 'Webhook', 'Owner', $3, $4, $5::"Status", $6::timestamptz, NOW())`,
    [userId, `${userId}@example.invalid`, companyId, roleId, status, createdAt],
  );
  return userId;
}

async function seedWebhook(client: Client, companyId: string) {
  const webhookId = randomUUID();
  await client.query(
    `INSERT INTO "Webhook" ("id", "url", "events", "companyId", "updatedAt")
     VALUES ($1, 'https://hooks.example.com/existing', ARRAY['messaging.message.received'], $2, NOW())`,
    [webhookId, companyId],
  );
  return webhookId;
}

async function ownerOf(client: Client, webhookId: string) {
  const result = await client.query<{ ownerUserId: string | null }>(
    `SELECT "ownerUserId" FROM "Webhook" WHERE "id" = $1`,
    [webhookId],
  );
  return result.rows[0]?.ownerUserId ?? null;
}

describeDatabase("webhook owner migration", { timeout: 180_000 }, () => {
  it("gives every existing webhook the workspace's first administrator as owner", async () => {
    await withTemporaryDatabase(requiredDatabaseUrl(), async (client) => {
      const names = migrationNames();
      const cut = names.indexOf(MIGRATION);
      expect(cut).toBeGreaterThan(0);
      await applyMigrations(client, names.slice(0, cut));

      const company = await seedCompany(client);
      const adminRole = await seedRole(client, company, true);
      const memberRole = await seedRole(client, company, false);
      await seedUser(client, company, memberRole, "2026-01-01T00:00:00Z");
      const firstAdmin = await seedUser(client, company, adminRole, "2026-02-01T00:00:00Z");
      await seedUser(client, company, adminRole, "2026-03-01T00:00:00Z");
      const webhooks = [await seedWebhook(client, company), await seedWebhook(client, company)];

      const deactivatedFirst = await seedCompany(client);
      const deactivatedRole = await seedRole(client, deactivatedFirst, true);
      await seedUser(client, deactivatedFirst, deactivatedRole, "2026-01-01T00:00:00Z", "inactive");
      const activeAdmin = await seedUser(client, deactivatedFirst, deactivatedRole, "2026-04-01T00:00:00Z");
      const deactivatedWebhook = await seedWebhook(client, deactivatedFirst);

      const onlyInactive = await seedCompany(client);
      const onlyInactiveRole = await seedRole(client, onlyInactive, true);
      const inactiveAdmin = await seedUser(client, onlyInactive, onlyInactiveRole, "2026-01-01T00:00:00Z", "inactive");
      const inactiveWebhook = await seedWebhook(client, onlyInactive);

      const noAdmin = await seedCompany(client);
      await seedUser(client, noAdmin, await seedRole(client, noAdmin, false), "2026-01-01T00:00:00Z");
      const ownerlessWebhook = await seedWebhook(client, noAdmin);

      await applyMigrations(client, names.slice(cut, cut + 1));

      for (const webhookId of webhooks) expect(await ownerOf(client, webhookId)).toBe(firstAdmin);
      expect(await ownerOf(client, deactivatedWebhook)).toBe(activeAdmin);
      expect(await ownerOf(client, inactiveWebhook)).toBe(inactiveAdmin);
      expect(await ownerOf(client, ownerlessWebhook)).toBeNull();

      await applyMigrations(client, names.slice(cut + 1));
      expect(await ownerOf(client, deactivatedWebhook)).toBe(activeAdmin);
    });
  });
});
