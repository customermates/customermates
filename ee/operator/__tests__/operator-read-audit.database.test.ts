import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import type { OperatorActor } from "@/core/decorators/operator-context";

import { PermissionService } from "@/core/base/permission.service";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";

const operator = vi.hoisted(() => ({
  actor: {
    authUserId: "",
    userId: "",
    companyId: "",
    email: "",
  } as OperatorActor,
}));

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    DATABASE_URL: process.env.DATABASE_URL,
    HOSTED_AI_OPERATOR_CONTROLS_ENABLED: true,
    NODE_ENV: "test",
  },
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));
vi.mock("@/core/di", () => ({
  getOperatorAccessService: () => ({
    authorizeFresh: () => Promise.resolve(operator.actor),
    authorizeRead: () => Promise.resolve(operator.actor),
  }),
}));

const { prisma } = await import("@/prisma/db");
const { runWithTenant, runWithoutTenant } = await import("@/core/decorators/tenant-context");
const { runInTransaction } = await import("@/core/decorators/transaction-runner");
const { createTestOperatorRepo } = await import("@/tests/helpers/prisma-operator-repo");
const { createTestRecordRepo } = await import("@/tests/helpers/record-repository");
const { PrismaUserRepo } = await import("@/features/user/prisma-user.repository");
const { RecordAccessPolicy } = await import("@/features/records/record-access");
const { RecordIdentityReader } = await import("@/features/records/record-identity-reader");
const { RecordHistoryReader } = await import("@/features/records/record-history-reader");
const { createCrmPreset } = await import("@/features/records/crm-preset");
const { PrismaRecordActivitiesRepo } = await import("@/features/activities/prisma-record-activities.repository");
const { GetRecordActivitiesInteractor } = await import("@/features/activities/get-record-activities.interactor");
const { RecordActivitiesInputSchema } = await import("@/features/activities/record-activities.schema");
const { PrismaMessagingActivitiesRepo } = await import(
  "@/ee/messaging/activities/prisma-messaging-activities.repository"
);
const { MessagingActivitySourceService } = await import("@/ee/messaging/activities/messaging-activity-source.service");
const { messagingActivityIndex } = await import("@/ee/messaging/activities/messaging-activity-index");
const { GetOperatorUserDetailInteractor } = await import("../get/get-operator-user-detail.interactor");
const { GetOperatorWorkspaceStatsInteractor } = await import("../get/get-operator-workspace-stats.interactor");
const { GetOperatorUserSummaryInteractor } = await import("../get/get-operator-user-summary.interactor");
const { OPERATOR_AUDIT_ACTION } = await import("../operator.schema");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companyIds: string[] = [];
const actorIds: string[] = [];

function useOperator() {
  operator.actor = {
    authUserId: randomUUID(),
    userId: randomUUID(),
    companyId: randomUUID(),
    email: `${randomUUID()}@example.invalid`,
  };
  actorIds.push(operator.actor.userId);
  return operator.actor;
}

async function createWorkspace() {
  return runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: { name: "Read audit workspace" } });
    companyIds.push(company.id);
    await prisma.subscription.create({ data: { companyId: company.id, plan: "pro", status: "active", quantity: 2 } });
    const adminRole = await prisma.userRole.create({
      data: { companyId: company.id, name: "Administrator", isSystemRole: true },
    });
    const owner = await prisma.user.create({
      data: {
        companyId: company.id,
        roleId: adminRole.id,
        firstName: "Olivia",
        lastName: "Owner",
        email: `${randomUUID()}@example.test`,
        status: "active",
      },
    });
    const member = await prisma.user.create({
      data: {
        companyId: company.id,
        roleId: adminRole.id,
        firstName: "Mia",
        lastName: "Member",
        email: `${randomUUID()}@example.test`,
        status: "active",
      },
    });
    return { company, adminRole, owner, member };
  });
}

function eventsOf(actorUserId: string) {
  return runWithoutTenant(() =>
    prisma.operatorAuditEvent.findMany({ where: { actorUserId }, orderBy: { createdAt: "asc" } }),
  );
}

afterAll(async () => {
  await runWithoutTenant(async () => {
    await prisma.operatorAuditEvent.deleteMany({ where: { actorUserId: { in: actorIds } } });
    await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
  });
});

