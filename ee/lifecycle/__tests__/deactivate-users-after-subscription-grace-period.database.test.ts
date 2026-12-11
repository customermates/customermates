import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));

const { prisma } = await import("@/prisma/db");
const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
const { PermissionService } = await import("@/core/base/permission.service");
const { PrismaUserRepo } = await import("@/features/user/prisma-user.repository");
const { DeactivateUsersAfterSubscriptionGracePeriodInteractor, GRACE_PERIOD_BATCH_SIZE } = await import(
  "../deactivate-users-after-subscription-grace-period.interactor"
);

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companyIds: string[] = [];
const DAY = 24 * 60 * 60 * 1000;

afterAll(async () => {
  await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: { in: companyIds } } }));
});

async function lapsedWorkspace(name: string, members: number) {
  const companyId = randomUUID();
  companyIds.push(companyId);
  const memberIds = await runWithoutTenant(async () => {
    await prisma.company.create({ data: { id: companyId, name } });
    await prisma.subscription.create({
      data: { companyId, status: "unPaid", plan: "pro", lemonSqueezyId: `ls-${randomUUID()}` },
    });
    await prisma.$executeRaw`UPDATE "Subscription" SET "updatedAt" = ${new Date(Date.now() - 4 * DAY)} WHERE "companyId" = ${companyId}`;
    const ids: string[] = [];
    for (let index = 0; index < members; index += 1) {
      const user = await prisma.user.create({
        data: {
          companyId,
          email: `grace-${randomUUID()}@example.invalid`,
          firstName: "Grace",
          lastName: "",
          status: "active",
        },
      });
      ids.push(user.id);
    }
    return ids;
  });
  return { companyId, memberIds };
}

function statuses(userIds: string[]) {
  return runWithoutTenant(async () => {
    const rows = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, status: true } });
    return new Map(rows.map((row) => [row.id, row.status]));
  });
}

describeDatabase("deactivating members after the subscription grace period on PostgreSQL", () => {
  it("deactivates in small batches, notifies only committed members and keeps going after a failing batch", async () => {
    const failing = await lapsedWorkspace("Failing workspace", 2);
    const healthy = await lapsedWorkspace("Healthy workspace", 1);
    const large = await lapsedWorkspace("Large workspace", GRACE_PERIOD_BATCH_SIZE + 2);
    const ours = new Set(companyIds);
    const users = new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo());
    const repo = {
      findUsersPastSubscriptionGracePeriod: async () =>
        (await users.findUsersPastSubscriptionGracePeriod()).filter((user) => ours.has(user.companyId)),
      deactivateUserOrThrow: (userId: string) => users.deactivateUserOrThrow(userId),
    };
    const order: string[] = [];
    const releaseOwnerRoutines = {
      invoke: vi.fn(({ ownerUserId }: { companyId: string; ownerUserId: string }) => {
        order.push(`release:${ownerUserId}`);
        if (ownerUserId === failing.memberIds[1])
          return Promise.reject(new Error("A query cannot be executed on an expired transaction."));
        return Promise.resolve({ blocked: 0, disabled: 0 });
      }),
    };
    const emailService = {
      send: vi.fn(({ to }: { to: string }) => {
        order.push(`notice:${to}`);
        return Promise.resolve(true);
      }),
    };
    const interactor = new DeactivateUsersAfterSubscriptionGracePeriodInteractor(
      repo as never,
      emailService as never,
      releaseOwnerRoutines as never,
    );

    await expect(interactor.invoke()).rejects.toBeInstanceOf(AggregateError);

    const after = await statuses([...failing.memberIds, ...healthy.memberIds, ...large.memberIds]);
    for (const id of failing.memberIds) expect(after.get(id), id).toBe("active");
    for (const id of [...healthy.memberIds, ...large.memberIds]) expect(after.get(id), id).toBe("inactive");

    const committed = await runWithoutTenant(() =>
      prisma.user.findMany({
        where: { id: { in: [...healthy.memberIds, ...large.memberIds] } },
        select: { id: true, email: true },
      }),
    );
    expect(emailService.send.mock.calls.map(([email]) => email.to).sort()).toEqual(
      committed.map((row) => row.email).sort(),
    );
    for (const { id, email } of committed)
      expect(order.indexOf(`notice:${email}`), email).toBeGreaterThan(order.indexOf(`release:${id}`));

    await expect(interactor.invoke()).rejects.toBeInstanceOf(AggregateError);
    const releasedHealthy = releaseOwnerRoutines.invoke.mock.calls.filter(
      ([args]) => args.ownerUserId === healthy.memberIds[0],
    );
    expect(releasedHealthy).toHaveLength(1);
  }, 120_000);
});
