import type { TenantUser } from "@/features/user/user.schema";

import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { createTranslator } from "next-intl";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { unwrapValidated } from "@/core/validation/validation.utils";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";
import messages from "@/i18n/locales/en.json";

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: (namespace?: string) =>
    Promise.resolve(createTranslator({ locale: "en", messages, namespace: namespace as never })),
}));
vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    DATABASE_URL: process.env.DATABASE_URL,
    BASE_URL: "http://localhost:4000",
    NODE_ENV: "test",
  },
}));

const { runWithTenant } = await import("@/core/decorators/tenant-context");
const { PrismaP13nRepo } = await import("../prisma-p13n.repository");
const { UpsertP13nInteractor } = await import("../upsert-p13n.interactor");
const { GetP13nInteractor } = await import("../get-p13n.interactor");

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("personal sidebar layout in P13n settings", () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const companyId = randomUUID();
  const firstUserId = randomUUID();
  const secondUserId = randomUUID();
  const tenant = (id: string): TenantUser => createMockUser({ id, companyId });
  const repo = new PrismaP13nRepo();
  const upsert = (userId: string, data: unknown) =>
    runWithTenant(tenant(userId), () => new UpsertP13nInteractor(repo).invoke(data as never));
  const read = (userId: string, p13nId = "sidebar") =>
    runWithTenant(tenant(userId), () => unwrapValidated(new GetP13nInteractor(repo).invoke({ p13nId })));
  const layout = {
    entries: [
      { item: "trash" },
      { id: "custom:sales", name: "Sales", items: ["records:a", "inbox"] },
      { id: "overview", name: "Home", items: ["dashboard"], collapsed: true },
      { item: "records:b" },
    ],
    hidden: ["routines"],
  };

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, CURRENT_TIMESTAMP)', [companyId]);
    await client.query(
      'INSERT INTO "User" ("id", "email", "firstName", "lastName", "companyId", "updatedAt") VALUES ($1, $2, $3, $4, $7, CURRENT_TIMESTAMP), ($5, $6, $3, $4, $7, CURRENT_TIMESTAMP)',
      [
        firstUserId,
        `first-${firstUserId}@example.invalid`,
        "Sidebar",
        "Tester",
        secondUserId,
        `second-${secondUserId}@example.invalid`,
        companyId,
      ],
    );
  });

  afterAll(async () => {
    await client.query('DELETE FROM "P13n" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "User" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "Company" WHERE "id" = $1', [companyId]);
    await client.end();
  });

  it("stores one layout per person and leaves other people on the default", async () => {
    expect(await read(firstUserId)).toBeUndefined();
    expect((await upsert(firstUserId, { p13nId: "sidebar", settings: layout })).ok).toBe(true);
    expect((await read(firstUserId))?.settings).toEqual(layout);
    expect((await read(secondUserId))?.settings).toBeUndefined();
  });

  it("resets to the default by clearing the settings", async () => {
    expect((await upsert(firstUserId, { p13nId: "sidebar", settings: null })).ok).toBe(true);
    expect((await read(firstUserId))?.settings).toBeUndefined();
  });

  it("refuses invalid layouts and settings for other surfaces", async () => {
    const invalid = [
      { p13nId: "sidebar", settings: { entries: [{ id: "custom:x", items: [] }], hidden: [] } },
      {
        p13nId: "sidebar",
        settings: { entries: [{ item: "inbox" }, { id: "data", items: ["inbox"] }], hidden: [] },
      },
      { p13nId: "sidebar", settings: { sections: [{ id: "overview", items: ["inbox"] }], hidden: [] } },
      { p13nId: "contact-detail", settings: layout },
    ];
    for (const data of invalid) await expect(upsert(secondUserId, data)).resolves.toMatchObject({ ok: false });
    expect(await read(secondUserId)).toBeUndefined();
  });

  it("stores the keyboard preference per person and only in its own settings shape", async () => {
    expect(
      (
        await upsert(firstUserId, {
          p13nId: "keyboard",
          settings: { singleKeyShortcuts: false },
        })
      ).ok,
    ).toBe(true);
    expect((await read(firstUserId, "keyboard"))?.settings).toEqual({
      singleKeyShortcuts: false,
    });
    expect(await read(secondUserId, "keyboard")).toBeUndefined();
    await expect(upsert(secondUserId, { p13nId: "keyboard", settings: layout })).resolves.toMatchObject({ ok: false });
    await expect(
      upsert(secondUserId, {
        p13nId: "sidebar",
        settings: { singleKeyShortcuts: true },
      }),
    ).resolves.toMatchObject({ ok: false });
    await expect(
      upsert(secondUserId, {
        p13nId: "keyboard",
        settings: { singleKeyShortcuts: true, extra: 1 },
      }),
    ).resolves.toMatchObject({ ok: false });
    expect(await read(secondUserId, "keyboard")).toBeUndefined();
  });
});
