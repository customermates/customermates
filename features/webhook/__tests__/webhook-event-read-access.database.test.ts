import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  getEventService,
  getGetWebhookDeliveriesInteractor,
  getRecordRecipientReader,
  getUpsertWebhookInteractor,
  getWebhookDeliveryRepo,
  getWebhookOwnerGuard,
} from "@/core/di";
import { runWithTenant, runWithoutTenant } from "@/core/decorators/tenant-context";
import { DomainEvent } from "@/features/event/domain-events";
import { DeliverWebhookInteractor, WEBHOOK_OWNER_PAUSE_MESSAGES } from "../deliver-webhook.interactor";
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
  const ownerRoleId = randomUUID();
  const ownerUserId = randomUUID();
  const leaverRoleId = randomUUID();
  const leaverUserId = randomUUID();
  const reviewedRoleId = randomUUID();
  const reviewedUserId = randomUUID();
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
  const ownerUser = tenantUser(ownerUserId, ownerRoleId, INBOX_PERMISSIONS);
  const leaverUser = tenantUser(leaverUserId, leaverRoleId, INBOX_PERMISSIONS);
  const reviewedUser = tenantUser(reviewedUserId, reviewedRoleId, INBOX_PERMISSIONS);

  const post = vi.fn(() => Promise.resolve({ success: true, statusCode: 200, responseMessage: "OK" }));
  const deliverWebhook = new DeliverWebhookInteractor(
    getWebhookDeliveryRepo(),
    getRecordRecipientReader(),
    { post },
    getWebhookOwnerGuard(),
  );

  async function queueDelivery(webhookId: string, url: string) {
    const deliveryId = randomUUID();
    await client.query(
      `INSERT INTO "WebhookDelivery" ("id", "url", "companyId", "event", "requestBody", "webhookId", "eventId")
       VALUES ($1, $2, $3, $4, '{}'::jsonb, $5, $6)`,
      [deliveryId, url, companyId, EVENT, webhookId, eventId],
    );
    return runWithoutTenant(() => deliverWebhook.invoke({ companyId, deliveryId }));
  }

  async function storedWebhook(webhookId: string) {
    const result = await client.query<{ enabled: boolean; pausedReason: string | null; ownerUserId: string | null }>(
      'SELECT "enabled", "pausedReason", "ownerUserId" FROM "Webhook" WHERE "id" = $1',
      [webhookId],
    );
    return result.rows[0];
  }

  async function createAs(user: typeof inboxUser, url: string) {
    const created = await runWithTenant(user, () => getUpsertWebhookInteractor().invoke({ url, events: [EVENT] }));
    if (!created.ok) throw new Error("the webhook could not be created");
    return created.data;
  }

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, CURRENT_TIMESTAMP)', [companyId]);
    for (const [id, name] of [
      [inboxRoleId, "Inbox reader"],
      [apiOnlyRoleId, "API only"],
      [ownerRoleId, "Webhook owner"],
      [leaverRoleId, "Leaving member"],
      [reviewedRoleId, "Reviewed member"],
    ] as const) {
      await client.query(
        `INSERT INTO "UserRole" ("id", "name", "companyId", "updatedAt") VALUES ($1, $2, $3, CURRENT_TIMESTAMP)`,
        [id, name, companyId],
      );
    }
    for (const [roleId, permissions] of [
      [inboxRoleId, INBOX_PERMISSIONS],
      [apiOnlyRoleId, API_PERMISSIONS],
      [ownerRoleId, INBOX_PERMISSIONS],
      [leaverRoleId, INBOX_PERMISSIONS],
      [reviewedRoleId, INBOX_PERMISSIONS],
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
      [ownerUserId, ownerRoleId],
      [leaverUserId, leaverRoleId],
      [reviewedUserId, reviewedRoleId],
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

  it("gives a new webhook its creator as owner and delivers with the owner's current access", async () => {
    post.mockClear();
    const url = "https://hooks.example.com/owned";
    const webhook = await createAs(ownerUser, url);
    expect(webhook.ownerUserId).toBe(ownerUserId);

    expect(await queueDelivery(webhook.id, url)).toMatchObject({ status: "success" });
    expect(post).toHaveBeenCalledTimes(1);

    await client.query(`DELETE FROM "RolePermission" WHERE "roleId" = $1 AND "resource" = 'inboxMessages'`, [
      ownerRoleId,
    ]);

    expect(await queueDelivery(webhook.id, url)).toMatchObject({
      status: "failed",
      statusCode: 422,
      responseMessage: WEBHOOK_OWNER_PAUSE_MESSAGES.ownerAccessLost,
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(await storedWebhook(webhook.id)).toEqual({
      enabled: false,
      pausedReason: "ownerAccessLost",
      ownerUserId,
    });

    const resumed = await runWithTenant(inboxUser, () =>
      getUpsertWebhookInteractor().invoke({ id: webhook.id, enabled: true }),
    );
    expect(resumed.ok && resumed.data).toMatchObject({ enabled: true, pausedReason: null, ownerUserId: inboxUserId });
    expect(await queueDelivery(webhook.id, url)).toMatchObject({ status: "success" });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("pauses a webhook whose owner left the workspace at its next delivery", async () => {
    post.mockClear();
    const url = "https://hooks.example.com/left";
    const webhook = await createAs(leaverUser, url);
    await client.query(`UPDATE "User" SET "status" = 'inactive'::"Status", "leftAt" = NOW() WHERE "id" = $1`, [
      leaverUserId,
    ]);

    expect(await queueDelivery(webhook.id, url)).toMatchObject({
      status: "failed",
      statusCode: 422,
      responseMessage: WEBHOOK_OWNER_PAUSE_MESSAGES.ownerInactive,
    });
    expect(post).not.toHaveBeenCalled();
    expect(await storedWebhook(webhook.id)).toMatchObject({ enabled: false, pausedReason: "ownerInactive" });
  });

  it("pauses the webhooks of a member at once when the member is deactivated", async () => {
    const webhook = await createAs(reviewedUser, "https://hooks.example.com/reviewed");
    const kept = await createAs(inboxUser, "https://hooks.example.com/still-owned");
    await client.query(`UPDATE "User" SET "status" = 'inactive'::"Status" WHERE "id" = $1`, [reviewedUserId]);

    await runWithTenant(inboxUser, () =>
      getEventService().publish(DomainEvent.USER_UPDATED, {
        entityId: reviewedUserId,
        payload: { changes: { status: { previous: "active", current: "inactive" } } },
      }),
    );

    expect(await storedWebhook(webhook.id)).toMatchObject({ enabled: false, pausedReason: "ownerInactive" });
    expect(await storedWebhook(kept.id)).toMatchObject({ enabled: true, pausedReason: null });
  });
});