describeDatabase("operator reads of workspace data", () => {
  it("records one event with operator, workspace, member, reason and time when an operator opens a member account", async () => {
    const actor = useOperator();
    const workspace = await createWorkspace();
    const repo = createTestOperatorRepo();
    const before = new Date();

    const result = await new GetOperatorUserDetailInteractor(repo, repo).invoke({
      userId: workspace.member.id,
      reason: "Support request about a locked account",
    });

    expect(result.ok).toBe(true);
    const events = await eventsOf(actor.userId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorUserId: actor.userId,
      action: OPERATOR_AUDIT_ACTION.userDetailRead,
      targetCompanyId: workspace.company.id,
      targetUserId: workspace.member.id,
      reason: "Support request about a locked account",
      metadata: { actorAuthUserId: actor.authUserId },
    });
    expect(events[0].createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
  }, 60_000);

  it("records one event per read of a workspace's details and of the cross-workspace user summary", async () => {
    const actor = useOperator();
    const workspace = await createWorkspace();
    const repo = createTestOperatorRepo();

    const stats = await new GetOperatorWorkspaceStatsInteractor(repo, repo).invoke({ companyId: workspace.company.id });
    const summary = await new GetOperatorUserSummaryInteractor(repo, repo).invoke();

    expect(stats.ok).toBe(true);
    expect(summary.ok).toBe(true);
    const events = await eventsOf(actor.userId);
    expect(events.map((event) => [event.action, event.targetCompanyId, event.reason])).toEqual([
      [OPERATOR_AUDIT_ACTION.workspaceRead, workspace.company.id, null],
      [OPERATOR_AUDIT_ACTION.userSummaryRead, null, null],
    ]);
  }, 60_000);

  it("records nothing and returns nothing for a member that does not exist", async () => {
    const actor = useOperator();
    const repo = createTestOperatorRepo();

    const result = await new GetOperatorUserDetailInteractor(repo, repo).invoke({ userId: randomUUID() });

    expect(result.ok).toBe(false);
    expect(await eventsOf(actor.userId)).toEqual([]);
  }, 60_000);

  it("withholds the member account when its read event cannot be written", async () => {
    const actor = useOperator();
    const workspace = await createWorkspace();
    const repo = createTestOperatorRepo();
    const failingAudit = { recordReadUnscoped: () => Promise.reject(new Error("audit store unavailable")) };

    await expect(
      new GetOperatorUserDetailInteractor(repo, failingAudit).invoke({ userId: workspace.member.id }),
    ).rejects.toThrow("audit store unavailable");
    expect(await eventsOf(actor.userId)).toEqual([]);
  }, 60_000);

  it("shows reads of a workspace with their reason in that workspace's activity log and nowhere else", async () => {
    useOperator();
    const workspace = await createWorkspace();
    const otherWorkspace = await createWorkspace();
    const operatorRepo = createTestOperatorRepo();
    await new GetOperatorUserDetailInteractor(operatorRepo, operatorRepo).invoke({
      userId: workspace.member.id,
      reason: "Support request about a locked account",
    });
    await new GetOperatorWorkspaceStatsInteractor(operatorRepo, operatorRepo).invoke({
      companyId: otherWorkspace.company.id,
    });
    await new GetOperatorUserSummaryInteractor(operatorRepo, operatorRepo).invoke();

    const owner = createMockUser({ ...workspace.owner, role: { ...workspace.adminRole, permissions: [] } });
    const records = createTestRecordRepo();
    await runWithTenant(owner, () =>
      runInTransaction(() => records.saveModel(createCrmPreset(workspace.company.id), owner.id), { timeout: 30000 }),
    );
    const policy = new RecordAccessPolicy(
      new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
      records,
    );
    const activities = new GetRecordActivitiesInteractor(
      new PrismaRecordActivitiesRepo(new PermissionService(), messagingActivityIndex),
      records,
      policy,
      new RecordHistoryReader(records),
      new MessagingActivitySourceService(
        new PrismaMessagingActivitiesRepo(),
        new RecordIdentityReader(records, policy),
        {
          require: () => Promise.resolve(null),
        },
      ),
      { find: () => Promise.resolve(null) },
    );

    const result = await runWithTenant(owner, () =>
      activities.invoke(
        RecordActivitiesInputSchema.parse({ scope: { records: [], typeIds: [] }, kinds: ["audit"], limit: 100 }),
      ),
    );

    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const operatorEntries = result.data.items.filter(
      (item) => item.kind === "audit" && item.actor.system === "operator",
    );
    expect(operatorEntries).toHaveLength(1);
    expect(operatorEntries[0]).toMatchObject({
      kind: "audit",
      event: OPERATOR_AUDIT_ACTION.userDetailRead,
      actor: { system: "operator", firstName: "", lastName: "", email: "" },
      changes: [{ field: "reason", snapshot: true, current: "Support request about a locked account" }],
      subject: null,
    });
  }, 120_000);
});
