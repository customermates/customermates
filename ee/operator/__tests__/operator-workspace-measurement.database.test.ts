import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { ImportRecordsResultSchema } from "@/features/data-transfer/record-transfer.schema";
import { setupIdempotencyKey } from "@/features/workspace-setup/setup-references";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));

const { prisma } = await import("@/prisma/db");
const { PrismaOperatorBillingUsageRepo } = await import("../prisma-operator-billing-usage.repository");
const { workspaceActivation } = await import("../workspace-measurement");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companyIds: string[] = [];
const loginIds: string[] = [];
const DAY_MS = 24 * 60 * 60 * 1000;

async function workspace(createdAt: Date) {
  const companyId = randomUUID();
  const roleId = randomUUID();
  const userId = randomUUID();
  companyIds.push(companyId);
  await runWithoutTenant(async () => {
    await prisma.company.create({ data: { id: companyId, createdAt } });
    await prisma.userRole.create({ data: { id: roleId, companyId, name: "Admin", isSystemRole: true } });
    await prisma.user.create({
      data: {
        id: userId,
        companyId,
        roleId,
        email: `measure-${randomUUID()}@measure.example.invalid`,
        firstName: "Measure",
        lastName: "Probe",
        status: "active",
      },
    });
  });
  return { companyId, userId };
}

async function record(companyId: string, userId: string | null, kind: string, createdAt: Date) {
  await runWithoutTenant(() =>
    prisma.eventLog.create({
      data: {
        companyId,
        subjectKind: "record",
        subjectTypeId: "type-1",
        subjectId: randomUUID(),
        actorId: userId,
        kind,
        payload: {},
        createdAt,
      },
    }),
  );
}

function read(companyId: string, createdAt: Date) {
  return runWithoutTenant(() =>
    new PrismaOperatorBillingUsageRepo().readWorkspaceMeasurementsUnscoped([{ companyId, createdAt }]),
  );
}

afterAll(async () => {
  await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: { in: companyIds } } }));
  await runWithoutTenant(() => prisma.authUser.deleteMany({ where: { id: { in: loginIds } } }));
  await prisma.$disconnect();
});

