import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({ env: { APP_MODE: "cloud", DATABASE_URL: process.env.DATABASE_URL, NODE_ENV: "test" } }));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));

const { prisma } = await import("@/prisma/db");
const { PrismaEventLogRepo } = await import("../prisma-event-log.repository");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companyIds: string[] = [];

describeDatabase("the latest writes of a record and one of its fields", () => {
  afterAll(async () => {
    await runWithoutTenant(async () => {
      await prisma.eventLog.deleteMany({ where: { companyId: { in: companyIds } } });
      await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
    });
  });

  it("returns the newest write of the record and the newest write that changed the field, in this workspace only", async () => {
    const companyId = randomUUID();
    const otherCompanyId = randomUUID();
    companyIds.push(companyId, otherCompanyId);
    const ref = { typeId: randomUUID(), recordId: randomUUID() };
    const dateField = randomUUID();
    const otherField = randomUUID();
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 4, 9, minute));
    const event = (company: string, id: string, kind: string, changed: string[], minute: number) => ({
      companyId: company,
      id,
      subjectKind: "record",
      subjectTypeId: ref.typeId,
      subjectId: ref.recordId,
      causeId: randomUUID(),
      kind,
      payload: { changedFieldIds: changed, cause: { kind: "mutation" } },
      createdAt: at(minute),
      deliveredAt: at(minute),
    });
    await runWithoutTenant(async () => {
      await prisma.company.createMany({ data: [{ id: companyId }, { id: otherCompanyId }] });
      await prisma.eventLog.createMany({
        data: [
          event(companyId, "created", "record.created", [dateField, otherField], 0),
          event(companyId, "date-set", "record.updated", [dateField], 1),
          event(companyId, "other-set", "record.updated", [otherField], 2),
          event(companyId, "deleted", "record.deleted", [], 3),
          event(otherCompanyId, "foreign", "record.updated", [dateField], 4),
        ],
      });
    });
    const repo = new PrismaEventLogRepo({ dispatch: vi.fn() });

    const writes = await runWithoutTenant(() => repo.findLatestRecordWritesUnscoped(companyId, ref, dateField));
    const none = await runWithoutTenant(() =>
      repo.findLatestRecordWritesUnscoped(companyId, { ...ref, recordId: randomUUID() }, dateField),
    );

    expect(writes.map((write) => write.id)).toEqual(["other-set", "date-set"]);
    expect(none).toEqual([]);
  });
});
