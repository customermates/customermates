import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({
  env: { APP_MODE: "self-hosted", DATABASE_URL: process.env.DATABASE_URL, NODE_ENV: "test" },
}));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("@/core/utils/audit-log", () => ({ logRuntimeEvent: vi.fn() }));

const { prisma } = await import("@/prisma/db");
const { PrismaTrashRepo } = await import("@/features/trash/prisma-trash.repository");
const { createTestAutomationRuleRepo } = await import("@/tests/helpers/record-delivery");
const { BeginScheduledJobsInteractor } = await import("../begin-scheduled-jobs.interactor");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companyIds = [randomUUID(), randomUUID()];
const day = (value: string) => new Date(`${value}T10:00:00.000Z`);

describeDatabase("the first start of the scheduled jobs in the database", () => {
  afterAll(async () => {
    await runWithoutTenant(async () => {
      await prisma.automationRule.deleteMany({ where: { companyId: { in: companyIds } } });
      await prisma.trashItem.deleteMany({ where: { companyId: { in: companyIds } } });
      await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
    });
  });

  it("gives the Trash of every workspace 30 days and finds an earlier date run in any of them", async () => {
    const item = (companyId: string, expiresAt: Date) => ({
      companyId,
      kind: "record" as const,
      targetId: randomUUID(),
      label: "Item",
      batchId: randomUUID(),
      expiresAt,
    });
    await runWithoutTenant(async () => {
      await prisma.company.createMany({ data: companyIds.map((id) => ({ id })) });
      await prisma.trashItem.createMany({
        data: [
          item(companyIds[0], day("1989-10-01")),
          item(companyIds[1], day("1990-01-20")),
          item(companyIds[1], day("1990-02-15")),
        ],
      });
    });
    const background = { firstStartedAt: () => Promise.resolve(null), dispatch: () => Promise.resolve() };
    const begin = new BeginScheduledJobsInteractor(background, new PrismaTrashRepo(), createTestAutomationRuleRepo());

    await expect(begin.invoke(day("1990-01-01"))).resolves.toEqual({
      keepRemovedFiles: true,
      datesFrom: day("1990-01-01"),
    });

    const items = await runWithoutTenant(() =>
      prisma.trashItem.findMany({ where: { companyId: { in: companyIds } }, orderBy: { expiresAt: "asc" } }),
    );
    expect(items.map(({ expiresAt }) => expiresAt)).toEqual([day("1990-01-31"), day("1990-01-31"), day("1990-02-15")]);

    const rule = { id: randomUUID(), companyId: companyIds[1], name: "Due", trigger: {}, effects: [] };
    const run = (triggerKind: "recordCreated" | "dateReached") => ({
      companyId: companyIds[1],
      ruleId: rule.id,
      occurrenceKey: triggerKind,
      triggerKind,
      scheduledFor: day("1989-12-01"),
      createdAt: day("1989-12-01"),
    });
    await runWithoutTenant(async () => {
      await prisma.automationRule.create({ data: { ...rule, triggerKind: "dateReached" } });
      await prisma.automationRuleRun.create({ data: run("recordCreated") });
    });
    await expect(begin.invoke(day("1990-01-01"))).resolves.toMatchObject({ datesFrom: day("1990-01-01") });
    await runWithoutTenant(() => prisma.automationRuleRun.create({ data: run("dateReached") }));
    await expect(begin.invoke(day("1990-01-01"))).resolves.toMatchObject({ datesFrom: null });
  });
});
