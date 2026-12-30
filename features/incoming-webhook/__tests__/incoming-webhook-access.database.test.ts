import type { TenantUser } from "@/features/user/user.schema";

import { afterAll, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    BETTER_AUTH_SECRET: "incoming-webhook-access-test-secret",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

const { createRestRouteWorkspace, postAs, restRoute } = await import("@/tests/helpers/rest-route-workspace");
const { prisma } = await import("@/prisma/db");
const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
const { getGetIncomingWebhookDeliveriesInteractor, getGetIncomingWebhooksInteractor } = await import("@/core/di");
const { createMapping } = await import("./incoming-webhook-fixtures");

const list = await restRoute("/v1/incoming-webhooks/list");
const read = await restRoute("/v1/incoming-webhooks/read");
const update = await restRoute("/v1/incoming-webhooks/update");
const remove = await restRoute("/v1/incoming-webhooks/delete");
const deliveries = await restRoute("/v1/incoming-webhooks/deliveries");
const test = await restRoute("/v1/incoming-webhooks/test");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const cleanups: Array<() => Promise<unknown>> = [];

afterAll(async () => {
  for (const cleanup of cleanups) await cleanup();
});

type Workspace = Awaited<ReturnType<typeof createRestRouteWorkspace>>;

async function workspace() {
  const w = await createRestRouteWorkspace();
  cleanups.push(w.cleanup);
  return w;
}

async function withApiPermissions(w: Workspace, actions: Array<"readAll" | "update" | "delete">): Promise<TenantUser> {
  const role = w.member.role;
  if (!role) throw new Error("The member has no role");
  const permissions = await runWithoutTenant(() =>
    Promise.all(
      actions.map((action) =>
        prisma.rolePermission.create({
          data: { companyId: w.companyId, roleId: role.id, resource: "api", action },
          select: { id: true, resource: true, action: true },
        }),
      ),
    ),
  );
  return { ...w.member, role: { ...role, permissions } };
}

async function seedWebhook(w: Workspace, typeKey: string, name: string) {
  return runWithoutTenant(async () => {
    const webhook = await prisma.incomingWebhook.create({
      data: { companyId: w.companyId, typeId: w.id(typeKey), name, createdById: w.admin.id, mapping: createMapping() },
    });
    await prisma.incomingWebhookDelivery.create({
      data: {
        companyId: w.companyId,
        webhookId: webhook.id,
        outcome: "rejected_payload",
        statusCode: 422,
        payloadBytes: 40,
        payload: { ssn: "999-88-7777", name: `${name} payload` },
      },
    });
    return webhook;
  });
}

async function shownLog(w: Workspace, user: TenantUser, id: string): Promise<number | null> {
  const result = await w.as(user, () => getGetIncomingWebhookDeliveriesInteractor().invoke({ id, limit: 50 }));
  return result.ok ? result.data.deliveries.length : null;
}

const idsOf = (body: { items: Array<{ id: string }> }) => body.items.map(({ id }) => id);
const stored = (id: string) =>
  runWithoutTenant(() =>
    prisma.incomingWebhook.findUnique({
      where: { id },
      select: { name: true, tokenVersion: true, signingSecret: true },
    }),
  );

describeDatabase("incoming webhook access on PostgreSQL", { timeout: 180_000 }, () => {
  it("shows a member with API access only the webhooks of lists they may create records in", async () => {
    const w = await workspace();
    const member = await withApiPermissions(w, ["readAll", "update", "delete"]);
    await w.grant("contact", ["readAll", "create"]);
    const hidden = await seedWebhook(w, "organization", "Admin organizations");
    const visible = await seedWebhook(w, "contact", "Shared contacts");

    const listed = await postAs(w, member, list, {});
    expect(listed.status).toBe(200);
    expect(idsOf(listed.body)).toEqual([visible.id]);
    expect(JSON.stringify(listed.body)).not.toContain(hidden.id);

    const page = await w.as(member, () => getGetIncomingWebhooksInteractor().invoke({}));
    expect(page.ok && page.data.items.map(({ id }) => id)).toEqual([visible.id]);

    expect((await postAs(w, member, read, { id: hidden.id })).status).toBe(404);
    expect((await postAs(w, member, deliveries, { id: hidden.id })).status).toBe(404);
    expect((await postAs(w, member, test, { id: hidden.id })).status).toBe(404);
    expect(
      (await postAs(w, member, update, { id: hidden.id, name: "Taken", signingSecret: null, rotateUrl: true })).status,
    ).toBe(404);
    expect((await postAs(w, member, remove, { id: hidden.id })).status).toBe(404);
    expect(await stored(hidden.id)).toEqual({ name: "Admin organizations", tokenVersion: 1, signingSecret: null });

    const own = await postAs(w, member, read, { id: visible.id });
    expect(own.status).toBe(200);
    expect(own.body.webhook.url).toMatch(/\/api\/hooks\//u);
    const log = await postAs(w, member, deliveries, { id: visible.id });
    expect(log.status).toBe(200);
    expect(log.body.deliveries).toHaveLength(1);
    expect(await shownLog(w, member, visible.id)).toBe(1);
    expect(await shownLog(w, member, hidden.id)).toBeNull();
    expect((await postAs(w, member, update, { id: visible.id, name: "Renamed" })).status).toBe(200);
  });

  it("keeps the delivery log from a member who may create but not read the list", async () => {
    const w = await workspace();
    const member = await withApiPermissions(w, ["readAll"]);
    await w.grant("contact", ["create"]);
    const webhook = await seedWebhook(w, "contact", "Write-only contacts");

    expect((await postAs(w, member, read, { id: webhook.id })).status).toBe(200);
    expect((await postAs(w, member, deliveries, { id: webhook.id })).status).toBe(404);
    expect(await shownLog(w, member, webhook.id)).toBeNull();
    expect((await postAs(w, member, test, { id: webhook.id })).status).toBe(404);
  });

  it("refuses a member without API access", async () => {
    const w = await workspace();
    await w.grant("organization", ["readAll", "create", "update"]);
    const webhook = await seedWebhook(w, "organization", "Organizations");

    expect((await postAs(w, w.member, list, {})).status).toBe(403);
    expect((await postAs(w, w.member, read, { id: webhook.id })).status).toBe(403);
    expect((await postAs(w, w.member, deliveries, { id: webhook.id })).status).toBe(403);
    expect((await postAs(w, w.member, update, { id: webhook.id, name: "Taken" })).status).toBe(403);
    expect(await stored(webhook.id)).toMatchObject({ name: "Organizations" });
  });

  it("keeps each workspace's webhooks from the administrator of another workspace", async () => {
    const w = await workspace();
    const other = await workspace();
    const webhook = await seedWebhook(w, "organization", "Organizations");

    const listed = await postAs(other, other.admin, list, {});
    expect(listed.status).toBe(200);
    expect(idsOf(listed.body)).toEqual([]);
    expect((await postAs(other, other.admin, read, { id: webhook.id })).status).toBe(404);
    expect((await postAs(other, other.admin, deliveries, { id: webhook.id })).status).toBe(404);
    expect(await shownLog(other, other.admin, webhook.id)).toBeNull();
    expect((await postAs(other, other.admin, update, { id: webhook.id, name: "Taken" })).status).toBe(404);
    expect((await postAs(other, other.admin, remove, { id: webhook.id })).status).toBe(404);
    expect(await stored(webhook.id)).toMatchObject({ name: "Organizations" });
  });
});
