import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

const request = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(request.headers),
  cookies: () => Promise.resolve({ get: () => undefined, set: () => undefined, delete: () => undefined }),
}));

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;
const createdUserIds: string[] = [];
const createdCompanyIds: string[] = [];

async function db() {
  const { prisma } = await import("@/prisma/db");
  return prisma;
}

async function seedAuthUser() {
  const prisma = await db();
  const id = randomUUID();
  await prisma.authUser.create({
    data: { id, email: `keys-${id}@example.test`, name: "Key Owner", emailVerified: true },
  });
  createdUserIds.push(id);
  return id;
}

async function seedCompany() {
  const prisma = await db();
  const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
  const company = await runWithoutTenant(() => prisma.company.create({ data: {} }));
  createdCompanyIds.push(company.id);
  return company.id;
}

async function signInAsAdmin(userId: string, companyId: string) {
  const prisma = await db();
  const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
  const { auth } = await import("@/features/auth/better-auth");
  const { password: passwords } = await auth.$context;
  const password = "CorrectHorse123!";
  await runWithoutTenant(async () => {
    const role = await prisma.userRole.create({ data: { companyId, name: "Admin", isSystemRole: true } });
    await prisma.user.create({
      data: {
        companyId,
        email: `keys-${userId}@example.test`,
        firstName: "Key",
        lastName: "Owner",
        roleId: role.id,
        status: "active",
      },
    });
  });
  await prisma.authAccount.create({
    data: {
      id: randomUUID(),
      userId,
      providerId: "credential",
      accountId: userId,
      password: await passwords.hash(password),
    },
  });
  const response = await auth.api.signInEmail({
    body: { email: `keys-${userId}@example.test`, password },
    asResponse: true,
  });
  const cookie = response.headers.getSetCookie().map((header) => header.split(";")[0]);
  request.headers = new Headers({ cookie: cookie.join("; ") });
}

let workspaceId = "";

describeDatabase("API key workspace binding against the database", { timeout: 120_000 }, () => {
  beforeEach(async () => {
    request.headers = new Headers();
    workspaceId = await seedCompany();
  });

  afterEach(async () => {
    const prisma = await db();
    while (createdUserIds.length) {
      const id = createdUserIds.pop() as string;
      await prisma.apikey.deleteMany({ where: { referenceId: id } });
      await prisma.authUser.deleteMany({ where: { id } });
    }
    const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
    while (createdCompanyIds.length) {
      const id = createdCompanyIds.pop() as string;
      await runWithoutTenant(() => prisma.company.deleteMany({ where: { id } }));
    }
  });

  it("binds a key to one workspace only once", async () => {
    const ownerId = await seedAuthUser();
    const otherWorkspaceId = await seedCompany();
    const { auth, bindApiKeyToCompany } = await import("@/features/auth/better-auth");
    const created = await auth.api.createApiKey({ body: { name: "Agent", userId: ownerId } });

    expect(await bindApiKeyToCompany(created.id, ownerId, workspaceId)).toBe(true);
    expect(await bindApiKeyToCompany(created.id, ownerId, otherWorkspaceId)).toBe(false);
    expect(await bindApiKeyToCompany(created.id, randomUUID(), otherWorkspaceId)).toBe(false);
  });

  it("keeps a key of the signed-in person, and none whose session ends while it is written", async () => {
    const prisma = await db();
    const ownerId = await seedAuthUser();
    await signInAsAdmin(ownerId, workspaceId);
    const { auth } = await import("@/features/auth/better-auth");
    const { getAuthService } = await import("@/core/di");
    const keys = () => prisma.apikey.findMany({ where: { referenceId: ownerId }, select: { name: true } });

    await getAuthService().createApiKey({ name: "Agent", companyId: workspaceId });
    expect(await keys()).toEqual([{ name: "Agent" }]);

    const { adapter } = await auth.$context;
    const create = adapter.create;
    const writing = vi.spyOn(adapter, "create").mockImplementationOnce((async (data: Parameters<typeof create>[0]) => {
      await prisma.authSession.deleteMany({ where: { userId: ownerId } });
      await prisma.apikey.deleteMany({ where: { referenceId: ownerId } });
      return create(data);
    }) as typeof create);

    try {
      await expect(getAuthService().createApiKey({ name: "Late", companyId: workspaceId })).rejects.toThrow(
        "API key could not be bound to its workspace",
      );
      expect(writing).toHaveBeenCalled();
    } finally {
      writing.mockRestore();
    }
    expect(await keys()).toEqual([]);
  });
});