describeDatabase("operator workspace measurement read", { timeout: 120_000 }, () => {
  it("reads the signup source, the answer and every first-value event of one workspace", async () => {
    const createdAt = new Date(Date.now() - 20 * DAY_MS);
    const { companyId, userId } = await workspace(createdAt);
    const at = (days: number) => new Date(createdAt.getTime() + days * DAY_MS);
    await runWithoutTenant(async () => {
      await prisma.company.update({
        where: { id: companyId },
        data: {
          signupTemplate: "law-firm-intake",
          signupLastPage: "/en/for/law-firms",
          discoveryChoice: "other",
          discoveryDetail: "a podcast",
          discoveryUserId: userId,
          discoveryAnsweredAt: at(0),
          agentFirstCallAt: at(1),
        },
      });
      await prisma.companyFunnelEvent.createMany({
        data: [
          { companyId, type: "setupCompleted", occurredAt: at(0.5) },
          { companyId, type: "channelConnected", occurredAt: at(2) },
        ],
      });
      await prisma.user.update({ where: { id: userId }, data: { onboardingWizardCompletedAt: at(0.4) } });
      await prisma.recordSchemaRevision.create({
        data: { companyId, revision: 1, actorId: userId, snapshot: {}, createdAt: at(0.6) },
      });
    });
    await record(companyId, userId, "record.created", at(3));
    await record(companyId, userId, "record.updated", at(9));

    const row = (await read(companyId, createdAt)).get(companyId);
    if (!row) throw new Error("expected the workspace measurement");

    expect(row).toMatchObject({
      signupTemplate: "law-firm-intake",
      signupLastPage: "/en/for/law-firms",
      discoveryChoice: "other",
      discoveryDetail: "a podcast",
      agentFirstCallAt: at(1),
      funnelSetupCompletedAt: at(0.5),
      funnelChannelConnectedAt: at(2),
      wizardCompletedAt: at(0.4),
      firstModelChangeAt: at(0.6),
      firstRecordCreatedAt: at(3),
      changeInSecondWeekAt: at(9),
    });
    expect(workspaceActivation({ row, createdAt, now: new Date() })).toMatchObject({
      active: true,
      activeSince: at(9),
      notActiveBecause: null,
    });
  });

  it("counts only changes by a member or agent inside days 8 to 14", async () => {
    const createdAt = new Date(Date.now() - 30 * DAY_MS);
    const { companyId, userId } = await workspace(createdAt);
    const at = (days: number) => new Date(createdAt.getTime() + days * DAY_MS);
    await record(companyId, userId, "record.updated", at(6.9));
    await record(companyId, null, "record.updated", at(10));
    await record(companyId, userId, "record.updated", at(14.1));

    const row = (await read(companyId, createdAt)).get(companyId);

    expect(row?.changeInSecondWeekAt).toBeNull();
    expect(row?.firstRecordCreatedAt).toBeNull();
  });

  it("does not look for a second-week change before the second week has begun", async () => {
    const createdAt = new Date(Date.now() - 2 * DAY_MS);
    const { companyId, userId } = await workspace(createdAt);
    await record(companyId, userId, "record.updated", new Date());

    const row = (await read(companyId, createdAt)).get(companyId);

    expect(row?.changeInSecondWeekAt).toBeNull();
  });

  it("reads where the owner's onboarding stands and tells the setup's example records from later ones", async () => {
    const createdAt = new Date(Date.now() - 3 * DAY_MS);
    const { companyId, userId } = await workspace(createdAt);
    const at = (days: number) => new Date(createdAt.getTime() + days * DAY_MS);
    const interview = { reachedQuestion: "charge", followUps: "completed", plan: "completed" };
    await runWithoutTenant(async () => {
      await prisma.workspaceSetup.create({
        data: { companyId, userId, status: "completed", interview, finishedAt: at(0.1) },
      });
      await prisma.user.update({
        where: { id: userId },
        data: {
          onboardingWikiStepCompletedAt: at(0.2),
          onboardingWizardProgress: { step: "channel", inviteTab: "link" },
        },
      });
    });
    await record(companyId, userId, "record.created", at(0.05));

    const built = (await read(companyId, createdAt)).get(companyId);
    if (!built) throw new Error("expected the workspace measurement");

    expect(built).toMatchObject({
      setupStepCompletedAt: at(0.2),
      savedWizardStep: "channel",
      setup: { status: "completed", interview, finishedAt: at(0.1) },
      lastRecordCreatedAt: at(0.05),
    });
    expect(workspaceActivation({ row: built, createdAt, now: new Date() })).toMatchObject({
      onboardingStep: "channel",
      ownRecordCreated: false,
    });

    await record(companyId, userId, "record.created", at(1));
    const used = (await read(companyId, createdAt)).get(companyId);

    expect(used).toMatchObject({ firstRecordCreatedAt: at(0.05), lastRecordCreatedAt: at(1) });
  });

  it("reads the latest import from its receipt and an earlier one from records created together", async () => {
    const createdAt = new Date("2026-08-01T10:00:00.000Z");
    const { companyId, userId } = await workspace(createdAt);
    const untouched = await workspace(createdAt);
    const importedAt = new Date("2026-11-03T09:00:00.000Z");
    const typeId = randomUUID();
    const lineTypeId = randomUUID();
    const receipt = (result: object, at: Date, idempotencyKey: string = randomUUID()) => ({
      companyId,
      userId,
      idempotencyKey,
      requestHash: "hash",
      result,
      createdAt: at,
    });
    const imported = (counts: { created: number; updated: number; linked: number }) =>
      ImportRecordsResultSchema.parse({ ...counts, unlinked: 0, schemaRevision: 1 });
    const setupKey = (part: string) => setupIdempotencyKey("setup-1", part);
    const recordAt = (type: string, at: string) => ({ companyId, typeId: type, createdAt: new Date(at) });
    await runWithoutTenant(async () => {
      await prisma.recordMutationReceipt.createMany({
        data: [
          receipt(imported({ created: 80, updated: 0, linked: 0 }), new Date("2026-10-20")),
          receipt(imported({ created: 0, updated: 12, linked: 3 }), importedAt, setupKey("import:0")),
          receipt(imported({ created: 5, updated: 0, linked: 0 }), new Date("2026-11-30"), setupKey("sample:people:0")),
          receipt({ status: "completed", refs: [], schemaRevision: 1 }, new Date("2026-12-01")),
          receipt({ ref: {}, linked: true, schemaRevision: 1 }, new Date("2026-12-02")),
        ],
      });
      await prisma.recordTypeDefinition.createMany({
        data: [
          { companyId, id: typeId, label: "Company", pluralLabel: "Companies", position: 0, definition: {} },
          {
            companyId,
            id: lineTypeId,
            label: "Line",
            pluralLabel: "Lines",
            position: 1,
            definition: {},
            embedded: true,
          },
        ],
      });
      await prisma.crmRecord.createMany({
        data: [
          recordAt(typeId, "2026-09-10T08:00:00.900Z"),
          recordAt(typeId, "2026-09-10T08:00:01.100Z"),
          recordAt(typeId, "2026-09-20T08:00:00.000Z"),
          recordAt(typeId, "2026-09-20T08:00:02.000Z"),
          recordAt(lineTypeId, "2026-09-25T08:00:00.000Z"),
          recordAt(lineTypeId, "2026-09-25T08:00:00.000Z"),
          recordAt(typeId, "2026-11-03T09:00:00.000Z"),
          recordAt(typeId, "2026-11-03T09:00:00.000Z"),
        ],
      });
    });

    const row = (await read(companyId, createdAt)).get(companyId);
    if (!row) throw new Error("expected the workspace measurement");

    expect(workspaceActivation({ row, createdAt, now: new Date() }).imports).toEqual({
      lastAt: importedAt,
      lastUnrecordedAt: new Date("2026-09-10T08:00:01.100Z"),
    });
    expect((await read(untouched.companyId, createdAt)).get(untouched.companyId)).toMatchObject({
      lastImportAt: null,
      lastUnrecordedImportAt: null,
    });
  });

  it("counts the logins of a month that never had a workspace, without invited people who left", async () => {
    const createdAt = new Date("2001-03-10T12:00:00.000Z");
    const { companyId } = await workspace(createdAt);
    const colleague = await workspace(createdAt);
    const login = (overrides: { emailVerified?: boolean; companyId?: string; trialConsumedAt?: Date } = {}) => {
      const id = randomUUID();
      loginIds.push(id);
      return { id, name: "Measure Probe", email: `login-${id}@measure.example.invalid`, createdAt, ...overrides };
    };
    const left = login({ emailVerified: true });
    const data = [
      login(),
      login({ emailVerified: true }),
      left,
      login({ emailVerified: true, companyId }),
      login({ emailVerified: true, trialConsumedAt: createdAt }),
      { ...login(), createdAt: new Date("2001-04-01T00:00:00.000Z") },
    ];
    await runWithoutTenant(async () => {
      await prisma.authUser.createMany({ data });
      await prisma.user.update({
        where: { id: colleague.userId },
        data: { email: left.email, status: "inactive", leftAt: createdAt },
      });
    });

    const count = await runWithoutTenant(() =>
      new PrismaOperatorBillingUsageRepo().countAccountsWithoutWorkspaceUnscoped({
        from: new Date("2001-03-01T00:00:00.000Z"),
        before: new Date("2001-04-01T00:00:00.000Z"),
      }),
    );

    expect(count).toEqual({ total: 2, confirmed: 1 });
  });

  it("returns nothing for an empty list", async () => {
    const rows = await runWithoutTenant(() =>
      new PrismaOperatorBillingUsageRepo().readWorkspaceMeasurementsUnscoped([]),
    );

    expect(rows.size).toBe(0);
  });
});
