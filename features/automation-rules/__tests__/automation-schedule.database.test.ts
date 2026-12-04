import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({ env: { APP_MODE: "cloud", DATABASE_URL: process.env.DATABASE_URL, NODE_ENV: "test" } }));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));

const { prisma } = await import("@/prisma/db");
const { PrismaAutomationRuleRepo } = await import("../prisma-automation-rule.repository");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companyIds: string[] = [];
const SCHEDULE = { kind: "schedule", cronExpression: "0 9 * * *", timezone: "UTC" };
const NOTIFY = [{ kind: "notify", recipients: { ruleOwner: true }, title: "Daily" }];

describeDatabase("scheduled rules in the database", () => {
  afterAll(async () => {
    await runWithoutTenant(async () => {
      await prisma.automationRule.deleteMany({ where: { companyId: { in: companyIds } } });
      await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
    });
  });

  it("finds enabled scheduled rules that came due and moves each on only from the time it was read with", async () => {
    const companyId = randomUUID();
    companyIds.push(companyId);
    const now = new Date("2026-12-04T09:02:00.000Z");
    const dueAt = new Date("2026-12-04T09:00:00.000Z");
    const rule = (overrides: Record<string, unknown>) => ({
      id: randomUUID(),
      companyId,
      name: "Daily",
      triggerKind: "schedule" as const,
      trigger: SCHEDULE,
      effects: NOTIFY,
      nextFireAt: dueAt,
      ...overrides,
    });
    const due = rule({});
    const later = rule({ nextFireAt: new Date("2026-12-05T09:00:00.000Z") });
    const paused = rule({ enabled: false });
    const never = rule({ nextFireAt: null });
    const event = rule({ triggerKind: "recordCreated", trigger: { kind: "recordCreated", typeId: randomUUID() } });
    await runWithoutTenant(async () => {
      await prisma.company.create({ data: { id: companyId } });
      await prisma.automationRule.createMany({ data: [due, later, paused, never, event] });
    });
    const repo = new PrismaAutomationRuleRepo({ save: vi.fn(), remove: vi.fn() } as never);
    const next = new Date("2026-12-05T09:00:00.000Z");

    const found = await runWithoutTenant(() => repo.findDueScheduleRulesUnscoped({ now, limit: 500 }));
    const mine = found.filter((item) => item.companyId === companyId);

    expect(mine.map((item) => item.id)).toEqual([due.id]);
    expect(mine[0]?.nextFireAt).toEqual(dueAt);
    expect(
      await runWithoutTenant(() =>
        repo.advanceScheduleUnscoped({ companyId: randomUUID(), ruleId: due.id, from: dueAt, to: next }),
      ),
    ).toBe(false);
    expect(
      await runWithoutTenant(() => repo.advanceScheduleUnscoped({ companyId, ruleId: due.id, from: dueAt, to: next })),
    ).toBe(true);
    expect(
      await runWithoutTenant(() => repo.advanceScheduleUnscoped({ companyId, ruleId: due.id, from: dueAt, to: next })),
    ).toBe(false);
    const stored = await runWithoutTenant(() => prisma.automationRule.findUniqueOrThrow({ where: { id: due.id } }));
    expect(stored.nextFireAt).toEqual(next);
  });
});
