import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { getGetWebhookDeliveriesInteractor, getUpsertWebhookInteractor } from "@/core/di";
import { runWithTenant } from "@/core/decorators/tenant-context";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { interactorFailureCodes, interactorFailureKind } from "@/core/validation/validation.utils";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

const EVENT = "messaging.message.received";
const PAYLOAD = { connectedAccountId: randomUUID(), threadId: randomUUID(), provider: "whatsapp" };

describeDatabase("outgoing webhooks need read access to the data their events send", () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const companyId = randomUUID();
  const inboxRoleId = randomUUID();
  const apiOnlyRoleId = randomUUID();
  const inboxUserId = randomUUID();
  const apiOnlyUserId = randomUUID();
  const eventId = randomUUID();
  const API_PERMISSIONS = [
    { resource: "api", action: "readAll" },
    { resource: "api", action: "create" },
    { resource: "api", action: "update" },
  ] as const;
  const INBOX_PERMISSIONS = [...API_PERMISSIONS, { resource: "inboxMessages", action: "readAll" }] as const;

  function tenantUser(id: string, roleId: string, permissions: ReadonlyArray<{ resource: string; action: string }>) {
    const base = createMockUser({ id, companyId, roleId });
    return createMockUser({
      id,
      companyId,
      roleId,
      role: {
        ...(base.role as NonNullable<typeof base.role>),
        id: roleId,
        isSystemRole: false,
        permissions: permissions.map((permission, index) => ({ id: `p-${index}`, ...permission })) as never,
      },
    });
  }

  const inboxUser = tenantUser(inboxUserId, inboxRoleId, INBOX_PERMISSIONS);
  const apiOnlyUser = tenantUser(apiOnlyUserId, apiOnlyRoleId, API_PERMISSIONS);

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, CURRENT_TIMESTAMP)', [companyId]);
    for (const [id, name] of [
      [inboxRoleId, "Inbox reader"],
      [apiOnlyRoleId, "API only"],
    ] as const) {
      await client.query(
        `INSERT INTO "UserRole" ("id", "name", "companyId", "updatedAt") VALUES ($1, $2, $3, CURRENT_TIMESTAMP)`,
        [id, name, companyId],
      );
    }
    for (const [roleId, permissions] of [
      [inboxRoleId, INBOX_PERMISSIONS],
      [apiOnlyRoleId, API_PERMISSIONS],
    ] as const) {
      for (const { resource, action } of permissions) {
        await client.query(
          `INSERT INTO "RolePermission" ("id", "roleId", "companyId", "resource", "action")
           VALUES ($1, $2, $3, $4::"Resource", $5::"Action")`,
          [randomUUID(), roleId, companyId, resource, action],
        );
      }
    }
    for (const [id, roleId] of [
      [inboxUserId, inboxRoleId],
      [apiOnlyUserId, apiOnlyRoleId],
    ] as const) {
      await client.query(
        `INSERT INTO "User" ("id", "email", "firstName", "lastName", "companyId", "roleId", "status", "updatedAt")
         VALUES ($1, $2, 'Webhook', 'Member', $3, $4, 'active'::"Status", CURRENT_TIMESTAMP)`,
        [id, `${id}@example.invalid`, companyId, roleId],
      );
    }
    await client.query(
      `INSERT INTO "EventLog" ("companyId", "id", "subjectKind", "subjectId", "kind", "payload")
       VALUES ($1, $2, 'messaging', $3, $4, $5::jsonb)`,
      [companyId, eventId, randomUUID(), EVENT, JSON.stringify(PAYLOAD)],
    );
  });

  afterAll(async () => {
    await client.query('DELETE FROM "Company" WHERE "id" = $1', [companyId]);
    await client.end();
  });

  it("refuses a member without inbox read access a webhook for messaging events", async () => {
    const result = await runWithTenant(apiOnlyUser, () =>
      getUpsertWebhookInteractor().invoke({ url: "https://hooks.example.com/new", events: [EVENT] }),
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(interactorFailureKind(result.error)).toBe("authorization");
    expect(interactorFailureCodes(result.error)).toEqual([CustomErrorCode.permissionDenied]);
    expect(result.error.issues[0].path).toEqual(["events", 0]);
    const stored = await client.query('SELECT 1 FROM "Webhook" WHERE "companyId" = $1 AND "url" = $2', [
      companyId,
      "https://hooks.example.com/new",
    ]);
    expect(stored.rowCount).toBe(0);
  });

  it("refuses changing the address of a messaging webhook to a member without inbox read access", async () => {
    const created = await runWithTenant(inboxUser, () =>
      getUpsertWebhookInteractor().invoke({ url: "https://hooks.example.com/kept", events: [EVENT] }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const result = await runWithTenant(apiOnlyUser, () =>
      getUpsertWebhookInteractor().invoke({ id: created.data.id, url: "https://hooks.example.com/elsewhere" }),
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(interactorFailureKind(result.error)).toBe("authorization");
    expect(result.error.issues[0].path).toEqual(["events"]);
    const stored = await client.query('SELECT "url" FROM "Webhook" WHERE "companyId" = $1 AND "id" = $2', [
      companyId,
      created.data.id,
    ]);
    expect(stored.rows[0].url).toBe("https://hooks.example.com/kept");
  });

  it("shows a messaging payload in the delivery log only to members who may read the inbox", async () => {
    const webhookId = randomUUID();
    const deliveryId = randomUUID();
    await client.query(
      `INSERT INTO "Webhook" ("id", "url", "events", "companyId", "updatedAt")
       VALUES ($1, 'https://hooks.example.com/log', ARRAY[$2], $3, CURRENT_TIMESTAMP)`,
      [webhookId, EVENT, companyId],
    );
    await client.query(
      `INSERT INTO "WebhookDelivery" ("id", "url", "companyId", "event", "requestBody", "webhookId", "eventId")
       VALUES ($1, 'https://hooks.example.com/log', $2, $3, '{}'::jsonb, $4, $5)`,
      [deliveryId, companyId, EVENT, webhookId, eventId],
    );
    const bodyFor = async (user: typeof inboxUser) => {
      const result = await runWithTenant(user, () => getGetWebhookDeliveriesInteractor().invoke({}));
      expect(result.ok).toBe(true);
      return result.ok ? result.data.items.find((item) => item.id === deliveryId)?.requestBody : undefined;
    };

    expect(await bodyFor(inboxUser)).toMatchObject({ event: EVENT, data: PAYLOAD });
    expect(await bodyFor(apiOnlyUser)).toBeNull();
  });
});
