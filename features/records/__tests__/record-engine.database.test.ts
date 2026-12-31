import { PermissionService } from "@/core/base/permission.service";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import { ImportRecordsSchema } from "@/features/data-transfer/record-transfer.schema";
import { FilterOperatorKey as FilterOperator } from "@/core/base/base-query-builder";
import { recordInvariant } from "../record-invariant";

import { Prisma } from "@/generated/prisma";
import { randomUUID } from "node:crypto";
import { omit } from "lodash";

import { afterAll, describe, expect, it, vi } from "vitest";

import type * as NextServer from "next/server";
import type { RecordActivitiesInput } from "@/features/activities/record-activities.schema";
import type { ConfigurationChange } from "../configuration.schema";
import type { RecordEventSubscriptionDefinition } from "../record-event-subscription.schema";
import type { CalculationExpression, RecordRef, RecordScalar } from "../record-model.schema";
import type { RecordMutation } from "../record-query.schema";
import type { RecordSearch } from "../record-search.schema";

import { DisplayType } from "@/features/widget/widget.schema";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { validateRecordModel } from "../record-model-validation";
import { createMockUser } from "@/tests/helpers/mock-user";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { interactorFailureCodes, interactorFailureStatus } from "@/core/validation/validation.utils";
import { recordChannelsEnabled, recordChannelsField } from "../record-channels";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";

const afterResponseTasks = vi.hoisted(() => [] as (() => Promise<unknown>)[]);

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (task: () => Promise<unknown>) => {
    afterResponseTasks.push(task);
  },
}));

const failureStatus = (result: { ok: true } | { ok: false; error: Parameters<typeof interactorFailureStatus>[0] }) =>
  result.ok ? 200 : interactorFailureStatus(result.error);

function channelsFieldOperation(typeId: string, id: string = randomUUID(), providerAvatar = false) {
  return {
    operation: "putField" as const,
    field: {
      id,
      typeId,
      label: "Channels",
      valueType: "channels" as const,
      behavior: { kind: "input" as const },
      required: false,
      format: { providerAvatar },
      options: [],
      position: 99,
    },
  };
}
const { prisma } = await import("@/prisma/db");
const { runWithTenant, runWithoutTenant } = await import("@/core/decorators/tenant-context");
const { runInTransaction } = await import("@/core/decorators/transaction-runner");
const { transactionStorage, getTransactionClient } = await import("@/core/decorators/transaction-context");
const { ExportRecordsInteractor } = await import("@/features/data-transfer/export/export-records.interactor");
const { ImportRecordsInteractor } = await import("@/features/data-transfer/import/import-records.interactor");
const { PrismaUserRepo } = await import("@/features/user/prisma-user.repository");
const { RecordAccessPolicy } = await import("../record-access");
const { RecordCalculationService } = await import("../record-calculation.service");
const { RecordWriteService } = await import("../record-write.service");
const { unwindFailure } = await import("@/core/validation/failure-unwind");
const { ForbiddenError } = await import("@/core/errors/app-errors");
const { CancelRecordOperationInteractor } = await import("../cancel-record-operation.interactor");
const { GetRecordOperationInteractor } = await import("../get-record-operation.interactor");
const { MutateRecordInteractor } = await import("../mutate-record.interactor");
const { RecordTrashService } = await import("../record-trash.service");
const { QueryRecordsInteractor } = await import("../query-records.interactor");
const { GetRecordInteractor } = await import("../get-record.interactor");
const { GetRecordEditorInteractor } = await import("../get-record-editor.interactor");
const { EmbeddedSublistReader } = await import("../embedded-sublist-reader");
const { SaveRecordDetailLayoutInteractor } = await import("../save-record-detail-layout.interactor");
const { RecordDetailLayoutReader } = await import("../record-detail-layout-reader");
const { ReadRecordDetailLayoutInteractor } = await import("../read-record-detail-layout.interactor");
const { PrismaP13nRepo } = await import("@/features/p13n/prisma-p13n.repository");
const { SearchRecordsInteractor } = await import("../search-records.interactor");
const { ResolveRecordSearchInteractor } = await import("../resolve-record-search.interactor");
const { RecordSearchSchema } = await import("../record-search.schema");
const { GetRecordNavigationInteractor } = await import("../get-record-navigation.interactor");
const { PreviewRecordDeletionInteractor } = await import("../preview-record-deletion.interactor");
const { QueryRecordMeasureInteractor } = await import("../query-record-measure.interactor");
const { GetRecordChoicesInteractor, RecordChoicesSchema } = await import("../get-record-choices.interactor");
const { RecordMeasureSchema } = await import("../record-measure.schema");
const { RecordQuerySchema } = await import("../record-query.schema");
const { RecordScalarSchema } = await import("../record-model.schema");
const { RecordConfigurationService } = await import("../record-configuration.service");
const { calculationDependencyHash } = await import("../calculation-dependency-hash");
const { ConfigureRecordsProviderInteractor } = await import("../configure-records-provider.interactor");
const { ApplyRecordConfigurationInteractor } = await import("../apply-record-configuration.interactor");
const { PreviewRecordConfigurationInteractor } = await import("../preview-record-configuration.interactor");
const { RecordConfigurationWriter } = await import("../record-configuration-writer");
const { createCrmPreset, presetId } = await import("../crm-preset");
const { RecordEventPayloadSchema } = await import("../record-event.schema");
const { RecordRevisionChangeSchema } = await import("../record-revision.schema");
const { RecordHistoryReader } = await import("../record-history-reader");
const { createTestRecordRecipientReader, createTestRoutineRepo, createTestWebhookOwnerGuard } = await import(
  "@/tests/helpers/record-delivery"
);
const { PROVIDER_AVATAR_ACTOR } = await import("@/features/records/record-system-actor");
const { WebhookAdmission } = await import("@/features/webhook/webhook-admission");
const { PrismaWebhookAdmissionRepo } = await import("@/features/webhook/prisma-webhook-admission.repository");
const { DeliverWebhookInteractor } = await import("@/features/webhook/deliver-webhook.interactor");
const { PrismaWebhookDeliveryRepo } = await import("@/features/webhook/prisma-webhook-delivery.repository");
const { ResendWebhookDeliveryInteractor } = await import("@/features/webhook/resend-webhook-delivery.interactor");
const { ValidateWebhookDeliveryIdsInteractor } = await import(
  "@/core/validation/validators/validate-webhook-delivery-ids.interactor"
);
const { RoutineAdmission } = await import("@/ee/routines/routine-admission");
const { PrismaRoutineEventAccessRepo } = await import("@/ee/routines/prisma-routine-event-access.repository");
const { ProcessEventInteractor } = await import("@/features/event/process-event.interactor");
const { ProcessDueEventsInteractor } = await import("@/features/event/process-due-events.interactor");
const { PrismaEventLogRepo } = await import("@/features/event/prisma-event-log.repository");
const { runInCausation } = await import("@/core/decorators/causation-context");
const { RecordIdentityReader, IDENTITY_MATCH_DISPLAY_LIMIT } = await import("../record-identity-reader");
const { ResolveRecordIdentitiesInteractor } = await import("../resolve-record-identities.interactor");
const { PrismaRecordActivitiesRepo } = await import("@/features/activities/prisma-record-activities.repository");
const { GetRecordActivitiesInteractor } = await import("@/features/activities/get-record-activities.interactor");
const { RecordActivitiesInputSchema } = await import("@/features/activities/record-activities.schema");
const { PrismaMessagingActivitiesRepo } = await import(
  "@/ee/messaging/activities/prisma-messaging-activities.repository"
);
const { MessagingActivitySourceService } = await import("@/ee/messaging/activities/messaging-activity-source.service");
const { messagingActivityIndex } = await import("@/ee/messaging/activities/messaging-activity-index");

const {
  getGetRecordPresentationInteractor,
  getCountPendingMembersInteractor,
  getAdminUpdateUserDetailsInteractor,
  getEventService,
  getWebhookPauseNotifier,
  getWebhookRepo,
  getGetRoleEditorInteractor,
  getGetRolesApiInteractor,
  getUpsertRoleInteractor,
  getDeleteRoleInteractor,
  getUpsertRoutineInteractor,
  getUpsertWebhookInteractor,
  getDeleteWebhookInteractor,
  getGetRecordModelInteractor,
  getQueryTrashInteractor,
  getProviderAvatarService,
  getRecordAccessPolicy,
  getRecordRepo,
  getRoutineRepo,
  getRecordIdentityReader,
  getConnectedAccountRepo,
  getRestoreTrashInteractor,
} = await import("@/core/di");
const { manageWebhooksTool } = await import("@/features/mcp-tools/webhook.mcp-tools");
const { manageRoutinesTool } = await import("@/features/mcp-tools/routine.mcp-tools");
const { manageRolesTool } = await import("@/features/mcp-tools/role.mcp-tools");
const { RoleManagementService } = await import("@/features/role/role-management.service");
const { PrismaRoleRepo } = await import("@/features/role/prisma-role.repository");
const { UpsertRoleSchema } = await import("@/features/role/role-management.schema");
const { RegisterUserInteractor } = await import("@/features/user/register/register-user.interactor");
const { PrismaCompanyRepo } = await import("@/features/company/prisma-company.repository");
const { PrismaWidgetRepo } = await import("@/features/widget/prisma-widget.repository");
const { SaveWidgetInteractor } = await import("@/features/widget/save-widget.interactor");
const { UpdateWidgetLayoutsInteractor } = await import("@/features/widget/update-widget-layouts.interactor");
const { executeMcpTool } = await import("@/features/mcp-tools/mcp-tool");
const { manageDataViewsTool } = await import("@/features/mcp-tools/data-view.mcp-tools");
const { manageRecordDetailLayoutTool } = await import("@/features/mcp-tools/record-model.mcp-tools");

const { createTestRecordOperationService, createTestRecordRepo, createTestDataViewRepo } = await import(
  "@/tests/helpers/record-repository"
);
const { UpsertRecordWidgetInteractor } = await import("@/features/widget/upsert-record-widget.interactor");
const { RecordWidgetReader } = await import("@/features/widget/record-widget-reader");

const { UpsertRecordActivityWidgetInteractor } = await import(
  "@/features/widget/upsert-record-activity-widget.interactor"
);
const { RecordActivityWidgetReader } = await import("@/features/widget/record-activity-widget-reader");
const { RecordActivityQuerySchema } = await import("@/features/activities/record-activities.schema");
const { createTestWorkspaceRegistration } = await import("@/tests/helpers/workspace-registration");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companies: string[] = [];
const textValue = (value: string): RecordScalar => ({ kind: "text", value });
const decimal = (value: string, currency: string | null = "EUR"): RecordScalar => ({
  kind: "decimal",
  value,
  currency,
});

async function fixture() {
  const seed = await runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: {} });
    companies.push(company.id);
    const role = await prisma.userRole.create({
      data: {
        companyId: company.id,
        name: "Administrator",
        isSystemRole: true,
      },
    });
    const memberRole = await prisma.userRole.create({
      data: { companyId: company.id, name: "Member" },
    });
    const admin = await prisma.user.create({
      data: {
        companyId: company.id,
        roleId: role.id,
        firstName: "Admin",
        lastName: "Test",
        email: `${randomUUID()}@example.test`,
        status: "active",
      },
    });
    const member = await prisma.user.create({
      data: {
        companyId: company.id,
        roleId: memberRole.id,
        firstName: "Member",
        lastName: "Test",
        email: `${randomUUID()}@example.test`,
        status: "active",
      },
    });
    return { company, role, memberRole, admin, member };
  });
  const admin = createMockUser({
    ...seed.admin,
    role: { ...seed.role, permissions: [] },
  });
  const member = createMockUser({
    ...seed.member,
    role: { ...seed.memberRole, permissions: [] },
  });
  const repo = createTestRecordRepo();
  const policy = new RecordAccessPolicy(
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
    repo,
  );
  const calculations = new RecordCalculationService(repo);
  const background = { dispatch: () => Promise.resolve() };
  const mutate = new MutateRecordInteractor(
    repo,
    policy,
    new RecordWriteService(repo, policy, calculations),
    background,
    new RecordTrashService(repo, new RecordCalculationService(repo)),
  );
  const read = new GetRecordInteractor(repo, policy);
  const personalization = new PrismaP13nRepo();
  const layouts = new RecordDetailLayoutReader(personalization);
  const readLayout = new ReadRecordDetailLayoutInteractor(repo, policy, layouts);
  const saveLayout = new SaveRecordDetailLayoutInteractor(repo, policy, personalization, layouts);
  const query = new QueryRecordsInteractor(repo, policy);
  const editor = new GetRecordEditorInteractor(
    repo,
    policy,
    layouts,
    new EmbeddedSublistReader(query, personalization),
  );
  const navigation = new GetRecordNavigationInteractor(repo, policy);
  const search = new SearchRecordsInteractor(repo, policy);
  const resolveSearch = new ResolveRecordSearchInteractor(repo, policy);
  const previewDeletion = new PreviewRecordDeletionInteractor(
    repo,
    policy,
    new RecordWriteService(repo, policy, calculations),
  );
  const choices = new GetRecordChoicesInteractor(repo, policy, query);
  const measure = new QueryRecordMeasureInteractor(repo, policy);
  const widgets = new PrismaWidgetRepo();
  const widgetReader = new RecordWidgetReader(
    repo,
    measure,
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
  );
  const writeWidget = new UpsertRecordWidgetInteractor(
    widgets,
    repo,
    policy,
    measure,
    widgetReader,
    createTestDataViewRepo(),
  );
  const configurations = new RecordConfigurationService(repo);
  const preview = new PreviewRecordConfigurationInteractor(repo, policy, configurations);
  const configure = new ApplyRecordConfigurationInteractor(
    repo,
    policy,
    configurations,
    new RecordConfigurationWriter(repo, calculations, getWebhookPauseNotifier()),
    background,
  );
  const model = createCrmPreset(seed.company.id);
  await runWithTenant(admin, () => runInTransaction(() => repo.saveModel(model, admin.id), { timeout: 30000 }));
  const id = (key: string) => presetId(seed.company.id, key);
  const run = <T>(fn: () => Promise<T>, as = admin) => runWithTenant(as, fn);
  const mutation = (value: RecordMutation, as = admin, idempotencyKey = randomUUID(), expectedRevision = 1) =>
    run(() => mutate.invoke({ mutation: value, expectedRevision, idempotencyKey }), as);
  const create = async (
    type: string,
    name: string,
    values: Array<[string, RecordScalar]> = [],
    links?: Extract<RecordMutation, { action: "create" }>["links"],
  ) => {
    const typeId = id(type);
    const result = await mutation({
      action: "create",
      typeId,
      fields: [
        { fieldId: id(`${type}.name`), value: textValue(name) },
        ...values.map(([key, value]) => ({ fieldId: id(key), value })),
      ],
      links,
    });
    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      data: { status: "completed" },
    });
    if (!result.ok || result.data.status !== "completed") throw new Error("Fixture creation failed");
    return recordInvariant(result.data.refs.find((ref) => ref.typeId === typeId));
  };
  const readRecord = async (ref: RecordRef, as = admin) => {
    const result = await run(() => read.invoke(ref), as);
    if (!result.ok) throw result.error;
    return result.data;
  };
  const value = async (ref: RecordRef, field: string, as = admin) =>
    recordInvariant((await readRecord(ref, as)).fields.find((value) => value.fieldId === id(field))).result;
  const update = async (ref: RecordRef, values: Array<[string, RecordScalar | null]>) =>
    mutation({
      action: "update",
      ref,
      expectedVersion: (await readRecord(ref)).version,
      fields: values.map(([key, value]) => ({ fieldId: id(key), value })),
    });
  const worker = () => createTestRecordOperationService(repo, policy, configurations, getWebhookPauseNotifier());
  const activities = new GetRecordActivitiesInteractor(
    new PrismaRecordActivitiesRepo(new PermissionService(), messagingActivityIndex),
    repo,
    policy,
    new RecordHistoryReader(repo),
    new MessagingActivitySourceService(new PrismaMessagingActivitiesRepo(), new RecordIdentityReader(repo, policy), {
      require: () => Promise.resolve(null),
    }),
    { find: () => Promise.resolve(null) },
  );
  const activityWidgets = new PrismaWidgetRepo();
  const activityWidgetReader = new RecordActivityWidgetReader(repo, activities);
  const writeActivityWidget = new UpsertRecordActivityWidgetInteractor(
    activityWidgets,
    repo,
    policy,
    activities,
    activityWidgetReader,
    createTestDataViewRepo(),
  );
  const timeline = (input: Partial<RecordActivitiesInput>, as = admin) =>
    run(
      () =>
        activities.invoke(
          RecordActivitiesInputSchema.parse({
            scope: { records: [], typeIds: [] },
            ...input,
          }),
        ),
      as,
    );
  const cancel = new CancelRecordOperationInteractor(repo, policy);
  const status = new GetRecordOperationInteractor(repo, policy);
  return {
    ...seed,
    admin,
    member,
    repo,
    policy,
    model,
    id,
    run,
    mutation,
    create,
    update,
    value,
    readRecord,
    mutate,
    read,
    editor,
    readLayout,
    saveLayout,
    navigation,
    search,
    resolveSearch,
    previewDeletion,
    query,
    choices,
    measure,
    configure,
    preview,
    worker,
    timeline,
    activityWidgets,
    activityWidgetReader,
    writeActivityWidget,
    cancel,
    status,
    widgets,
    widgetReader,
    writeWidget,
  };
}

async function subscribeRecordEvents(
  f: Awaited<ReturnType<typeof fixture>>,
  overrides: Partial<RecordEventSubscriptionDefinition> = {},
) {
  const definition: RecordEventSubscriptionDefinition = {
    id: randomUUID(),
    kind: "routine",
    ownerUserId: f.admin.id,
    typeId: f.id("service"),
    events: ["record.created", "record.updated", "record.deleted"],
    changedFieldIds: [],
    query: null,
    revision: 1,
    enabled: true,
    ...overrides,
  };
  return f.run(() =>
    prisma.recordEventSubscription.create({
      data: {
        ...definition,
        query: definition.query ?? undefined,
        sources: definition.sources ? (definition.sources as Prisma.InputJsonValue) : Prisma.DbNull,
        companyId: f.company.id,
      },
    }),
  );
}

describeDatabase("configurable record engine", { timeout: 30000 }, () => {
  it("names an unknown requested field in a record query", async () => {
    const f = await fixture();
    const fieldId = randomUUID();
    const result = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: f.id("deal"),
          fields: [fieldId],
          filters: [],
        }),
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        issues: [
          expect.objectContaining({
            path: ["fields"],
            params: { error: CustomErrorCode.recordQueryFieldUnknown, fieldId },
          }),
        ],
      },
    });
  });

  it("atomically bulk-updates live prices, recalculates a shared deal once, and retries without duplicate events", async () => {
    const f = await fixture();
    const a = await f.create("service", "A", [["service.amount", decimal("100")]]);
    const b = await f.create("service", "B", [["service.amount", decimal("200")]]);
    const deal = await f.create("deal", "Bulk price quote");
    for (const service of [a, b]) {
      await f.create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal("2", null)]],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    }
    const before = await Promise.all([a, b, deal].map((ref) => f.readRecord(ref)));
    const patch: RecordMutation = {
      action: "updateMany",
      targets: before.slice(0, 2).map((row) => ({ ref: row.ref, expectedVersion: row.version })),
      fields: [{ fieldId: f.id("service.amount"), value: decimal("175") }],
    };
    const key = randomUUID();
    const result = await f.mutation(patch, f.admin, key);
    expect(result).toMatchObject({ ok: true, data: { status: "completed" } });
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("700"),
    });
    for (const row of before) expect((await f.readRecord(row.ref)).version).toBe(row.version + 1);
    const events = await f.run(() =>
      prisma.eventLog.findMany({
        where: { companyId: f.company.id, causeId: key },
      }),
    );
    expect(new Set(events.map((event) => `${event.subjectTypeId}:${event.subjectId}`)).size).toBe(events.length);
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(await f.mutation(patch, f.admin, key)).toEqual(result);
    expect(
      await f.run(() =>
        prisma.eventLog.count({
          where: { companyId: f.company.id, causeId: key },
        }),
      ),
    ).toBe(events.length);
  });

  it("rolls back an entire bulk selection on an invalid field, stale version, or inaccessible target", async () => {
    const f = await fixture();
    const a = await f.create("service", "A", [["service.amount", decimal("100")]]);
    const b = await f.create("service", "B", [["service.amount", decimal("200")]]);
    const organization = await f.create("organization", "Client");
    const targets = await Promise.all(
      [a, b].map(async (ref) => ({
        ref,
        expectedVersion: (await f.readRecord(ref)).version,
      })),
    );
    expect(
      await f.mutation({
        action: "updateMany",
        targets: [...targets, { ref: organization, expectedVersion: 1 }],
        fields: [{ fieldId: f.id("service.amount"), value: decimal("300") }],
      }),
    ).toMatchObject({ ok: false });
    expect(await f.value(a, "service.amount")).toEqual({
      state: "value",
      value: decimal("100"),
    });
    expect(await f.value(b, "service.amount")).toEqual({
      state: "value",
      value: decimal("200"),
    });
    await f.update(b, [["service.amount", decimal("250")]]);
    expect(
      await f.mutation({
        action: "updateMany",
        targets,
        fields: [{ fieldId: f.id("service.amount"), value: decimal("300") }],
      }),
    ).toMatchObject({
      ok: false,
      error: { issues: [{ params: { kind: "conflict" } }] },
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(a.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn", "update"] }]);
        await f.repo.setAssignments(a, [f.member.id]);
      }),
    );
    const current = await Promise.all(
      [a, b].map(async (ref) => ({
        ref,
        expectedVersion: (await f.readRecord(ref)).version,
      })),
    );
    expect(
      await f.mutation(
        {
          action: "updateMany",
          targets: current,
          fields: [{ fieldId: f.id("service.amount"), value: decimal("300") }],
        },
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.value(a, "service.amount")).toEqual({
      state: "value",
      value: decimal("100"),
    });
    expect(await f.value(b, "service.amount")).toEqual({
      state: "value",
      value: decimal("250"),
    });
  });

  it("resolves channel identifiers with versions for one atomic updateMany without record reads", async () => {
    const f = await fixture();
    const contact = async (firstName: string, identities: Array<{ provider: "mail" | "linkedin"; value: string }>) => {
      const result = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [{ fieldId: f.id("contact.firstName"), value: textValue(firstName) }],
        identities,
      });
      if (!result.ok || result.data.status !== "completed") throw new Error("Identity fixture failed");
      return recordInvariant(result.data.refs.find((ref) => ref.typeId === f.id("contact")));
    };
    const alice = await contact("Alice", [
      { provider: "mail", value: "alice@batch.example.test" },
      { provider: "linkedin", value: "alice-batch-example" },
    ]);
    const bob = await contact("Bob", [{ provider: "mail", value: "bob@batch.example.test" }]);
    const carol = await contact("Carol", [{ provider: "mail", value: "shared@batch.example.test" }]);
    const dave = await contact("Dave", [{ provider: "mail", value: "shared@batch.example.test" }]);
    const eve = await contact("Eve", [{ provider: "mail", value: "eve@batch.example.test" }]);
    await f.update(bob, [["contact.lastName", textValue("Moved")]]);
    const lookup = new ResolveRecordIdentitiesInteractor(f.policy, new RecordIdentityReader(f.repo, f.policy));
    const resolve = async (identifiers: Array<{ provider: "mail" | "linkedin"; value: string }>, as = f.admin) => {
      const result = await f.run(() => lookup.invoke({ identifiers }), as);
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data;
    };
    const identifiers = [
      { provider: "mail" as const, value: "alice@batch.example.test" },
      { provider: "mail" as const, value: "ALICE@batch.example.test" },
      { provider: "linkedin" as const, value: "alice-batch-example" },
      { provider: "mail" as const, value: "bob@batch.example.test" },
      { provider: "mail" as const, value: "shared@batch.example.test" },
      { provider: "mail" as const, value: "eve@batch.example.test" },
      { provider: "mail" as const, value: "unknown@batch.example.test" },
    ];
    const resolved = await resolve(identifiers);
    expect(resolved.schemaRevision).toBe(1);
    expect(resolved.matches.map(({ provider, value }) => ({ provider, value }))).toEqual(identifiers);
    const version = async (ref: RecordRef) => ({ ref, version: (await f.readRecord(ref)).version });
    const [aliceV, bobV, carolV, daveV, eveV] = await Promise.all([alice, bob, carol, dave, eve].map(version));
    expect(bobV.version).toBe(2);
    const refsOf = (index: number) =>
      resolved.matches[index].records.map((record) => ({ ref: record.ref, version: record.version }));
    expect([0, 1, 2].map(refsOf)).toEqual([[aliceV], [aliceV], [aliceV]]);
    expect(refsOf(3)).toEqual([bobV]);
    expect(refsOf(4)).toEqual(expect.arrayContaining([carolV, daveV]));
    expect(refsOf(4)).toHaveLength(2);
    expect(refsOf(5)).toEqual([eveV]);
    expect(resolved.matches[6].records).toEqual([]);
    expect(resolved.matches[0].records[0]).toMatchObject({
      typeLabel: expect.any(String),
      title: "Alice",
      canEdit: true,
    });

    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(alice.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn", "update"] }]);
        await f.repo.setAssignments(alice, [f.member.id]);
        await f.repo.setAssignments(carol, [f.member.id]);
      }),
    );
    const restricted = await resolve(identifiers, f.member);
    expect(restricted.matches.map((match) => match.records.map((record) => record.ref))).toEqual([
      [alice],
      [alice],
      [alice],
      [],
      [carol],
      [],
      [],
    ]);

    const owners = vi.spyOn(f.repo, "getIdentityOwnersCompanyWide");
    const reads = vi.spyOn(f.repo, "searchRecords");
    const models = vi.spyOn(f.repo, "getModel");
    await resolve(identifiers);
    const small = [owners, reads, models].map((spy) => spy.mock.calls.length);
    expect(small).toEqual([1, 1, models.mock.calls.length]);
    for (const spy of [owners, reads, models]) spy.mockClear();
    const bulk = await resolve([
      ...identifiers,
      ...Array.from({ length: 1000 - identifiers.length }, (_, index) => ({
        provider: "mail" as const,
        value: `missing-${index}@batch.example.test`,
      })),
    ]);
    expect(bulk.matches).toHaveLength(1000);
    expect(bulk.matches.slice(0, identifiers.length)).toEqual(resolved.matches);
    expect(owners).toHaveBeenCalledTimes(2);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(models).toHaveBeenCalledTimes(small[2]);
    vi.restoreAllMocks();
    expect(
      await f.run(() =>
        lookup.invoke({
          identifiers: Array.from({ length: 1001 }, (_, index) => ({
            provider: "mail" as const,
            value: `over-${index}@batch.example.test`,
          })),
        }),
      ),
    ).toMatchObject({ ok: false });

    const targets = [
      ...new Map(
        resolved.matches
          .filter((match) => match.records.length === 1)
          .flatMap((match) => match.records)
          .map((record) => [
            `${record.ref.typeId}:${record.ref.recordId}`,
            { ref: record.ref, expectedVersion: record.version },
          ]),
      ).values(),
    ];
    expect(targets.map((target) => target.ref)).toEqual([alice, bob, eve]);
    const patch = (expectedVersions = targets): RecordMutation => ({
      action: "updateMany",
      targets: expectedVersions,
      fields: [{ fieldId: f.id("contact.lastName"), value: textValue("Batch") }],
    });
    expect(
      await f.mutation(
        { ...patch(), targets: Array.from({ length: 101 }, () => targets[0]) } as RecordMutation,
        f.admin,
        randomUUID(),
        resolved.schemaRevision,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.mutation(patch(), f.admin, randomUUID(), resolved.schemaRevision + 1)).toMatchObject({
      ok: false,
      error: { issues: [{ params: { kind: "conflict" } }] },
    });

    await f.update(eve, [["contact.lastName", textValue("Concurrent")]]);
    expect(await f.mutation(patch(), f.admin, randomUUID(), resolved.schemaRevision)).toMatchObject({
      ok: false,
      error: { issues: [{ params: { kind: "conflict" } }] },
    });
    for (const [ref, lastName] of [
      [alice, null],
      [bob, "Moved"],
      [eve, "Concurrent"],
    ] as const) {
      expect(await f.value(ref, "contact.lastName")).toEqual(
        lastName ? { state: "value", value: textValue(lastName) } : expect.objectContaining({ state: "missing" }),
      );
    }

    const fresh = await resolve(identifiers);
    const freshTargets = [alice, bob, eve].map((ref) => ({
      ref,
      expectedVersion: recordInvariant(
        fresh.matches.flatMap((match) => match.records).find((record) => record.ref.recordId === ref.recordId),
      ).version,
    }));
    const key = randomUUID();
    const applied = await f.mutation(patch(freshTargets), f.admin, key, fresh.schemaRevision);
    expect(applied).toMatchObject({ ok: true, data: { status: "completed" } });
    expect(await f.mutation(patch(freshTargets), f.admin, key, fresh.schemaRevision)).toEqual(applied);
    for (const target of freshTargets) {
      const record = await f.readRecord(target.ref);
      expect(record.version).toBe(target.expectedVersion + 1);
      expect(await f.value(target.ref, "contact.lastName")).toEqual({ state: "value", value: textValue("Batch") });
    }
    expect(await f.value(carol, "contact.lastName")).toEqual(expect.objectContaining({ state: "missing" }));
  });

  it("previews and deletes one combined selection with cascaded line items and unchanged catalog records", async () => {
    const f = await fixture();
    const service = await f.create("service", "Catalog", [["service.amount", decimal("25")]]);
    const deals = await Promise.all([f.create("deal", "A"), f.create("deal", "B")]);
    const lines = [];
    for (const deal of deals) {
      lines.push(
        await f.create(
          "lineItem",
          "Line",
          [],
          [
            {
              relationId: f.id("lineItem.deal"),
              direction: "outgoing",
              record: deal,
            },
            {
              relationId: f.id("lineItem.service"),
              direction: "outgoing",
              record: service,
            },
          ],
        ),
      );
    }
    const targets = await Promise.all(
      deals.map(async (ref) => ({
        ref,
        expectedVersion: (await f.readRecord(ref)).version,
      })),
    );
    const preview = await f.run(() => f.previewDeletion.invoke({ targets, expectedRevision: 1 }));
    expect(preview).toMatchObject({
      ok: true,
      data: {
        targets,
        removedLinks: 4,
        removedRecords: expect.arrayContaining([
          { typeId: f.id("deal"), label: "Deals", count: 2 },
          { typeId: f.id("lineItem"), label: "Line items", count: 2 },
        ]),
      },
    });
    if (!preview.ok) throw preview.error;
    expect(
      await f.mutation({
        action: "deleteMany",
        targets,
        expectedImpactHash: preview.data.impactHash,
      }),
    ).toMatchObject({ ok: true, data: { status: "completed" } });
    for (const ref of [...deals, ...lines]) expect(await f.run(() => f.repo.getRecordCompanyWide(ref))).toBeNull();
    expect(await f.value(service, "service.amount")).toEqual({
      state: "value",
      value: decimal("25"),
    });
  });

  it("orders a type's fields by their saved positions after a reorder without moving other types", async () => {
    const f = await fixture();
    const model = await f.run(() => f.repo.getModel());
    const order = (typeId: string, fields = model.fields) =>
      fields.filter((field) => field.typeId === typeId).map((field) => field.id);
    const reversed = model.fields.filter((field) => field.typeId === f.id("deal")).reverse();
    const result = await f.run(() =>
      f.configure.invoke({
        expectedRevision: model.revision,
        idempotencyKey: randomUUID(),
        operations: reversed.map((field, position) => ({
          operation: "putField" as const,
          field: { ...omit(field, "publishedSummary"), position },
        })),
      }),
    );
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, data: { schemaRevision: model.revision + 1 } });
    const saved = await f.run(() => f.repo.getModel());
    expect(order(f.id("deal"), saved.fields)).toEqual(reversed.map((field) => field.id));
    expect(saved.fields.filter((field) => field.typeId === f.id("deal")).map((field) => field.position)).toEqual(
      reversed.map((_, position) => position),
    );
    expect(order(f.id("contact"), saved.fields)).toEqual(order(f.id("contact")));
    expect(order(f.id("lineItem"), saved.fields)).toEqual(order(f.id("lineItem")));
  });

  it("exports filtered generic records and omits links to inaccessible records", async () => {
    const f = await fixture();
    const organization = await f.create("organization", "Private Organization");
    const createContact = async (firstName: string, lastName: string, linked = false) => {
      const result = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [
          { fieldId: f.id("contact.firstName"), value: textValue(firstName) },
          { fieldId: f.id("contact.lastName"), value: textValue(lastName) },
        ],
        ...(linked
          ? {
              links: [
                {
                  relationId: f.id("contact.organizations"),
                  direction: "outgoing" as const,
                  record: organization,
                },
              ],
            }
          : {}),
      });
      expect(result, JSON.stringify(result)).toMatchObject({
        ok: true,
        data: { status: "completed" },
      });
      if (!result.ok || result.data.status !== "completed") throw new Error("Fixture creation failed");
      return recordInvariant(result.data.refs.find((ref) => ref.typeId === f.id("contact")));
    };
    const visible = await createContact("Visible", "Contact", true);
    await createContact("Other", "Contact");
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const input = {
      typeId: f.id("contact"),
      search: "Visible Contact",
      filters: [],
      relationships: [],
      sort: [],
    };

    const admin = await f.run(() => exporter.invoke(input));
    expect(admin, JSON.stringify(admin)).toMatchObject({
      ok: true,
      data: {
        format: "customermates-records",
        version: 1,
        typeId: f.id("contact"),
        records: [{ ref: visible }],
        links: [
          {
            relationId: f.id("contact.organizations"),
            source: visible,
            target: organization,
          },
        ],
      },
    });
    if (!admin.ok) throw admin.error;
    expect(admin.data.records).toHaveLength(1);

    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.id("contact"), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const member = await f.run(() => exporter.invoke(input), f.member);
    expect(member, JSON.stringify(member)).toMatchObject({
      ok: true,
      data: { records: [{ ref: visible }], links: [] },
    });
  });

  it("returns export budget failures without hiding unexpected errors and remains retryable", async () => {
    const f = await fixture();
    const source = await f.create("service", "Retryable export", [["service.amount", decimal("12.125")]]);
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const input = { typeId: source.typeId, filters: [], relationships: [], sort: [] };
    const query = vi.spyOn(f.repo, "query");
    try {
      query.mockRejectedValueOnce(unwindFailure(CustomErrorCode.recordCalculationBudget));
      const rejected = await f.run(() => exporter.invoke(input));
      expect(rejected).toMatchObject({ ok: false });
      expect(rejected).not.toHaveProperty("data");
      if (rejected.ok) throw new Error("Budget failure unexpectedly exported a document");
      expect(interactorFailureStatus(rejected.error)).toBe(400);
      expect(rejected.error.issues).toEqual([
        expect.objectContaining({
          code: "custom",
          params: expect.objectContaining({ error: CustomErrorCode.recordCalculationBudget }),
        }),
      ]);
      const unexpected = new Error("Unexpected export database failure");
      query.mockRejectedValueOnce(unexpected);
      await expect(f.run(() => exporter.invoke(input))).rejects.toBe(unexpected);
    } finally {
      query.mockRestore();
    }
    const retried = await f.run(() => exporter.invoke(input));
    if (!retried.ok) throw retried.error;
    expect(retried.data.records.map((row) => row.ref)).toEqual([source]);
    expect(retried.data.records[0].fields.find((field) => field.fieldId === f.id("service.amount"))?.result).toEqual({
      state: "value",
      value: decimal("12.125"),
    });
  });

  it("round-trips a list with a Channels field through export and import and reports identity changes on the field", async () => {
    const f = await fixture();
    const contactTypeId = f.id("contact");
    const channelsId = f.id("capability.identity");
    const created = await f.mutation({
      action: "create",
      typeId: contactTypeId,
      fields: [{ fieldId: f.id("contact.firstName"), value: textValue("Roundtrip") }],
      identities: [{ provider: "mail", value: "roundtrip@example.test" }],
    });
    if (!created.ok || created.data.status !== "completed") throw new Error(JSON.stringify(created));
    const ref = recordInvariant(created.data.refs.find((candidate) => candidate.typeId === contactTypeId));
    const [event] = await f.run(() =>
      prisma.eventLog.findMany({ where: { companyId: f.company.id, subjectId: ref.recordId, kind: "record.created" } }),
    );
    expect((event?.payload as { changedFieldIds: string[] }).changedFieldIds).toContain(channelsId);
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: (await f.readRecord(ref)).version,
        fields: [{ fieldId: channelsId, value: textValue("roundtrip@example.test") }],
      }),
    ).toMatchObject({ ok: false });
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const exported = await f.run(() =>
      exporter.invoke({ typeId: contactTypeId, search: "Roundtrip", filters: [], relationships: [], sort: [] }),
    );
    if (!exported.ok) throw exported.error;
    expect(exported.data.records[0].fields.some((field) => field.fieldId === channelsId)).toBe(false);
    expect(exported.data.records[0].identities).toMatchObject([{ value: "roundtrip@example.test" }]);
    const copy = { typeId: contactTypeId, recordId: randomUUID() };
    const imported = await f.run(() =>
      importer.invoke({
        document: { ...exported.data, records: exported.data.records.map((row) => ({ ...row, ref: copy })) },
        mode: "create",
        idempotencyKey: randomUUID(),
      }),
    );
    expect(imported, JSON.stringify(imported)).toMatchObject({ ok: true, data: { created: 1 } });
    expect((await f.readRecord(copy)).identities).toMatchObject([{ value: "roundtrip@example.test" }]);
  });

  it("imports a generic export atomically with stable IDs and idempotent retries", async () => {
    const f = await fixture();
    const original = await f.create("service", "Transfer source", [["service.amount", decimal("123.45")]]);
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const imported = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const exported = await f.run(() =>
      exporter.invoke({
        typeId: f.id("service"),
        search: "Transfer source",
        filters: [],
        relationships: [],
        sort: [],
      }),
    );
    if (!exported.ok) throw exported.error;
    expect(exported.data.records).toHaveLength(1);
    const newId = randomUUID();
    const document = {
      ...exported.data,
      records: exported.data.records.map((row) => ({
        ...row,
        ref: { ...row.ref, recordId: newId },
      })),
    };
    const request = {
      document,
      mode: "create" as const,
      idempotencyKey: randomUUID(),
    };
    const first = await f.run(() => imported.invoke(request));
    expect(first, JSON.stringify(first)).toMatchObject({
      ok: true,
      data: { created: 1, updated: 0, linked: 0 },
    });
    const repeat = await f.run(() => imported.invoke(request));
    expect(repeat).toEqual(first);
    expect(await f.value({ typeId: f.id("service"), recordId: newId }, "service.amount")).toEqual({
      state: "value",
      value: decimal("123.45"),
    });
    const existing = await f.run(() => imported.invoke({ ...request, idempotencyKey: randomUUID() }));
    expect(existing).toMatchObject({ ok: false });
    const rolledBackId = randomUUID();
    const partial = await f.run(() =>
      imported.invoke({
        document: {
          ...exported.data,
          records: [
            {
              ...exported.data.records[0],
              ref: { ...original, recordId: rolledBackId },
            },
            exported.data.records[0],
          ],
        },
        mode: "create",
        idempotencyKey: randomUUID(),
      }),
    );
    expect(partial).toMatchObject({ ok: false });
    expect(
      await f.run(() =>
        f.repo.getRecordCompanyWide({
          typeId: f.id("service"),
          recordId: rolledBackId,
        }),
      ),
    ).toBeNull();
    const stale = await f.run(() =>
      imported.invoke({
        document: {
          ...exported.data,
          records: [{ ...exported.data.records[0], version: 1000 }],
        },
        mode: "update",
        idempotencyKey: randomUUID(),
      }),
    );
    expect(stale).toMatchObject({ ok: false });
    expect(await f.value(original, "service.amount")).toEqual({
      state: "value",
      value: decimal("123.45"),
    });
  });

  it("imports sparse rows: omitted fields stay unset on create and unchanged on update, missing clears them", async () => {
    const f = await fixture();
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const contact = { typeId: f.id("contact"), recordId: randomUUID() };
    const text = (fieldKey: string, value: string) => ({
      fieldId: f.id(fieldKey),
      result: { state: "value" as const, value: textValue(value) },
    });
    const run = (mode: "create" | "update", records: unknown[]) =>
      f.run(() =>
        importer.invoke(
          ImportRecordsSchema.parse({
            mode,
            idempotencyKey: randomUUID(),
            document: {
              format: "customermates-records",
              version: 1,
              typeId: f.id("contact"),
              schemaRevision: 1,
              records,
            },
          }),
        ),
      );

    expect(await run("create", [{ ref: contact, fields: [text("contact.firstName", "Ada")] }])).toMatchObject({
      ok: true,
      data: { created: 1, updated: 0 },
    });
    expect(await f.value(contact, "contact.firstName")).toEqual({ state: "value", value: textValue("Ada") });
    expect(await f.value(contact, "contact.lastName")).toMatchObject({ state: "missing" });

    expect(await run("update", [{ ref: contact, fields: [text("contact.lastName", "Lovelace")] }])).toMatchObject({
      ok: true,
      data: { created: 0, updated: 1 },
    });
    expect(await f.value(contact, "contact.firstName")).toEqual({ state: "value", value: textValue("Ada") });
    expect(await f.value(contact, "contact.lastName")).toEqual({ state: "value", value: textValue("Lovelace") });
    expect((await f.readRecord(contact)).assignedUserIds).toEqual([f.admin.id]);

    expect(
      await run("update", [
        { ref: contact, fields: [{ fieldId: f.id("contact.lastName"), result: { state: "missing" } }] },
      ]),
    ).toMatchObject({ ok: true });
    expect(await f.value(contact, "contact.lastName")).toMatchObject({ state: "missing" });
    expect(await f.value(contact, "contact.firstName")).toEqual({ state: "value", value: textValue("Ada") });

    expect(
      await run("update", [{ ref: contact, version: 1, fields: [text("contact.firstName", "Grace")] }]),
    ).toMatchObject({ ok: false });
    expect(await f.value(contact, "contact.firstName")).toEqual({ state: "value", value: textValue("Ada") });
    const { version } = await f.readRecord(contact);
    expect(
      await run("update", [{ ref: contact, version, fields: [text("contact.firstName", "Grace")] }]),
    ).toMatchObject({
      ok: true,
    });
    expect(await f.value(contact, "contact.firstName")).toEqual({ state: "value", value: textValue("Grace") });
  });

  it("patches different values per record with links and unlinks in one atomic import", async () => {
    const f = await fixture();
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const relationId = f.id("contact.organizations");
    const first = await f.create("organization", "First organization");
    const second = await f.create("organization", "Second organization");
    const contact = async (
      firstName: string,
      links?: Array<{ relationId: string; direction: "outgoing"; record: RecordRef }>,
    ) => {
      const created = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [{ fieldId: f.id("contact.firstName"), value: textValue(firstName) }],
        links,
      });
      if (!created.ok || created.data.status !== "completed") throw new Error("Fixture creation failed");
      return recordInvariant(created.data.refs.find((ref) => ref.typeId === f.id("contact")));
    };
    const moving = await contact("Moving", [{ relationId, direction: "outgoing", record: first }]);
    const renamed = await contact("Renamed");
    const document = {
      format: "customermates-records" as const,
      version: 1 as const,
      typeId: f.id("contact"),
      schemaRevision: 1,
      records: [
        { ref: moving, fields: [] },
        {
          ref: renamed,
          fields: [
            { fieldId: f.id("contact.firstName"), result: { state: "value" as const, value: textValue("Bea") } },
          ],
        },
      ],
      links: [{ relationId, source: moving, target: second }],
      unlinks: [{ relationId, source: moving, target: first }],
    };

    const request = (mode: "create" | "update") =>
      ImportRecordsSchema.parse({ mode, idempotencyKey: randomUUID(), document });
    expect(await f.run(() => importer.invoke(request("create")))).toMatchObject({ ok: false });
    const patched = await f.run(() => importer.invoke(request("update")));
    expect(patched, JSON.stringify(patched)).toMatchObject({
      ok: true,
      data: { created: 0, updated: 2, linked: 1, unlinked: 1 },
    });
    const targets = await f.run(() => f.repo.linkedRecordsCompanyWide(moving, relationId, "outgoing"));
    expect(targets.map((target) => target.recordId)).toEqual([second.recordId]);
    expect(await f.value(moving, "contact.firstName")).toEqual({ state: "value", value: textValue("Moving") });
    expect(await f.value(renamed, "contact.firstName")).toEqual({ state: "value", value: textValue("Bea") });
  });

  it("exports large lists page by page and accepts a page back as an import document", async () => {
    const f = await fixture();
    for (const name of ["Paged A", "Paged B", "Paged C"]) await f.create("service", name);
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const page = (number: number) =>
      f.run(() =>
        exporter.invoke({
          typeId: f.id("service"),
          search: "Paged",
          filters: [],
          relationships: [],
          sort: [{ fieldId: f.id("service.name"), direction: "asc" }],
          page: number,
          pageSize: 2,
        }),
      );
    const firstPage = await page(1);
    const secondPage = await page(2);
    if (!firstPage.ok || !secondPage.ok) throw new Error("Paged export failed");
    expect(firstPage.data).toMatchObject({ total: 3, nextPage: 2 });
    expect(secondPage.data).toMatchObject({ total: 3, nextPage: null });
    const ids = [...firstPage.data.records, ...secondPage.data.records].map((row) => row.ref.recordId);
    expect(new Set(ids).size).toBe(3);

    const reimported = await f.run(() =>
      importer.invoke({ mode: "update", idempotencyKey: randomUUID(), document: firstPage.data }),
    );
    expect(reimported, JSON.stringify(reimported)).toMatchObject({ ok: true, data: { updated: 2 } });
  });

  it("restores readable links and rolls back an import when the target is inaccessible", async () => {
    const f = await fixture();
    const service = await f.create("service", "Catalog target");
    const task = await f.create(
      "task",
      "Linked task",
      [],
      [
        {
          relationId: f.id("task.services"),
          direction: "outgoing",
          record: service,
        },
      ],
    );
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const imported = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const exported = await f.run(() =>
      exporter.invoke({
        typeId: f.id("task"),
        search: "Linked task",
        filters: [],
        relationships: [],
        sort: [],
      }),
    );
    if (!exported.ok) throw exported.error;
    expect(exported.data.links).toEqual([{ relationId: f.id("task.services"), source: task, target: service }]);
    const copyId = randomUUID();
    const copy = {
      ...exported.data,
      records: exported.data.records.map((row) => ({
        ...row,
        ref: { ...row.ref, recordId: copyId },
      })),
      links: exported.data.links.map((link) => ({
        ...link,
        source: { ...link.source, recordId: copyId },
      })),
    };
    const restored = await f.run(() =>
      imported.invoke({
        document: copy,
        mode: "create",
        idempotencyKey: randomUUID(),
      }),
    );
    expect(restored).toMatchObject({
      ok: true,
      data: { created: 1, linked: 1 },
    });
    expect(
      await f.run(() =>
        f.repo.linkedRecordsCompanyWide({ typeId: f.id("task"), recordId: copyId }, f.id("task.services"), "outgoing"),
      ),
    ).toEqual([service]);

    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(f.id("task"), [{ roleId: f.memberRole.id, actions: ["create", "readOwn"] }]),
      ),
    );
    const blockedId = randomUUID();
    const blocked = await f.run(
      () =>
        imported.invoke({
          document: {
            ...copy,
            records: copy.records.map((row) => ({
              ...row,
              ref: { ...row.ref, recordId: blockedId },
              assignedUserIds: [f.member.id],
            })),
            links: copy.links.map((link) => ({
              ...link,
              source: { ...link.source, recordId: blockedId },
            })),
          },
          mode: "create",
          idempotencyKey: randomUUID(),
        }),
      f.member,
    );
    expect(blocked).toMatchObject({ ok: false });
    expect(
      await f.run(() =>
        f.repo.getRecordCompanyWide({
          typeId: f.id("task"),
          recordId: blockedId,
        }),
      ),
    ).toBeNull();
  });

  it("omits archived relationships and types from transfer documents without deleting retained associations", async () => {
    const f = await fixture();
    const definition: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType",
          reference: "$sources",
          label: "Source",
          pluralLabel: "Sources",
          description: "",
          icon: "list",
          embedded: false,
          accessPresetId: null,
        },
        {
          operation: "createType",
          reference: "$targets",
          label: "Target",
          pluralLabel: "Targets",
          description: "",
          icon: "list",
          embedded: false,
          accessPresetId: null,
        },
        {
          operation: "putRelationship",
          relationship: {
            id: "$transferRelationship",
            sourceTypeId: "$sources",
            targetTypeId: "$targets",
            sourceLabel: "Targets",
            targetLabel: "Sources",
            sourceCardinality: "many",
            targetCardinality: "many",
            onSourceDelete: "unlink",
            onTargetDelete: "unlink",
            messagesOnSource: false,
            messagesOnTarget: false,
            archived: false,
          },
        },
      ],
    };
    const preview = await f.run(() => f.preview.invoke(definition));
    if (!preview.ok) throw preview.error;
    expect(preview.data.valid).toBe(true);
    const refId = (reference: string) =>
      recordInvariant(preview.data.references.find((item) => item.reference === reference)).id;
    expect(await f.run(() => f.configure.invoke(definition))).toMatchObject({ ok: true, data: { schemaRevision: 2 } });
    const create = async (
      reference: string,
      label: string,
      links?: Extract<RecordMutation, { action: "create" }>["links"],
    ) => {
      const result = await f.mutation(
        {
          action: "create",
          typeId: refId(reference),
          fields: [{ fieldId: refId(`${reference}.name`), value: textValue(label) }],
          links,
        },
        f.admin,
        randomUUID(),
        2,
      );
      if (!result.ok || result.data.status !== "completed") throw new Error("Archived transfer fixture failed");
      return recordInvariant(result.data.refs.find((item) => item.typeId === refId(reference)));
    };
    const target = await create("$targets", "Retained target");
    const source = await create("$sources", "Transfer source", [
      {
        relationId: refId("$transferRelationship"),
        direction: "outgoing",
        record: target,
      },
    ]);
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const before = await f.run(() =>
      exporter.invoke({ typeId: source.typeId, filters: [], relationships: [], sort: [] }),
    );
    if (!before.ok) throw before.error;
    expect(before.data.links).toEqual([{ relationId: refId("$transferRelationship"), source, target }]);
    const model = await f.run(() => f.repo.getModel());
    const relation = recordInvariant(model.relationships.find((item) => item.id === refId("$transferRelationship")));
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "delete", target: { kind: "relationship", id: relation.id } }],
        }),
      ),
    ).toMatchObject({ ok: true, data: { schemaRevision: 3 } });
    const roundTrip = async () => {
      const exported = await f.run(() =>
        exporter.invoke({ typeId: source.typeId, filters: [], relationships: [], sort: [] }),
      );
      if (!exported.ok) throw exported.error;
      expect(exported.data.records.map((row) => row.ref)).toEqual([source]);
      expect(exported.data.links).toEqual([]);
      expect(
        await f.run(() =>
          importer.invoke({
            mode: "update",
            idempotencyKey: randomUUID(),
            document: exported.data,
          }),
        ),
      ).toMatchObject({ ok: true });
      expect(
        await f.run(() =>
          prisma.recordLink.count({
            where: {
              companyId: f.company.id,
              relationId: relation.id,
              sourceTypeId: source.typeId,
              sourceId: source.recordId,
              targetTypeId: target.typeId,
              targetId: target.recordId,
            },
          }),
        ),
      ).toBe(1);
      expect(
        (await f.readRecord(source)).fields.find((field) => field.fieldId === refId("$sources.name"))?.result,
      ).toEqual({ state: "value", value: textValue("Transfer source") });
    };
    await roundTrip();
    const current = await f.run(() => f.repo.getModel());
    const targetType = recordInvariant(current.types.find((item) => item.id === target.typeId));
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: current.revision,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "delete", target: { kind: "type", id: targetType.id } }],
        }),
      ),
    ).toMatchObject({ ok: true });
    await roundTrip();
  });

  it("exports and restores embedded deal line items with live and saved pricing", async () => {
    const f = await fixture();
    const service = await f.create("service", "Transfer catalog", [["service.amount", decimal("1000")]]);
    const deal = await f.create("deal", "Transfer deal", [
      ["deal.stage", { kind: "select", value: f.id("deal.stage.proposal") }],
    ]);
    const line = async (quantity: string) =>
      f.create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal(quantity, null)]],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    const saved = await line("2");
    const live = await line("1");
    expect(await f.update(saved, [["lineItem.pricingMode", { kind: "select", value: "saved" }]])).toMatchObject({
      ok: true,
    });
    await f.update(service, [["service.amount", decimal("1200")]]);
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("3200"),
    });

    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const exported = await f.run(() =>
      exporter.invoke({
        typeId: f.id("deal"),
        search: "Transfer deal",
        filters: [],
        relationships: [],
        sort: [],
      }),
    );
    if (!exported.ok) throw exported.error;
    expect(exported.data.records.map((row) => row.ref)).toEqual(expect.arrayContaining([deal, saved, live]));
    expect(exported.data.links).toEqual(
      expect.arrayContaining([
        { relationId: f.id("lineItem.deal"), source: saved, target: deal },
        { relationId: f.id("lineItem.service"), source: live, target: service },
      ]),
    );
    const ids = new Map(exported.data.records.map((row) => [`${row.ref.typeId}:${row.ref.recordId}`, randomUUID()]));
    const copyRef = (ref: RecordRef) => ({
      ...ref,
      recordId: ids.get(`${ref.typeId}:${ref.recordId}`) ?? ref.recordId,
    });
    const copy = {
      ...exported.data,
      records: exported.data.records.map((row) => ({
        ...row,
        ref: copyRef(row.ref),
      })),
      links: exported.data.links.map((link) => ({
        ...link,
        source: copyRef(link.source),
        target: copyRef(link.target),
      })),
    };
    const result = await f.run(() =>
      importer.invoke({
        document: copy,
        mode: "create",
        idempotencyKey: randomUUID(),
      }),
    );
    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      data: { created: 3, linked: 2 },
    });
    expect(await f.value(copyRef(deal), "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("3200"),
    });
    expect(await f.value(copyRef(deal), "deal.weightedValue")).toEqual({
      state: "value",
      value: decimal("1920"),
    });
    expect(await f.value(copyRef(saved), "lineItem.savedPrice")).toEqual({
      state: "value",
      value: decimal("1000"),
    });
    expect(await f.value(copyRef(live), "lineItem.effectivePrice")).toEqual({
      state: "value",
      value: decimal("1200"),
    });
  });

  it("exports every embedded record across database pages without duplicating or truncating children", async () => {
    const f = await fixture();
    const deal = await f.create("deal", "Paged transfer");
    const ids = Array.from({ length: 2_600 }, () => randomUUID());
    await f.run(async () => {
      await prisma.crmRecord.createMany({
        data: ids.map((id) => ({
          companyId: f.company.id,
          typeId: f.id("lineItem"),
          id,
        })),
      });
      await prisma.recordLink.createMany({
        data: ids.map((id) => ({
          companyId: f.company.id,
          relationId: f.id("lineItem.deal"),
          sourceTypeId: f.id("lineItem"),
          sourceId: id,
          targetTypeId: deal.typeId,
          targetId: deal.recordId,
        })),
      });
    });
    const exported = await f.run(() =>
      new ExportRecordsInteractor(f.repo, f.policy, getEventService()).invoke({
        typeId: deal.typeId,
        search: "Paged transfer",
        filters: [],
        relationships: [],
        sort: [],
      }),
    );
    if (!exported.ok) throw exported.error;
    expect(exported.data.records).toHaveLength(ids.length + 1);
    expect(exported.data.links).toHaveLength(ids.length);
    expect(
      exported.data.records.filter((row) => row.ref.typeId === f.id("lineItem")).map((row) => row.ref.recordId),
    ).toEqual(expect.arrayContaining(ids));
  }, 30000);

  it("restricts a calculation over an unreadable type on every record, including records without related data", async () => {
    const f = await fixture();
    const service = await f.create("service", "Hidden catalog", [["service.amount", decimal("50")]]);
    const deal = await f.create("deal", "Readable deal");
    const empty = await f.create("deal", "Deal without lines");
    const addLine = (links: Extract<RecordMutation, { action: "create" }>["links"]) =>
      f.create("lineItem", "Line", [["lineItem.quantity", decimal("2", null)]], links);
    const linked = await addLine([
      { relationId: f.id("lineItem.deal"), direction: "outgoing", record: deal },
      { relationId: f.id("lineItem.service"), direction: "outgoing", record: service },
    ]);
    const unlinked = await addLine([{ relationId: f.id("lineItem.deal"), direction: "outgoing", record: deal }]);
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const results = async (as: typeof f.admin, fieldId: string) => {
      const exported = await f.run(
        () =>
          new ExportRecordsInteractor(f.repo, f.policy, getEventService()).invoke({
            typeId: deal.typeId,
            filters: [],
            relationships: [],
            sort: [],
          }),
        as,
      );
      if (!exported.ok) throw exported.error;
      return new Map(
        exported.data.records.map((row) => [
          row.ref.recordId,
          row.fields.find((field) => field.fieldId === f.id(fieldId))?.result,
        ]),
      );
    };

    const member = await results(f.member, "lineItem.effectivePrice");
    expect(member.get(linked.recordId)).toEqual({ state: "restricted" });
    expect(member.get(unlinked.recordId)).toEqual({ state: "restricted" });
    const admin = await results(f.admin, "lineItem.effectivePrice");
    expect(admin.get(unlinked.recordId)).not.toEqual({ state: "restricted" });
    expect((await results(f.member, "deal.totalValue")).get(empty.recordId)).not.toEqual({ state: "restricted" });
  });

  it("limits embedded export to readable parents and redacts restricted child calculations", async () => {
    const f = await fixture();
    const service = await f.create("service", "Private catalog", [["service.amount", decimal("50")]]);
    const visible = await f.create("deal", "Assigned deal");
    const hidden = await f.create("deal", "Other deal");
    const addLine = (deal: RecordRef) =>
      f.create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal("2", null)]],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    const visibleLine = await addLine(visible);
    const hiddenLine = await addLine(hidden);
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setAssignments(visible, [f.member.id]);
        await f.repo.setGrants(visible.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
      }),
    );
    const exported = await f.run(
      () =>
        new ExportRecordsInteractor(f.repo, f.policy, getEventService()).invoke({
          typeId: visible.typeId,
          filters: [],
          relationships: [],
          sort: [],
        }),
      f.member,
    );
    if (!exported.ok) throw exported.error;
    expect(exported.data.records.map((row) => row.ref)).toEqual(expect.arrayContaining([visible, visibleLine]));
    expect(exported.data.records.map((row) => row.ref)).not.toEqual(expect.arrayContaining([hidden, hiddenLine]));
    expect(exported.data.records).toHaveLength(2);
    expect(exported.data.links).toEqual([
      {
        relationId: f.id("lineItem.deal"),
        source: visibleLine,
        target: visible,
      },
    ]);
    expect(
      exported.data.records
        .find((row) => row.ref.recordId === visibleLine.recordId)
        ?.fields.find((field) => field.fieldId === f.id("lineItem.amount"))?.result,
    ).toEqual({ state: "restricted" });
  });

  afterAll(async () => {
    await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: { in: companies } } }));
  }, 120000);

  it("captures event-time filter matches and rejects obsolete subscription revisions at delivery", async () => {
    const f = await fixture();
    const subscription = await subscribeRecordEvents(f, {
      query: {
        typeId: f.id("service"),
        filters: [
          {
            fieldId: f.id("service.amount"),
            operator: "gt",
            value: decimal("10"),
          },
        ],
        relationships: [],
      },
    });
    const service = await f.create("service", "Initially below threshold", [["service.amount", decimal("5")]]);
    const events = () =>
      f.run(() =>
        prisma.eventLog.findMany({
          where: {
            companyId: f.company.id,
            subjectTypeId: service.typeId,
            subjectId: service.recordId,
          },
          orderBy: { createdAt: "asc" },
          include: { matches: true },
        }),
      );
    expect((await events())[0]?.matches).toHaveLength(0);
    expect(await f.update(service, [["service.amount", decimal("20")]])).toMatchObject({ ok: true });
    const matchedEvent = recordInvariant((await events()).at(-1));
    expect(matchedEvent.matches).toMatchObject([{ subscriptionId: subscription.id, subscriptionRevision: 1 }]);
    expect(await f.update(service, [["service.amount", decimal("5")]])).toMatchObject({ ok: true });
    const captured = await events();
    expect(captured.map((event) => event.matches.length)).toEqual([0, 1, 0]);
    const reader = createTestRecordRecipientReader();
    const request = {
      companyId: f.company.id,
      userId: f.admin.id,
      eventId: matchedEvent.id,
      subscriptionId: subscription.id,
    };
    expect(await runWithoutTenant(() => reader.readEvent(request))).toMatchObject({
      id: matchedEvent.id,
    });
    expect(
      await runWithoutTenant(() =>
        reader.readEvent({
          ...request,
          eventId: recordInvariant(captured[0]).id,
        }),
      ),
    ).toBeNull();
    await f.run(() =>
      prisma.recordEventSubscription.update({
        where: {
          companyId: f.company.id,
          companyId_id: { companyId: f.company.id, id: subscription.id },
        },
        data: { revision: { increment: 1 } },
      }),
    );
    expect(await runWithoutTenant(() => reader.readEvent(request))).toBeNull();
    expect((await events()).map((event) => event.matches.length)).toEqual([0, 1, 0]);
  });

  it("matches several record sources under one subscription without duplicate delivery", async () => {
    const f = await fixture();
    const subscription = await subscribeRecordEvents(f, {
      typeId: null,
      query: null,
      events: ["record.created", "record.updated"],
      sources: [
        {
          query: { typeId: f.id("service"), filters: [], relationships: [] },
          changedFieldIds: [],
          events: ["record.created"],
        },
        {
          query: {
            typeId: f.id("service"),
            filters: [
              {
                fieldId: f.id("service.amount"),
                operator: "gt",
                value: decimal("1"),
              },
            ],
            relationships: [],
          },
          changedFieldIds: [f.id("service.amount")],
          events: ["record.updated"],
        },
        {
          query: { typeId: f.id("deal"), filters: [], relationships: [] },
          changedFieldIds: [],
          events: ["record.updated"],
        },
      ],
    });
    const service = await f.create("service", "Catalog item", [["service.amount", decimal("1")]]);
    const deal = await f.create("deal", "Pipeline item");
    expect(await f.update(service, [["service.amount", decimal("2")]])).toMatchObject({ ok: true });
    expect(await f.update(deal, [["deal.name", textValue("Renamed")]])).toMatchObject({ ok: true });
    const matches = await f.run(() =>
      prisma.recordEventMatch.findMany({
        where: { companyId: f.company.id, subscriptionId: subscription.id },
        include: { event: true },
        orderBy: { eventId: "asc" },
      }),
    );
    expect(matches.map((match) => [match.event.subjectTypeId, match.event.kind]).sort()).toEqual(
      [
        [f.id("service"), "record.created"],
        [f.id("service"), "record.updated"],
        [f.id("deal"), "record.updated"],
      ].sort(),
    );
    expect(new Set(matches.map((match) => match.eventId)).size).toBe(3);
    const matchedServiceUpdate = recordInvariant(
      matches.find((match) => match.event.subjectTypeId === service.typeId && match.event.kind === "record.updated"),
    );
    const reader = createTestRecordRecipientReader();
    const delivery = {
      companyId: f.company.id,
      userId: f.admin.id,
      eventId: matchedServiceUpdate.eventId,
      subscriptionId: subscription.id,
      recheckSubscriptionSources: true,
    };
    expect(await runWithoutTenant(() => reader.readEvent(delivery))).toMatchObject({
      id: matchedServiceUpdate.eventId,
    });
    expect(await f.update(service, [["service.amount", decimal("0")]])).toMatchObject({ ok: true });
    expect(await runWithoutTenant(() => reader.readEvent(delivery))).toBeNull();
  });

  it("delivers a record event written by a system job with the system actor as null instead of failing", async () => {
    const f = await fixture();
    const subscription = await subscribeRecordEvents(f, {
      typeId: f.id("service"),
      query: null,
      events: ["record.updated"],
    });
    const service = await f.create("service", "Avatar refresh", [["service.amount", decimal("1")]]);
    expect(await f.update(service, [["service.amount", decimal("2")]])).toMatchObject({ ok: true });
    const match = recordInvariant(
      await f.run(() =>
        prisma.recordEventMatch.findFirst({
          where: { companyId: f.company.id, subscriptionId: subscription.id, event: { kind: "record.updated" } },
        }),
      ),
    );
    await f.run(() =>
      prisma.eventLog.update({
        where: { companyId: f.company.id, companyId_id: { companyId: f.company.id, id: match.eventId } },
        data: { actorId: PROVIDER_AVATAR_ACTOR },
      }),
    );
    const envelope = await runWithoutTenant(() =>
      createTestRecordRecipientReader().readEvent({
        companyId: f.company.id,
        userId: f.admin.id,
        eventId: match.eventId,
        subscriptionId: subscription.id,
      }),
    );
    expect(envelope).toMatchObject({ id: match.eventId, actorId: null });
  });

  it("creates a generic record routine through the application interactor and durably admits its matched event once", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.subscription.create({
        data: { companyId: f.company.id, status: "active", plan: "enterprise" },
      }),
    );
    const trigger = {
      query: {
        typeId: f.id("service"),
        filters: [
          {
            fieldId: f.id("service.amount"),
            operator: "gt" as const,
            value: decimal("10"),
          },
        ],
        relationships: [],
      },
      changedFieldIds: [f.id("service.amount")],
    };
    const request = {
      name: "Catalog watch",
      prompt: "Inspect this record. Do not change it.",
      triggerKind: "event" as const,
      triggerEvents: ["record.updated" as const],
      recordTrigger: trigger,
      expectedSchemaRevision: 1,
      debounceSeconds: 0,
    };
    const created = await f.run(() => getUpsertRoutineInteractor().invoke(request));
    expect(created).toMatchObject({
      ok: true,
      data: { recordTrigger: trigger },
    });
    if (!created.ok) throw new Error("Routine creation failed");
    const routineId = created.data.id;
    const service = await f.create("service", "Catalog item", [["service.amount", decimal("5")]]);
    expect(await f.update(service, [["service.amount", decimal("20")]])).toMatchObject({ ok: true });
    const match = recordInvariant(
      await f.run(() =>
        prisma.recordEventMatch.findFirst({
          where: { companyId: f.company.id, subscriptionId: routineId },
          include: { event: true },
        }),
      ),
    );
    const dispatch = vi.fn().mockResolvedValue(undefined);
    const process = new ProcessEventInteractor(
      new PrismaEventLogRepo({ dispatch: () => Promise.resolve() }),
      new RoutineAdmission(createTestRoutineRepo(), { dispatch } as never, createTestRecordRecipientReader()),
    );
    expect(await process.invoke({ companyId: f.company.id, eventId: match.eventId })).toEqual({ status: "delivered" });
    expect(await process.invoke({ companyId: f.company.id, eventId: match.eventId })).toEqual({ status: "delivered" });
    const runs = await f.run(() =>
      prisma.routineRun.findMany({
        where: { companyId: f.company.id, routineId },
      }),
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      executedByUserId: f.admin.id,
      triggerEvent: "record.updated",
      status: "queued",
      triggerPayload: {
        id: match.eventId,
        data: { record: { ref: service } },
      },
    });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith("run-routine", {
      routineRunId: runs[0]?.id,
      companyId: f.company.id,
      ownerUserId: f.admin.id,
    });
    const access = new PrismaRoutineEventAccessRepo(createTestRecordRecipientReader());
    const args = {
      event: "record.updated",
      entityId: service.recordId,
      triggerPayload: runs[0]?.triggerPayload,
      filters: [],
      recordQuery: RecordQuerySchema.parse(trigger.query),
      subscriptionId: routineId,
    };
    expect(await f.run(() => access.currentUserTrigger(args))).toMatchObject({
      payload: { id: match.eventId, data: { record: { ref: service } } },
    });
    expect(await f.update(service, [["service.amount", decimal("5")]])).toMatchObject({ ok: true });
    expect(await f.run(() => access.currentUserTrigger(args))).toBeNull();
    expect(
      await f.run(() =>
        prisma.recordEventMatch.count({
          where: {
            companyId: f.company.id,
            eventId: match.eventId,
            subscriptionId: routineId,
          },
        }),
      ),
    ).toBe(1);
    expect(
      await f.run(() =>
        getUpsertRoutineInteractor().invoke({
          id: routineId,
          prompt: "Use the updated instructions.",
        }),
      ),
    ).toMatchObject({ ok: true, data: { recordTrigger: trigger } });
    expect(await f.run(() => access.currentUserTrigger(args))).toBeNull();
  });

  it("rolls back routine creation for stale schemas and invalid cross-workspace trigger references", async () => {
    const f = await fixture();
    const other = await fixture();
    await f.run(() =>
      prisma.subscription.create({
        data: { companyId: f.company.id, status: "active", plan: "enterprise" },
      }),
    );
    const request = {
      name: "Invalid record watch",
      prompt: "Inspect the record.",
      triggerKind: "event" as const,
      triggerEvents: ["record.created" as const],
      recordTrigger: {
        query: { typeId: f.id("service"), filters: [], relationships: [] },
        changedFieldIds: [],
      },
      expectedSchemaRevision: 1,
    };
    for (const input of [
      { ...request, expectedSchemaRevision: undefined },
      { ...request, expectedSchemaRevision: 0 },
      {
        ...request,
        recordTrigger: {
          ...request.recordTrigger,
          query: {
            ...request.recordTrigger.query,
            typeId: other.id("service"),
          },
        },
      },
      {
        ...request,
        recordTrigger: {
          ...request.recordTrigger,
          changedFieldIds: [other.id("service.amount")],
        },
      },
    ])
      expect(await f.run(() => getUpsertRoutineInteractor().invoke(input))).toMatchObject({ ok: false });

    expect(await f.run(() => prisma.routine.count({ where: { companyId: f.company.id } }))).toBe(0);
    expect(
      await f.run(() =>
        prisma.recordEventSubscription.count({
          where: { companyId: f.company.id },
        }),
      ),
    ).toBe(0);
    expect(
      await f.run(() =>
        prisma.eventLog.count({
          where: { companyId: f.company.id, kind: "routine.created" },
        }),
      ),
    ).toBe(0);
  });

  it("creates and updates a filtered record webhook through the production tool contract", async () => {
    const f = await fixture();
    const trigger = {
      query: { typeId: f.id("service"), filters: [], relationships: [] },
      changedFieldIds: [f.id("service.amount")],
    };
    const created = await f.run(() =>
      executeMcpTool(manageWebhooksTool, [
        manageWebhooksTool.inputSchema.parse({
          action: "create",
          url: "https://receiver.example.test/hooks",
          events: ["record.updated"],
          recordTrigger: trigger,
          expectedSchemaRevision: 1,
        }),
      ]),
    );
    expect(created).toMatchObject({ ok: true });
    const webhook = recordInvariant(
      await f.run(() => prisma.webhook.findFirst({ where: { companyId: f.company.id } })),
    );
    const subscription = () =>
      f.run(() =>
        prisma.recordEventSubscription.findFirst({
          where: { companyId: f.company.id, id: webhook.id },
        }),
      );
    expect(await subscription()).toMatchObject({
      ownerUserId: f.admin.id,
      query: trigger.query,
      revision: 1,
    });
    const service = await f.create("service", "Catalog item", [["service.amount", decimal("5")]]);
    await f.update(service, [["service.name", textValue("Renamed item")]]);
    await f.update(service, [["service.amount", decimal("20")]]);
    expect(
      await f.run(() =>
        prisma.recordEventMatch.count({
          where: { companyId: f.company.id, subscriptionId: webhook.id },
        }),
      ),
    ).toBe(1);
    const updated = await f.run(() =>
      executeMcpTool(manageWebhooksTool, [
        manageWebhooksTool.inputSchema.parse({
          action: "update",
          id: webhook.id,
          recordTrigger: null,
          expectedSchemaRevision: 1,
        }),
      ]),
    );
    expect(updated).toMatchObject({ ok: true });
    expect(await subscription()).toMatchObject({
      typeId: null,
      query: null,
      changedFieldIds: [],
      revision: 2,
    });
    expect(await f.run(() => getUpsertWebhookInteractor().invoke({ id: webhook.id, enabled: false }))).toMatchObject({
      ok: true,
      data: { enabled: false, recordOwnerUserId: f.admin.id },
    });
    expect(await subscription()).toMatchObject({ enabled: false, revision: 2 });
    expect(await f.run(() => getDeleteWebhookInteractor().invoke({ id: webhook.id }))).toMatchObject({ ok: true });
    expect(await subscription()).toBeNull();
    expect(
      await f.run(() =>
        prisma.recordEventMatch.count({
          where: { companyId: f.company.id, subscriptionId: webhook.id },
        }),
      ),
    ).toBe(0);
  });

  it("fires a filtered record routine created through the MCP tool only for matching records", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.subscription.create({
        data: { companyId: f.company.id, status: "active", plan: "enterprise" },
      }),
    );
    expect(manageRoutinesTool.inputSchema.shape).not.toHaveProperty("triggerFilters");
    const created = await f.run(() =>
      executeMcpTool(manageRoutinesTool, [
        manageRoutinesTool.inputSchema.parse({
          action: "create",
          name: "Large catalog items",
          prompt: "Inspect this record. Do not change it.",
          enabled: true,
          triggerKind: "event",
          triggerEvents: ["record.created"],
          recordTrigger: {
            query: {
              typeId: f.id("service"),
              filters: [{ fieldId: f.id("service.amount"), operator: "gt", value: decimal("10") }],
              relationships: [],
            },
            changedFieldIds: [],
          },
          expectedSchemaRevision: 1,
          debounceSeconds: 0,
        }),
      ]),
    );
    expect(created).toMatchObject({ ok: true });
    const routine = recordInvariant(
      await f.run(() => prisma.routine.findFirst({ where: { companyId: f.company.id } })),
    );
    const small = await f.create("service", "Small item", [["service.amount", decimal("5")]]);
    const large = await f.create("service", "Large item", [["service.amount", decimal("20")]]);
    const matches = await f.run(() =>
      prisma.recordEventMatch.findMany({
        where: { companyId: f.company.id, subscriptionId: routine.id },
        include: { event: true },
      }),
    );
    expect(matches.map((match) => match.event.subjectId)).toEqual([large.recordId]);
    const events = await f.run(() =>
      prisma.eventLog.findMany({
        where: { companyId: f.company.id, subjectId: { in: [small.recordId, large.recordId] } },
        orderBy: { createdAt: "asc" },
      }),
    );
    expect(events.length).toBeGreaterThanOrEqual(2);
    const dispatch = vi.fn().mockResolvedValue(undefined);
    const process = new ProcessEventInteractor(
      new PrismaEventLogRepo({ dispatch: () => Promise.resolve() }),
      new RoutineAdmission(createTestRoutineRepo(), { dispatch } as never, createTestRecordRecipientReader()),
    );
    for (const event of events) await process.invoke({ companyId: f.company.id, eventId: event.id });
    const runs = await f.run(() =>
      prisma.routineRun.findMany({
        where: { companyId: f.company.id, routineId: routine.id },
      }),
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      triggerEvent: "record.created",
      triggerPayload: { data: { record: { ref: large } } },
    });
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("pauses a record webhook whose owner left and lets a member with webhook rights take it over", async () => {
    const f = await fixture();
    const { leaver, taker } = await runWithoutTenant(async () => {
      const integrators = await prisma.userRole.create({ data: { companyId: f.company.id, name: "Integrator" } });
      for (const action of ["readAll", "create", "update"] as const) {
        await prisma.rolePermission.create({
          data: { companyId: f.company.id, roleId: integrators.id, resource: "api", action },
        });
      }
      const user = (roleId: string, firstName: string) =>
        prisma.user.create({
          data: {
            companyId: f.company.id,
            roleId,
            firstName,
            lastName: "Test",
            email: `${randomUUID()}@example.test`,
            status: "active",
          },
        });
      return { leaver: await user(f.role.id, "Leaving admin"), taker: await user(integrators.id, "Integrator") };
    });
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(f.id("service"), [
          {
            roleId: taker.roleId as string,
            actions: ["readAll"],
          },
        ]),
      ),
    );
    const leavingAdmin = createMockUser({ ...leaver, role: { ...f.role, permissions: [] } } as never);
    const integrator = createMockUser({
      ...taker,
      role: {
        id: taker.roleId,
        companyId: f.company.id,
        name: "Integrator",
        isSystemRole: false,
        permissions: (["readAll", "create", "update"] as const).map((action, index) => ({
          id: `p-${index}`,
          resource: "api",
          action,
        })),
      },
    } as never);
    const hook = await f.run(
      () =>
        getUpsertWebhookInteractor().invoke({
          url: "https://receiver.example.test/taken-over",
          events: ["record.created"],
          expectedSchemaRevision: 1,
          recordTrigger: {
            query: { typeId: f.id("service"), filters: [], relationships: [] },
            changedFieldIds: [],
          },
        }),
      leavingAdmin,
    );
    if (!hook.ok) throw new Error("Webhook fixture failed");
    expect(hook.data).toMatchObject({ ownerUserId: leaver.id, recordOwnerUserId: leaver.id });

    await runWithoutTenant(() =>
      prisma.user.update({ where: { id: leaver.id }, data: { status: "inactive", leftAt: new Date() } }),
    );
    expect(await runWithoutTenant(() => createTestWebhookOwnerGuard().review(f.company.id))).toEqual([hook.data.id]);
    const paused = await runWithoutTenant(() => prisma.webhook.findUniqueOrThrow({ where: { id: hook.data.id } }));
    expect(paused).toMatchObject({ enabled: false, pausedReason: "ownerInactive" });

    const resumed = await f.run(
      () => getUpsertWebhookInteractor().invoke({ id: hook.data.id, enabled: true }),
      integrator,
    );
    expect(resumed.ok && resumed.data).toMatchObject({
      enabled: true,
      pausedReason: null,
      ownerUserId: taker.id,
      recordOwnerUserId: taker.id,
    });
    expect(await runWithoutTenant(() => createTestWebhookOwnerGuard().review(f.company.id))).toEqual([]);
  });

  it("durably admits a record webhook once and rechecks its owner's access before a retry", async () => {
    const f = await fixture();
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.id("service"), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const hook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/record",
        events: ["record.created"],
        expectedSchemaRevision: 1,
        recordOwnerUserId: f.member.id,
        recordTrigger: {
          query: { typeId: f.id("service"), filters: [], relationships: [] },
          changedFieldIds: [],
        },
      }),
    );
    if (!hook.ok) throw new Error("Webhook fixture failed");
    const record = await f.create("service", "Visible at event time");
    const event = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: { companyId: f.company.id, subjectId: record.recordId },
        }),
      ),
    );
    const dispatch = vi.fn().mockResolvedValue(undefined);
    const reader = createTestRecordRecipientReader();
    const process = new ProcessEventInteractor(
      new PrismaEventLogRepo({ dispatch: () => Promise.resolve() }),
      new WebhookAdmission(
        reader,
        { dispatch } as never,
        new PrismaWebhookAdmissionRepo(),
        new PrismaWebhookDeliveryRepo(reader),
      ),
    );
    expect(await process.invoke({ companyId: f.company.id, eventId: event.id })).toEqual({ status: "delivered" });
    expect(await process.invoke({ companyId: f.company.id, eventId: event.id })).toEqual({ status: "delivered" });
    const rows = await f.run(() =>
      prisma.webhookDelivery.findMany({
        where: { companyId: f.company.id, eventId: event.id },
      }),
    );
    expect(rows).toHaveLength(1);
    const delivery = rows[0];
    expect(delivery.requestBody).toEqual({ eventId: event.id });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith("deliver-webhook", {
      deliveryId: delivery.id,
      companyId: f.company.id,
    });
    const post = vi.fn().mockResolvedValue({
      success: false,
      statusCode: 503,
      responseMessage: "HTTP 503",
    });
    const deliver = new DeliverWebhookInteractor(
      new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader()),
      reader,
      { post },
      createTestWebhookOwnerGuard(),
    );
    expect(
      await deliver.invoke({
        deliveryId: delivery.id,
        companyId: randomUUID(),
      }),
    ).toMatchObject({
      status: "missing",
    });
    expect(post).not.toHaveBeenCalled();
    expect(
      await deliver.invoke({
        deliveryId: delivery.id,
        companyId: f.company.id,
      }),
    ).toMatchObject({
      status: "failed",
      nextAttemptAt: expect.any(String),
    });
    expect(post.mock.calls[0][0].requestBody).toMatchObject({
      event: "record.created",
      id: event.id,
      data: { record: { ref: record } },
    });
    expect(JSON.stringify(post.mock.calls[0][0].requestBody)).toContain("Visible at event time");
    await f.run(() => runInTransaction(() => f.repo.setGrants(record.typeId, [])));
    await f.run(() =>
      prisma.webhookDelivery.update({
        where: { companyId: f.company.id, id: delivery.id },
        data: { nextAttemptAt: new Date(0) },
      }),
    );
    expect(
      await deliver.invoke({
        deliveryId: delivery.id,
        companyId: f.company.id,
      }),
    ).toMatchObject({
      status: "failed",
      statusCode: 422,
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(
      await f.run(() =>
        prisma.webhookDelivery.findFirst({
          where: { companyId: f.company.id, id: delivery.id },
        }),
      ),
    ).toMatchObject({ attempts: 2, nextAttemptAt: null, leaseToken: null });
    expect(await f.run(() => getDeleteWebhookInteractor().invoke({ id: hook.data.id }))).toMatchObject({ ok: true });
    expect(
      await f.run(() =>
        prisma.webhookDelivery.findFirst({
          where: { companyId: f.company.id, id: delivery.id },
        }),
      ),
    ).toMatchObject({ webhookId: null, eventId: event.id });
  });

  it("shows and resends a messaging delivery from its event, but never a retired delivery without one", async () => {
    const f = await fixture();
    const hook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/messaging-resend",
        events: ["messaging.message.received"],
      }),
    );
    if (!hook.ok) throw new Error(JSON.stringify(hook.error));
    const event = await f.run(() =>
      prisma.eventLog.create({
        data: {
          companyId: f.company.id,
          subjectKind: "messaging",
          subjectId: "message-1",
          actorId: null,
          kind: "messaging.message.received",
          payload: { connectedAccountId: "account-1", threadId: "thread-1" },
          createdAt: new Date("2026-04-22T10:00:00.000Z"),
          deliveredAt: new Date("2026-04-22T10:00:00.000Z"),
        },
      }),
    );
    const body = {
      event: "messaging.message.received",
      id: event.id,
      timestamp: "2026-04-22T10:00:00.000Z",
      companyId: f.company.id,
      actorId: null,
      data: { entityId: "message-1", connectedAccountId: "account-1", threadId: "thread-1" },
    };
    const [messaging, retired] = await f.run(() =>
      Promise.all([
        prisma.webhookDelivery.create({
          data: {
            companyId: f.company.id,
            webhookId: hook.data.id,
            eventId: event.id,
            url: "https://receiver.example.test/messaging-resend",
            event: "messaging.message.received",
            requestBody: { eventId: event.id },
            status: "failed",
            success: false,
            nextAttemptAt: null,
          },
        }),
        prisma.webhookDelivery.create({
          data: {
            companyId: f.company.id,
            webhookId: hook.data.id,
            url: "https://receiver.example.test/messaging-resend",
            event: "messaging.message.received",
            requestBody: { event: "contact.created", data: { payload: { firstName: "Hidden" } } },
            status: "success",
            success: true,
            nextAttemptAt: null,
          },
        }),
      ]),
    );
    const repo = new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader());
    const items = await f.run(() => repo.getItems({}));
    expect(items.find((item) => item.id === messaging.id)?.requestBody).toEqual(body);
    expect(items.find((item) => item.id === retired.id)?.requestBody).toBeNull();
    const dispatch = vi.fn().mockResolvedValue(undefined);
    const resend = new ResendWebhookDeliveryInteractor(
      repo,
      { dispatch } as never,
      new ValidateWebhookDeliveryIdsInteractor(repo),
    );
    const response = await f.run(() => resend.invoke({ id: messaging.id }));
    if (!response.ok) throw new Error(JSON.stringify(response.error));
    expect(
      await f.run(() => prisma.webhookDelivery.findFirst({ where: { companyId: f.company.id, id: response.data } })),
    ).toMatchObject({
      webhookId: hook.data.id,
      event: "messaging.message.received",
      eventId: event.id,
      requestBody: { eventId: event.id },
      status: "pending",
    });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith("deliver-webhook", {
      deliveryId: response.data,
      companyId: f.company.id,
    });
    expect(await f.run(() => resend.invoke({ id: response.data }))).toMatchObject({
      ok: false,
      error: {
        issues: [expect.objectContaining({ params: expect.objectContaining({ error: "webhookDeliveryInProgress" }) })],
      },
    });
    const post = vi.fn().mockResolvedValue({ success: true, statusCode: 200, responseMessage: "OK" });
    expect(
      await new DeliverWebhookInteractor(
        new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader()),
        createTestRecordRecipientReader(),
        {
          post,
        },
        createTestWebhookOwnerGuard(),
      ).invoke({ companyId: f.company.id, deliveryId: response.data }),
    ).toMatchObject({ status: "success" });
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ requestBody: body }));
    expect(await f.run(() => resend.invoke({ id: retired.id }))).toMatchObject({ ok: false });
    expect(await f.run(() => getUpsertWebhookInteractor().invoke({ id: hook.data.id, enabled: false }))).toMatchObject({
      ok: true,
    });
    expect(await f.run(() => resend.invoke({ id: messaging.id }))).toMatchObject({
      ok: false,
      error: { issues: [expect.objectContaining({ params: expect.objectContaining({ error: "webhookDisabled" }) })] },
    });
  });

  it("resends a record event as a separate delivery without copying the old authorized body", async () => {
    const f = await fixture();
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.id("service"), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const hook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/manual-resend",
        events: ["record.created"],
        expectedSchemaRevision: 1,
        recordOwnerUserId: f.member.id,
      }),
    );
    if (!hook.ok) throw new Error("Webhook fixture failed");
    const ref = await f.create("service", "Resend source");
    const event = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: { companyId: f.company.id, subjectId: ref.recordId },
        }),
      ),
    );
    await new ProcessEventInteractor(
      new PrismaEventLogRepo({ dispatch: () => Promise.resolve() }),
      new WebhookAdmission(
        createTestRecordRecipientReader(),
        {
          dispatch: vi.fn(),
        } as never,
        new PrismaWebhookAdmissionRepo(),
        new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader()),
      ),
    ).invoke({ companyId: f.company.id, eventId: event.id });
    const original = recordInvariant(
      await f.run(() =>
        prisma.webhookDelivery.findFirst({
          where: { companyId: f.company.id, eventId: event.id },
        }),
      ),
    );
    expect(original.admissionKey).toBe(`${hook.data.id}:${event.id}`);
    await f.run(() =>
      prisma.webhookDelivery.update({
        where: { companyId: f.company.id, id: original.id },
        data: { status: "success", success: true, nextAttemptAt: null },
      }),
    );
    const repo = new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader());
    const visibleToOwner = recordInvariant(
      (await f.run(() => repo.getItems({}), f.member)).find((item) => item.id === original.id),
    );
    expect(JSON.stringify(visibleToOwner.requestBody)).toContain("Resend source");
    const dispatch = vi.fn().mockResolvedValue(undefined);
    const resend = new ResendWebhookDeliveryInteractor(
      repo,
      { dispatch } as never,
      new ValidateWebhookDeliveryIdsInteractor(repo),
    );
    const response = await f.run(() => resend.invoke({ id: original.id }));
    if (!response.ok) throw new Error("Manual resend failed");
    const retry = recordInvariant(
      await f.run(() =>
        prisma.webhookDelivery.findFirst({
          where: { companyId: f.company.id, id: response.data },
        }),
      ),
    );
    expect(retry).toMatchObject({
      webhookId: hook.data.id,
      eventId: event.id,
      admissionKey: null,
      subscriptionRevision: original.subscriptionRevision,
      requestBody: { eventId: event.id },
    });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith("deliver-webhook", {
      deliveryId: retry.id,
      companyId: f.company.id,
    });
    await f.run(() => runInTransaction(() => f.repo.setGrants(ref.typeId, [])));
    const restrictedForOwner = recordInvariant(
      (await f.run(() => repo.getItems({}), f.member)).find((item) => item.id === original.id),
    );
    expect(restrictedForOwner.requestBody).toBeNull();
    const post = vi.fn();
    expect(
      await new DeliverWebhookInteractor(
        new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader()),
        createTestRecordRecipientReader(),
        {
          post,
        },
        createTestWebhookOwnerGuard(),
      ).invoke({ companyId: f.company.id, deliveryId: retry.id }),
    ).toMatchObject({ status: "failed", statusCode: 422 });
    expect(post).not.toHaveBeenCalled();
    expect(
      await f.run(() =>
        getUpsertWebhookInteractor().invoke({
          id: hook.data.id,
          recordTrigger: {
            query: { typeId: f.id("service"), filters: [], relationships: [] },
            changedFieldIds: [],
          },
          expectedSchemaRevision: 1,
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => resend.invoke({ id: original.id }))).toMatchObject({ ok: false });
    expect(
      await f.run(() =>
        prisma.webhookDelivery.count({
          where: { companyId: f.company.id, eventId: event.id },
        }),
      ),
    ).toBe(2);
    const historical = await f.run(() =>
      prisma.webhookDelivery.create({
        data: {
          companyId: f.company.id,
          url: "https://receiver.example.test/legacy",
          event: "contact.created",
          requestBody: {
            event: "contact.created",
            data: { secret: "historical-sensitive-value" },
          },
          status: "success",
          success: true,
          nextAttemptAt: null,
        },
      }),
    );
    const visibleHistory = recordInvariant(
      (await f.run(() => repo.getItems({}))).find((item) => item.id === historical.id),
    );
    expect(visibleHistory.requestBody).toBeNull();
    expect(await f.run(() => resend.invoke({ id: historical.id }))).toMatchObject({ ok: false });
  });

  it("cancels an admitted record webhook after its configuration revision changes", async () => {
    const f = await fixture();
    const hook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/record",
        events: ["record.created"],
        expectedSchemaRevision: 1,
      }),
    );
    if (!hook.ok) throw new Error("Webhook fixture failed");
    const record = await f.create("service", "Queued record");
    const event = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: { companyId: f.company.id, subjectId: record.recordId },
        }),
      ),
    );
    const reader = createTestRecordRecipientReader();
    const process = new ProcessEventInteractor(
      new PrismaEventLogRepo({ dispatch: () => Promise.resolve() }),
      new WebhookAdmission(
        reader,
        {
          dispatch: vi.fn().mockResolvedValue(undefined),
        } as never,
        new PrismaWebhookAdmissionRepo(),
        new PrismaWebhookDeliveryRepo(reader),
      ),
    );
    await process.invoke({ companyId: f.company.id, eventId: event.id });
    const delivery = recordInvariant(
      await f.run(() =>
        prisma.webhookDelivery.findFirst({
          where: { companyId: f.company.id, eventId: event.id },
        }),
      ),
    );
    expect(
      await f.run(() =>
        getUpsertWebhookInteractor().invoke({
          id: hook.data.id,
          url: "https://receiver.example.test/changed",
        }),
      ),
    ).toMatchObject({ ok: true });
    const post = vi.fn();
    const deliver = new DeliverWebhookInteractor(
      new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader()),
      reader,
      { post },
      createTestWebhookOwnerGuard(),
    );
    expect(
      await deliver.invoke({
        deliveryId: delivery.id,
        companyId: f.company.id,
      }),
    ).toMatchObject({
      status: "failed",
      statusCode: 422,
    });
    expect(post).not.toHaveBeenCalled();
  });

  it("rolls back invalid record webhook configuration without a hook, subscription or audit side effect", async () => {
    const f = await fixture();
    const other = await fixture();
    const request = {
      url: "https://receiver.example.test/hooks",
      events: ["record.created" as const],
      expectedSchemaRevision: 1,
      recordTrigger: {
        query: { typeId: f.id("service"), filters: [], relationships: [] },
        changedFieldIds: [],
      },
    };
    for (const input of [
      { ...request, expectedSchemaRevision: undefined },
      { ...request, expectedSchemaRevision: 0 },
      { ...request, recordOwnerUserId: other.admin.id },
      {
        ...request,
        recordTrigger: {
          ...request.recordTrigger,
          query: {
            ...request.recordTrigger.query,
            typeId: other.id("service"),
          },
        },
      },
      {
        ...request,
        recordTrigger: {
          ...request.recordTrigger,
          changedFieldIds: [other.id("service.amount")],
        },
      },
    ])
      expect(await f.run(() => getUpsertWebhookInteractor().invoke(input))).toMatchObject({ ok: false });

    expect(await f.run(() => prisma.webhook.count({ where: { companyId: f.company.id } }))).toBe(0);
    expect(
      await f.run(() =>
        prisma.recordEventSubscription.count({
          where: { companyId: f.company.id },
        }),
      ),
    ).toBe(0);
    expect(
      await f.run(() =>
        prisma.eventLog.count({
          where: { companyId: f.company.id, kind: "webhook.created" },
        }),
      ),
    ).toBe(0);
  });

  it("preserves multi-source webhook and routine triggers through ordinary edits", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.subscription.create({
        data: { companyId: f.company.id, status: "active", plan: "enterprise" },
      }),
    );
    const sources = [
      {
        query: { typeId: f.id("service"), filters: [], relationships: [] },
        changedFieldIds: [],
        events: ["record.updated" as const],
      },
      {
        query: { typeId: f.id("deal"), filters: [], relationships: [] },
        changedFieldIds: [],
        events: ["record.updated" as const],
      },
    ];
    const webhook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/initial",
        events: ["record.updated"],
        recordSources: sources,
        expectedSchemaRevision: 1,
      }),
    );
    expect(webhook).toMatchObject({
      ok: true,
      data: { recordSources: sources },
    });
    if (!webhook.ok) throw new Error("Webhook creation failed");
    const editedWebhook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        id: webhook.data.id,
        url: "https://receiver.example.test/updated",
      }),
    );
    expect(editedWebhook).toMatchObject({
      ok: true,
      data: { recordSources: sources },
    });
    const routine = await f.run(() =>
      getUpsertRoutineInteractor().invoke({
        name: "Watch both",
        prompt: "Inspect changes.",
        triggerKind: "event",
        triggerEvents: ["record.updated"],
        recordSources: sources,
        expectedSchemaRevision: 1,
      }),
    );
    expect(routine).toMatchObject({
      ok: true,
      data: { recordSources: sources },
    });
    if (!routine.ok) throw new Error("Routine creation failed");
    const editedRoutine = await f.run(() =>
      getUpsertRoutineInteractor().invoke({
        id: routine.data.id,
        prompt: "Inspect new changes.",
      }),
    );
    expect(editedRoutine, JSON.stringify(editedRoutine)).toMatchObject({
      ok: true,
      data: { recordSources: sources },
    });
  });

  it("hides unreadable trigger and source lists from webhook and routine reads and refuses to save them", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.subscription.create({
        data: { companyId: f.company.id, status: "active", plan: "enterprise" },
      }),
    );
    const permissions = (["api", "routines"] as const).flatMap((resource) =>
      (["readAll", "create", "update"] as const).map((action) => ({
        companyId: f.company.id,
        roleId: f.memberRole.id,
        resource,
        action,
      })),
    );
    await f.run(async () => {
      await prisma.rolePermission.createMany({ data: permissions });
      await prisma.recordTypeGrant.create({
        data: { companyId: f.company.id, roleId: f.memberRole.id, typeId: f.id("deal"), actions: ["readAll"] },
      });
    });
    const member = createMockUser({
      ...f.member,
      role: {
        ...f.memberRole,
        permissions: permissions.map(({ resource, action }) => ({ id: randomUUID(), resource, action })),
      },
    });
    const source = (type: string) => ({
      query: { typeId: f.id(type), filters: [], relationships: [] },
      changedFieldIds: [],
      events: ["record.updated" as const],
    });
    const trigger = (type: string) => ({
      query: { typeId: f.id(type), filters: [], relationships: [] },
      changedFieldIds: [],
    });

    const multiHook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/multi",
        events: ["record.updated"],
        recordSources: [source("service"), source("deal")],
        expectedSchemaRevision: 1,
      }),
    );
    const singleHook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/single",
        events: ["record.updated"],
        recordTrigger: trigger("service"),
        expectedSchemaRevision: 1,
      }),
    );
    const multiRoutine = await f.run(() =>
      getUpsertRoutineInteractor().invoke({
        name: "Watch both lists",
        prompt: "Inspect changes.",
        triggerKind: "event",
        triggerEvents: ["record.updated"],
        recordSources: [source("service"), source("deal")],
        expectedSchemaRevision: 1,
      }),
    );
    const singleRoutine = await f.run(() =>
      getUpsertRoutineInteractor().invoke({
        name: "Watch services",
        prompt: "Inspect changes.",
        triggerKind: "event",
        triggerEvents: ["record.updated"],
        recordTrigger: trigger("service"),
        expectedSchemaRevision: 1,
      }),
    );
    if (!multiHook.ok || !singleHook.ok || !multiRoutine.ok || !singleRoutine.ok)
      throw new Error("Trigger fixtures failed");

    expect(await f.run(() => getWebhookRepo().getWebhookByIdOrThrow(multiHook.data.id))).toMatchObject({
      recordSources: [source("service"), source("deal")],
    });
    expect(await f.run(() => getWebhookRepo().getWebhookByIdOrThrow(multiHook.data.id), member)).toMatchObject({
      recordSources: [source("deal")],
    });
    expect(await f.run(() => getWebhookRepo().getWebhookByIdOrThrow(singleHook.data.id), member)).toMatchObject({
      recordTrigger: null,
    });
    const listedHooks = await f.run(() => getWebhookRepo().getItems({ page: 1, pageSize: 25 }), member);
    expect(JSON.stringify(listedHooks)).not.toContain(f.id("service"));
    expect(await f.run(() => getRoutineRepo().getRoutineByIdOrThrow(multiRoutine.data.id), member)).toMatchObject({
      recordSources: [source("deal")],
    });
    expect(await f.run(() => getRoutineRepo().getRoutineByIdOrThrow(singleRoutine.data.id), member)).toMatchObject({
      recordTrigger: null,
    });
    const listedRoutines = await f.run(() => getRoutineRepo().getItems({ page: 1, pageSize: 25 }), member);
    expect(JSON.stringify(listedRoutines)).not.toContain(f.id("service"));
    expect(
      await f.run(() =>
        prisma.recordEventSubscription.findFirstOrThrow({
          where: { companyId: f.company.id, id: singleHook.data.id },
          select: { typeId: true },
        }),
      ),
    ).toEqual({ typeId: f.id("service") });

    const refusedSources = await f.run(
      () =>
        getUpsertWebhookInteractor().invoke({
          url: "https://receiver.example.test/member",
          events: ["record.updated"],
          recordSources: [source("deal"), source("service")],
          expectedSchemaRevision: 1,
        }),
      member,
    );
    expect(refusedSources.ok ? null : refusedSources.error.issues[0]).toMatchObject({
      path: ["recordSources", 1, "query", "typeId"],
      params: { error: "permissionDenied" },
    });
    const refusedTrigger = await f.run(
      () =>
        getUpsertRoutineInteractor().invoke({
          name: "Member routine",
          prompt: "Inspect changes.",
          triggerKind: "event",
          triggerEvents: ["record.updated"],
          recordTrigger: trigger("service"),
          expectedSchemaRevision: 1,
        }),
      member,
    );
    expect(refusedTrigger.ok ? null : refusedTrigger.error.issues[0]).toMatchObject({
      path: ["recordTrigger", "query", "typeId"],
      params: { error: "permissionDenied" },
    });
    expect(
      await f.run(
        () =>
          getUpsertWebhookInteractor().invoke({
            url: "https://receiver.example.test/member",
            events: ["record.updated"],
            recordTrigger: trigger("deal"),
            expectedSchemaRevision: 1,
          }),
        member,
      ),
    ).toMatchObject({ ok: true, data: { recordTrigger: trigger("deal") } });
    expect(
      await f.run(() =>
        Promise.all([
          prisma.webhook.count({ where: { companyId: f.company.id } }),
          prisma.routine.count({ where: { companyId: f.company.id } }),
        ]),
      ),
    ).toEqual([3, 2]);
  });

  it("lets an update-only API role add record events to its existing webhook", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.recordTypeGrant.create({
        data: { companyId: f.company.id, roleId: f.memberRole.id, typeId: f.id("deal"), actions: ["readAll"] },
      }),
    );
    const grant = async (actions: Array<"create" | "readAll" | "update">) => {
      const granted = [
        ...actions.map((action) => ({ resource: "api" as const, action })),
        { resource: "inboxMessages" as const, action: "readAll" as const },
      ];
      await f.run(async () => {
        await prisma.rolePermission.deleteMany({ where: { companyId: f.company.id, roleId: f.memberRole.id } });
        await prisma.rolePermission.createMany({
          data: granted.map((permission) => ({ companyId: f.company.id, roleId: f.memberRole.id, ...permission })),
        });
      });
      return createMockUser({
        ...f.member,
        role: {
          ...f.memberRole,
          permissions: granted.map((permission) => ({ id: randomUUID(), ...permission })),
        },
      });
    };
    const creator = await grant(["create", "readAll"]);
    const created = await f.run(
      () =>
        getUpsertWebhookInteractor().invoke({
          url: "https://receiver.example.test/member",
          events: ["messaging.message.received"],
        }),
      creator,
    );
    if (!created.ok) throw new Error("Member webhook fixture failed");
    const editor = await grant(["readAll", "update"]);
    expect(
      await f.run(
        () =>
          getUpsertWebhookInteractor().invoke({
            id: created.data.id,
            events: ["record.created"],
            expectedSchemaRevision: 1,
          }),
        editor,
      ),
    ).toMatchObject({ ok: true, data: { events: ["record.created"] } });
    await expect(
      f.run(
        () =>
          getUpsertWebhookInteractor().invoke({
            url: "https://receiver.example.test/second",
            events: ["record.created"],
            expectedSchemaRevision: 1,
          }),
        editor,
      ),
    ).rejects.toThrow("create on api");
  });

  it("enforces record webhook ownership and current API grants inside the write transaction", async () => {
    const f = await fixture();
    const permissions = ["create", "readAll", "update", "delete"].map((action) => ({
      companyId: f.company.id,
      roleId: f.memberRole.id,
      resource: "api" as const,
      action: action as "create" | "readAll" | "update" | "delete",
    }));
    await f.run(async () => {
      await prisma.rolePermission.createMany({ data: permissions });
      await prisma.recordTypeGrant.create({
        data: { companyId: f.company.id, roleId: f.memberRole.id, typeId: f.id("deal"), actions: ["readAll"] },
      });
    });
    const member = createMockUser({
      ...f.member,
      role: { ...f.memberRole, permissions: permissions as never },
    });
    const request = {
      url: "https://receiver.example.test/hooks",
      events: ["record.created" as const],
      expectedSchemaRevision: 1,
    };
    const adminHook = await f.run(() => getUpsertWebhookInteractor().invoke(request));
    if (!adminHook.ok) throw new Error("Webhook fixture failed");
    expect(
      await f.run(
        () =>
          getUpsertWebhookInteractor().invoke({
            ...request,
            recordOwnerUserId: f.admin.id,
          }),
        member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(
        () =>
          getUpsertWebhookInteractor().invoke({
            id: adminHook.data.id,
            enabled: false,
          }),
        member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => getDeleteWebhookInteractor().invoke({ id: adminHook.data.id }), member)).toMatchObject({
      ok: false,
    });
    const memberHook = await f.run(() => getUpsertWebhookInteractor().invoke(request), member);
    expect(memberHook).toMatchObject({
      ok: true,
      data: { recordOwnerUserId: member.id },
    });
    if (!memberHook.ok) throw new Error("Member webhook fixture failed");
    await f.run(() =>
      prisma.rolePermission.deleteMany({
        where: { companyId: f.company.id, roleId: f.memberRole.id },
      }),
    );
    expect(
      await f.run(
        () =>
          getUpsertWebhookInteractor().invoke({
            id: memberHook.data.id,
            enabled: false,
          }),
        member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => getDeleteWebhookInteractor().invoke({ id: memberHook.data.id }), member)).toMatchObject({
      ok: false,
    });
    expect(
      await f.run(() =>
        prisma.webhook.count({
          where: { companyId: f.company.id, enabled: true },
        }),
      ),
    ).toBe(2);
    expect(
      await f.run(() =>
        getUpsertWebhookInteractor().invoke({
          id: memberHook.data.id,
          events: ["messaging.message.received"],
          recordTrigger: null,
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await f.run(() =>
        prisma.recordEventSubscription.count({
          where: { companyId: f.company.id, id: memberHook.data.id },
        }),
      ),
    ).toBe(0);
  });

  it("ignores watched calculated fields the subscription owner cannot read when matching changes", async () => {
    const f = await fixture();
    const service = await f.create("service", "Private catalog", [["service.amount", decimal("50")]]);
    const deal = await f.create("deal", "Assigned deal");
    await f.create(
      "lineItem",
      "Line",
      [["lineItem.quantity", decimal("2", null)]],
      [
        { relationId: f.id("lineItem.deal"), direction: "outgoing", record: deal },
        { relationId: f.id("lineItem.service"), direction: "outgoing", record: service },
      ],
    );
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setAssignments(deal, [f.member.id]);
        await f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
      }),
    );
    const watch = {
      typeId: f.id("deal"),
      events: ["record.updated" as const],
      changedFieldIds: [f.id("deal.totalValue")],
    };
    const restricted = await subscribeRecordEvents(f, { ...watch, ownerUserId: f.member.id });
    const unrestricted = await subscribeRecordEvents(f, watch);
    const matches = (subscriptionId: string) =>
      f.run(() => prisma.recordEventMatch.count({ where: { companyId: f.company.id, subscriptionId } }));

    expect(await f.update(service, [["service.amount", decimal("60")]])).toMatchObject({ ok: true });
    expect(await matches(unrestricted.id)).toBe(1);
    expect(await matches(restricted.id)).toBe(0);

    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    expect(await f.update(service, [["service.amount", decimal("70")]])).toMatchObject({ ok: true });
    expect(await matches(unrestricted.id)).toBe(2);
    expect(await matches(restricted.id)).toBe(1);
  });

  it("captures only authorized event subscriptions and preserves routine recursion and changed-field guards", async () => {
    const f = await fixture();
    const foreign = await fixture();
    const member = await subscribeRecordEvents(f, { ownerUserId: f.member.id });
    const watched = await subscribeRecordEvents(f, {
      changedFieldIds: [f.id("service.amount")],
    });
    const webhook = await subscribeRecordEvents(f, {
      kind: "webhook",
      typeId: null,
    });
    const other = await subscribeRecordEvents(foreign);
    const disabled = await subscribeRecordEvents(f, { enabled: false });
    const service = await f.create("service", "Catalog item", [["service.amount", decimal("1")]]);
    const matches = () =>
      f.run(() =>
        prisma.recordEventMatch.findMany({
          where: { companyId: f.company.id },
          include: { event: true },
        }),
      );
    expect((await matches()).map((match) => match.subscriptionId).sort()).toEqual([watched.id, webhook.id].sort());
    expect(await f.update(service, [["service.name", textValue("Renamed")]])).toMatchObject({ ok: true });
    const renamed = (await matches()).filter((match) => match.event.kind === "record.updated");
    expect(renamed.map((match) => match.subscriptionId)).toEqual([webhook.id]);
    expect(
      await runInCausation({ routineDepth: 0 }, () => f.update(service, [["service.amount", decimal("2")]])),
    ).toMatchObject({ ok: true });
    const recursive = (await matches()).filter(
      (match) => RecordEventPayloadSchema.parse(match.event.payload).cause.routineDepth !== undefined,
    );
    expect(recursive.map((match) => match.subscriptionId)).toEqual([webhook.id]);
    for (const id of [member.id, other.id, disabled.id])
      expect((await matches()).some((match) => match.subscriptionId === id)).toBe(false);

    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    expect(
      await f.mutation({
        action: "update",
        ref: service,
        expectedVersion: (await f.readRecord(service)).version,
        fields: [],
        assignedUserIds: [f.member.id],
      }),
    ).toMatchObject({ ok: true });
    const assigned = recordInvariant((await matches()).find((match) => match.subscriptionId === member.id));
    const request = {
      companyId: f.company.id,
      userId: f.member.id,
      eventId: assigned.eventId,
      subscriptionId: member.id,
    };
    const reader = createTestRecordRecipientReader();
    expect(await runWithoutTenant(() => reader.readEvent(request))).not.toBeNull();
    await f.run(() => runInTransaction(() => f.repo.setGrants(service.typeId, [])));
    expect(await runWithoutTenant(() => reader.readEvent(request))).toBeNull();
    expect(
      await runWithoutTenant(() =>
        reader.readEvent({
          ...request,
          companyId: foreign.company.id,
          userId: foreign.admin.id,
        }),
      ),
    ).toBeNull();
    await expect(
      f.run(() =>
        prisma.recordEventSubscription.create({
          data: {
            companyId: f.company.id,
            id: randomUUID(),
            kind: "routine",
            ownerUserId: foreign.admin.id,
            typeId: service.typeId,
            events: ["record.created"],
            changedFieldIds: [],
          },
        }),
      ),
    ).rejects.toThrow();
  });

  it("blocks incompatible trigger definitions while preserving field-renaming stability", async () => {
    const f = await fixture();
    await subscribeRecordEvents(f, {
      changedFieldIds: [f.id("service.amount")],
      query: {
        typeId: f.id("service"),
        filters: [
          {
            fieldId: f.id("service.amount"),
            operator: "gt",
            value: decimal("1"),
          },
        ],
        relationships: [],
      },
    });
    const model = await f.run(() => f.repo.getModel());
    const { publishedSummary, ...field } = recordInvariant(
      model.fields.find((candidate) => candidate.id === f.id("service.amount")),
    );
    expect(publishedSummary).toBe(false);
    const change = (deleted: boolean): ConfigurationChange => ({
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: deleted
        ? [{ operation: "delete", target: { kind: "field", id: field.id } }]
        : [{ operation: "putField", field: { ...field, label: "Catalog price" } }],
    });
    const compatible = await f.run(() => f.preview.invoke(change(false)));
    expect(compatible).toMatchObject({ ok: true, data: { issues: [] } });
    const incompatible = await f.run(() => f.preview.invoke(change(true)));
    expect(incompatible).toMatchObject({
      ok: true,
      data: {
        valid: false,
        deletion: {
          blockers: expect.arrayContaining([
            expect.objectContaining({
              reason: "routine",
              target: expect.objectContaining({ kind: "field", id: field.id }),
            }),
          ]),
        },
      },
    });
    expect(await f.run(() => f.configure.invoke(change(true)))).toMatchObject({
      ok: false,
    });
    expect((await f.run(() => f.repo.getModel())).revision).toBe(1);
  });

  it("deletes the name field, names the records by the next text field and gives the name back on restore", async () => {
    const f = await fixture();
    const nameOf = async (typeId: string) =>
      (await f.run(() => f.repo.getModel())).types.find((type) => type.id === typeId)?.primaryFieldId;
    const operate = (operation: "delete" | "restore", fieldId: string, expectedRevision: number) => ({
      expectedRevision,
      idempotencyKey: randomUUID(),
      operations: [{ operation, target: { kind: "field" as const, id: fieldId } }],
    });
    const preview = await f.run(() => f.preview.invoke(operate("delete", f.id("contact.name"), 1)));
    expect(preview).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          blockers: [],
          cleaned: expect.arrayContaining([
            expect.objectContaining({
              consumer: expect.objectContaining({ kind: "type", id: f.id("contact") }),
              target: expect.objectContaining({ kind: "field", id: f.id("contact.name") }),
              replacement: expect.objectContaining({ kind: "field", id: f.id("contact.firstName") }),
            }),
          ]),
        },
      },
    });
    expect(await f.run(() => f.configure.invoke(operate("delete", f.id("contact.name"), 1)))).toMatchObject({
      ok: true,
    });
    expect(await nameOf(f.id("contact"))).toBe(f.id("contact.firstName"));
    expect(await f.run(() => f.configure.run(operate("restore", f.id("contact.name"), 2)))).toMatchObject({
      ok: true,
    });
    expect(await nameOf(f.id("contact"))).toBe(f.id("contact.name"));

    const untitled = await f.run(() => f.preview.invoke(operate("delete", f.id("organization.name"), 3)));
    expect(untitled).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          cleaned: expect.arrayContaining([
            expect.objectContaining({
              consumer: expect.objectContaining({ kind: "type", id: f.id("organization") }),
              replacement: null,
            }),
          ]),
        },
      },
    });
    expect(await f.run(() => f.configure.invoke(operate("delete", f.id("organization.name"), 3)))).toMatchObject({
      ok: true,
    });
    expect(await nameOf(f.id("organization"))).toBeNull();
    expect(await f.run(() => f.configure.run(operate("restore", f.id("organization.name"), 4)))).toMatchObject({
      ok: true,
    });
    expect(await nameOf(f.id("organization"))).toBe(f.id("organization.name"));
  });

  it("cleans up widgets, webhook triggers and bindings that use a deleted field instead of blocking", async () => {
    const f = await fixture();
    const before = await f.run(() => f.repo.getModel());
    const { publishedSummary, ...amount } = recordInvariant(
      before.fields.find((candidate) => candidate.id === f.id("service.amount")),
    );
    expect(publishedSummary).toBe(false);
    const budgetId = randomUUID();
    const position = Math.max(...before.fields.map((field) => field.position)) + 1;
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: before.revision,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putField", field: { ...amount, id: budgetId, label: "Budget", position } }],
        }),
      ),
    ).toMatchObject({ ok: true });
    const widget = await f.run(() =>
      prisma.widget.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          name: "Budget total",
          kind: "chart",
          measure: RecordMeasureSchema.parse({
            source: { typeId: f.id("service") },
            aggregation: "sum",
            valueFieldId: budgetId,
            groupBy: null,
          }) as Prisma.InputJsonValue,
          displayOptions: { displayType: DisplayType.verticalBarChart },
        },
      }),
    );
    const webhook = (id: string, enabled = true) =>
      f.run(() =>
        prisma.webhook.create({
          data: {
            id,
            companyId: f.company.id,
            url: "https://hooks.example.test/budget",
            events: ["record.updated"],
            enabled,
          },
        }),
      );
    const only = await webhook(randomUUID());
    const shared = await webhook(randomUUID());
    const off = await webhook(randomUUID(), false);
    await subscribeRecordEvents(f, {
      id: off.id,
      kind: "webhook",
      events: ["record.updated"],
      changedFieldIds: [budgetId],
      enabled: false,
    });
    await subscribeRecordEvents(f, {
      id: only.id,
      kind: "webhook",
      events: ["record.updated"],
      changedFieldIds: [budgetId],
    });
    await subscribeRecordEvents(f, {
      id: shared.id,
      kind: "webhook",
      events: ["record.updated"],
      changedFieldIds: [budgetId, amount.id],
    });
    const remove = (fieldId: string, expectedRevision: number) => ({
      expectedRevision,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "delete" as const, target: { kind: "field" as const, id: fieldId } }],
    });
    const preview = await f.run(() => f.preview.invoke(remove(budgetId, before.revision + 1)));
    expect(preview).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          blockers: [],
          cleaned: expect.arrayContaining([
            expect.objectContaining({ consumer: expect.objectContaining({ id: widget.id }), effect: "countsRecords" }),
            expect.objectContaining({
              consumer: expect.objectContaining({ id: only.id }),
              effect: "webhookPaused",
            }),
            expect.objectContaining({ consumer: expect.objectContaining({ id: shared.id }), effect: "triggerChanged" }),
            expect.objectContaining({ consumer: expect.objectContaining({ id: off.id }), effect: "triggerChanged" }),
          ]),
        },
      },
    });
    expect(await f.run(() => f.configure.invoke(remove(budgetId, before.revision + 1)))).toMatchObject({ ok: true });
    const counted = await f.run(() =>
      prisma.widget.findFirstOrThrow({ where: { companyId: f.company.id, id: widget.id } }),
    );
    expect(counted.measure).toMatchObject({ aggregation: "count", valueFieldId: null });
    const subscriptions = await f.run(() =>
      prisma.recordEventSubscription.findMany({ where: { companyId: f.company.id, id: { in: [only.id, shared.id] } } }),
    );
    expect(
      subscriptions
        .map((subscription) => [subscription.id, subscription.changedFieldIds, subscription.enabled])
        .sort(([left], [right]) => String(left).localeCompare(String(right))),
    ).toEqual(
      [
        [only.id, [], false],
        [shared.id, [amount.id], true],
      ].sort(([left], [right]) => String(left).localeCompare(String(right))),
    );
    const webhooks = await f.run(() =>
      prisma.webhook.findMany({ where: { companyId: f.company.id, id: { in: [only.id, shared.id] } } }),
    );
    expect(webhooks.find((row) => row.id === only.id)).toMatchObject({
      enabled: false,
      pausedReason: "triggerFieldDeleted",
      events: ["record.updated"],
    });
    expect(webhooks.find((row) => row.id === shared.id)).toMatchObject({ enabled: true, pausedReason: null });
    expect(
      await f.run(() => prisma.webhook.findFirstOrThrow({ where: { companyId: f.company.id, id: off.id } })),
    ).toMatchObject({ enabled: false, pausedReason: null, events: ["record.updated"] });
    const updatedEvents = (id: string) =>
      f.run(() =>
        prisma.eventLog.findMany({ where: { companyId: f.company.id, subjectId: id, kind: "webhook.updated" } }),
      );
    expect(await updatedEvents(only.id)).toHaveLength(1);
    expect(await updatedEvents(off.id)).toHaveLength(0);
    const revision = (await f.run(() => f.repo.getModel())).revision;
    const reenable = (
      recordTrigger: { query: { typeId: string; filters: []; relationships: [] }; changedFieldIds: [] } | null,
    ) =>
      f.run(() =>
        getWebhookRepo().upsertWebhookOrThrow({
          id: only.id,
          enabled: true,
          events: ["record.updated"],
          recordTrigger,
          expectedSchemaRevision: revision,
        }),
      );
    await expect(reenable(null)).rejects.toMatchObject({ cause: { code: CustomErrorCode.webhookTriggerRequired } });
    expect(
      await reenable({ query: { typeId: f.id("service"), filters: [], relationships: [] }, changedFieldIds: [] }),
    ).toMatchObject({ enabled: true, pausedReason: null });

    const avatar = await f.run(() => f.preview.invoke(remove(f.id("contact.avatarUrl"), before.revision + 2)));
    expect(avatar).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          blockers: [],
          cleaned: expect.arrayContaining([
            expect.objectContaining({
              consumer: expect.objectContaining({ kind: "type", id: f.id("contact") }),
              effect: "avatar",
            }),
          ]),
        },
      },
    });
    expect(await f.run(() => f.configure.invoke(remove(f.id("contact.avatarUrl"), before.revision + 2)))).toMatchObject(
      { ok: true },
    );
    const binding = (await f.run(() => f.repo.getModel())).capabilities.find(
      (candidate) => candidate.kind === "avatar" && candidate.typeId === f.id("contact"),
    );
    expect(binding?.fields.some((entry) => entry.fieldId === f.id("contact.avatarUrl")) ?? false).toBe(false);
  });

  it("rejects a new multi-value picture mapping without changing the stored model", async () => {
    const f = await fixture();
    const field = recordInvariant(f.model.fields.find((field) => field.id === f.id("contact.avatarUrl")));
    const result = await f.run(() =>
      f.preview.invoke({
        expectedRevision: f.model.revision,
        idempotencyKey: randomUUID(),
        operations: [{ operation: "putField", field: { ...omit(field, "publishedSummary"), multiple: true } }],
      }),
    );
    expect(result).toMatchObject({
      ok: true,
      data: { valid: false, issues: [{ code: "capability_requires_field", fieldId: field.id }] },
    });
    expect(await f.run(() => f.repo.getModel())).toEqual(f.model);
  });

  it.each(["putType", "putField-pending", "putField-staging", "queued-new-multiple"])(
    "keeps legacy multi-value settings compatible and resumes %s without changing their meaning",
    async (mode) => {
      const f = await fixture();
      const organization = await f.create("organization", "Original name");
      const aliasId = randomUUID();
      const legacy = structuredClone(f.model);
      legacy.revision = 2;
      const queuedNew = mode === "queued-new-multiple";
      if (!queuedNew) {
        for (const key of ["organization.name", "task.name", "contact.avatarUrl"])
          recordInvariant(legacy.fields.find((field) => field.id === f.id(key))).multiple = true;
      } else recordInvariant(legacy.fields.find((field) => field.id === f.id("organization.name"))).required = false;
      legacy.fields.push({
        ...recordInvariant(legacy.fields.find((field) => field.id === f.id("organization.name"))),
        id: aliasId,
        label: "Code",
        multiple: false,
        required: false,
        position: 3,
      });
      const alias = recordInvariant(legacy.fields.find((field) => field.id === aliasId));
      const numericAlias = { ...alias, valueType: "number" as const };
      await f.run(() => runInTransaction(() => f.repo.saveModel(legacy, f.admin.id)));
      await f.run(() =>
        prisma.recordValue.updateMany({
          where: { companyId: f.company.id, fieldId: f.id("organization.name"), recordId: organization.recordId },
          data: {
            state: queuedNew ? "missing" : "value",
            textValue: null,
            textListValue: queuedNew ? [] : ["Original name", "Second name"],
          },
        }),
      );
      const renamed = {
        ...recordInvariant(legacy.types.find((type) => type.id === organization.typeId)),
        label: "Renamed organization",
      };
      const changedFields = queuedNew
        ? legacy.fields.map((field) =>
            [f.id("organization.name"), f.id("contact.avatarUrl")].includes(field.id)
              ? { ...field, multiple: true }
              : field,
          )
        : mode === "putType"
          ? legacy.fields
          : legacy.fields.map((field) => (field.id === aliasId ? numericAlias : field));
      const request: ConfigurationChange = {
        expectedRevision: 2,
        idempotencyKey: randomUUID(),
        operations:
          mode === "putType"
            ? [{ operation: "putType", type: renamed }]
            : queuedNew
              ? changedFields
                  .filter((field) => [f.id("organization.name"), f.id("contact.avatarUrl")].includes(field.id))
                  .map((field) => ({ operation: "putField" as const, field: omit(field, "publishedSummary") }))
              : [{ operation: "putField", field: omit(numericAlias, "publishedSummary") }],
      };
      const stagedModel = {
        ...legacy,
        revision: 3,
        types:
          mode === "putType" ? legacy.types.map((type) => (type.id === renamed.id ? renamed : type)) : legacy.types,
        fields: changedFields,
      };
      expect(validateRecordModel(legacy).issues).toEqual([]);
      expect(validateRecordModel(stagedModel).issues).toEqual([]);
      if (queuedNew) {
        expect(await f.run(() => f.preview.invoke(request))).toMatchObject({
          ok: true,
          data: {
            valid: false,
            issues: expect.arrayContaining([
              { code: "invalid_primary_field", typeId: organization.typeId, fieldId: f.id("organization.name") },
              { code: "capability_requires_field", fieldId: f.id("contact.avatarUrl") },
            ]),
          },
        });
      }
      expect(
        await f.run(async () =>
          new RecordConfigurationService(f.repo).prepare(request, legacy, await f.policy.load(), stagedModel),
        ),
      ).toMatchObject({ preview: { valid: true, issues: [] } });
      const operation = await f.run(() =>
        runInTransaction(async () => {
          const operation = await f.repo.createOperation({
            id: randomUUID(),
            userId: f.admin.id,
            kind: "configuration",
            expectedRevision: 2,
            request,
            stagedSchema: stagedModel,
          });
          await f.repo.stageRow(operation.id, "schema", "model", stagedModel);
          return operation;
        }),
      );
      const storedValue = () =>
        f.run(() =>
          prisma.recordValue.findMany({
            where: { companyId: f.company.id, recordId: organization.recordId },
          }),
        );
      const before = await storedValue();
      if (mode === "putField-staging") {
        expect(await f.run(() => f.worker().advance(operation.id))).toEqual({ done: false });
        expect((await f.run(() => f.repo.getOperation(operation.id)))?.cursor).toMatchObject({ phase: "values" });
      }
      for (let step = 0; step < 30; step++) if ((await f.run(() => f.worker().advance(operation.id))).done) break;
      expect(await f.run(() => f.status.invoke({ operationId: operation.id }))).toMatchObject({
        ok: true,
        data: { state: "completed", errorCode: null },
      });
      expect(await f.run(() => f.repo.getModel())).toEqual(stagedModel);
      expect((await f.run(() => f.repo.getOperation(operation.id)))?.request).toEqual(request);
      expect(
        await f.mutation(
          {
            action: "create",
            typeId: f.id("service"),
            fields: [{ fieldId: f.id("service.name"), value: textValue("Unrelated write") }],
          },
          f.admin,
          randomUUID(),
          3,
        ),
      ).toMatchObject({ ok: true, data: { status: "completed" } });
      if (queuedNew) expect(await f.value(organization, "organization.name")).toEqual({ state: "missing" });
      else {
        const retained = await storedValue();
        expect(retained).toEqual(expect.arrayContaining(before));
        expect(retained).toHaveLength(before.length + (mode === "putType" ? 0 : 1));
        if (mode !== "putType") {
          expect(retained.find((value) => value.fieldId === aliasId)).toMatchObject({
            state: "missing",
            textValue: null,
            decimalValue: null,
            textListValue: [],
          });
        }
      }
    },
  );

  it("keeps only real blockers and gives back bindings and the name only when nothing changed since", async () => {
    const f = await fixture();
    const projectId = randomUUID();
    const nameId = randomUUID();
    const codeId = randomUUID();
    const freeId = randomUUID();
    const pictureId = randomUUID();
    const capturedId = randomUUID();
    const template = recordInvariant(f.model.types.find((type) => type.id === f.id("organization")));
    const field = (id: string, label: string, valueType: "text" | "url", position: number) => ({
      id,
      typeId: projectId,
      label,
      valueType,
      behavior: { kind: "input" as const },
      required: false,
      archived: false,
      publishedSummary: false,
      options: [],
      position,
    });
    await f.run(() =>
      runInTransaction(() =>
        f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            types: [
              ...f.model.types,
              {
                ...template,
                id: projectId,
                label: "Project",
                pluralLabel: "Projects",
                primaryFieldId: nameId,
                relationshipPaths: [],
                position: 90,
              },
            ],
            fields: [
              ...f.model.fields,
              field(nameId, "Name", "text", 101),
              field(codeId, "Code", "text", 102),
              field(freeId, "Free note", "text", 103),
              field(pictureId, "Picture", "url", 104),
              {
                ...field(capturedId, "Code at change", "text", 105),
                behavior: {
                  kind: "snapshot" as const,
                  capture: "whenChanged" as const,
                  triggerFieldId: codeId,
                  triggerValue: { kind: "text" as const, value: "done" },
                  expression: { kind: "literal" as const, value: { kind: "text" as const, value: "changed" } },
                },
              },
            ],
            capabilities: [
              ...f.model.capabilities,
              {
                id: randomUUID(),
                kind: "avatar" as const,
                typeId: projectId,
                fields: [{ role: "image", fieldId: pictureId }],
              },
            ],
          },
          f.admin.id,
        ),
      ),
    );
    const remove = (kind: "field" | "type" | "relationship", id: string, expectedRevision: number) => ({
      expectedRevision,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "delete" as const, target: { kind, id } }],
    });
    const restore = (id: string, expectedRevision: number) => ({
      expectedRevision,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "restore" as const, target: { kind: "field" as const, id } }],
    });
    const blockers = async (change: ConfigurationChange) => {
      const preview = await f.run(() => f.preview.run(change));
      if (!preview.ok) throw new Error("Expected a preview");
      return (preview.data.deletion?.blockers ?? []).map((blocker) => blocker.reason);
    };
    expect(await blockers(remove("field", codeId, 2))).toContain("snapshotTrigger");
    expect(await blockers(remove("field", f.id("task.name"), 2))).toEqual([]);
    expect(await blockers(remove("relationship", f.id("lineItem.deal"), 2))).toContain("parentAccess");

    const avatar = () =>
      f.run(async () =>
        (await f.repo.getModel()).capabilities.find(
          (binding) => binding.kind === "avatar" && binding.typeId === projectId,
        ),
      );
    expect(await f.run(() => f.configure.invoke(remove("field", pictureId, 2)))).toMatchObject({ ok: true });
    expect((await avatar())?.fields).toEqual([]);
    expect(await f.run(() => f.configure.run(restore(pictureId, 3)))).toMatchObject({ ok: true });
    expect((await avatar())?.fields).toEqual([{ role: "image", fieldId: pictureId }]);

    expect(await f.run(() => f.configure.invoke(remove("field", nameId, 4)))).toMatchObject({ ok: true });
    const promoted = await f.run(() => f.repo.getModel());
    expect(promoted.types.find((type) => type.id === projectId)?.primaryFieldId).toBe(codeId);
    const project = recordInvariant(promoted.types.find((type) => type.id === projectId));
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 5,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putType", type: { ...project, archived: false, primaryFieldId: freeId } }],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => f.configure.run(restore(nameId, 6)))).toMatchObject({ ok: true });
    expect((await f.run(() => f.repo.getModel())).types.find((type) => type.id === projectId)?.primaryFieldId).toBe(
      freeId,
    );

    expect(await f.run(() => f.configure.invoke(remove("field", freeId, 7)))).toMatchObject({ ok: true });
    expect(await f.run(() => f.configure.invoke(remove("type", projectId, 8)))).toMatchObject({ ok: true });
    expect((await avatar())?.fields).toEqual([{ role: "image", fieldId: pictureId }]);
    expect(await blockers(restore(freeId, 9))).toContain("requiresRestore");
  });

  it("requires every populated record to have a parent before adopting inherited access", async () => {
    const f = await fixture();
    const services = [await f.create("service", "Parented A"), await f.create("service", "Parented B")];
    const organization = await f.create("organization", "Parent organization");
    const relationshipId = randomUUID();
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putRelationship",
              relationship: {
                id: relationshipId,
                sourceTypeId: f.id("service"),
                targetTypeId: organization.typeId,
                sourceLabel: "Parent organization",
                targetLabel: "Embedded services",
                sourceCardinality: "one",
                targetCardinality: "many",
                onSourceDelete: "unlink",
                onTargetDelete: "cascade",
                messagesOnSource: false,
                messagesOnTarget: false,
                archived: false,
              },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const model = await f.run(() => f.repo.getModel());
    const adoption = (): ConfigurationChange => ({
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "putType",
          type: {
            ...recordInvariant(model.types.find((type) => type.id === f.id("service"))),
            embedded: true,
            parentRelationshipId: relationshipId,
          },
        },
      ],
    });
    for (const ref of services) {
      expect(await f.run(() => f.preview.invoke(adoption()))).toMatchObject({
        ok: true,
        data: {
          valid: false,
          issues: [{ code: "cardinality_conflict", relationId: relationshipId }],
        },
      });
      expect(await f.run(() => f.configure.invoke(adoption()))).toMatchObject({
        ok: false,
      });
      expect((await f.run(() => f.repo.getModel())).revision).toBe(2);
      expect(
        await f.mutation(
          {
            action: "link",
            relationId: relationshipId,
            source: ref,
            target: organization,
          },
          f.admin,
          randomUUID(),
          2,
        ),
      ).toMatchObject({ ok: true });
    }
    expect(await f.run(() => f.preview.invoke(adoption()))).toMatchObject({
      ok: true,
      data: { valid: true },
    });
    expect(await f.run(() => f.configure.invoke(adoption()))).toMatchObject({
      ok: true,
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(organization.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(organization, [f.member.id]);
      }),
    );
    expect((await f.readRecord(services[0], f.member)).ref).toEqual(services[0]);
    expect((await f.readRecord(services[1], f.member)).ref).toEqual(services[1]);
  });

  it("captures filtered bulk and cascading deletions before their relationships disappear with own-record access", async () => {
    const f = await fixture();
    const deal = await f.create("deal", "Deletion filter parent");
    const services = await Promise.all(
      ["10", "0", "20"].map((amount, index) =>
        f.create("service", `Filter service ${index}`, [["service.amount", decimal(amount)]]),
      ),
    );
    for (const service of services) {
      await f.create(
        "lineItem",
        "Item",
        [["lineItem.quantity", decimal("1", null)]],
        [
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
        ],
      );
    }
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(f.id("service"), [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setGrants(f.id("deal"), [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        for (const service of services.slice(0, 2)) await f.repo.setAssignments(service, [f.member.id]);
      }),
    );
    const subscription = await subscribeRecordEvents(f, {
      ownerUserId: f.member.id,
      events: ["record.deleted"],
      query: {
        typeId: f.id("service"),
        filters: [
          {
            fieldId: f.id("service.amount"),
            operator: "gt",
            value: decimal("5"),
          },
        ],
        relationships: [],
        relatedFilters: [
          {
            path: [
              { relationId: f.id("lineItem.service"), direction: "incoming" },
              { relationId: f.id("lineItem.deal"), direction: "outgoing" },
            ],
            operator: "any",
            filters: [
              {
                fieldId: f.id("deal.name"),
                operator: "eq",
                value: textValue("Deletion filter parent"),
              },
            ],
            relationships: [],
          },
        ],
      },
    });
    const lineHook = await subscribeRecordEvents(f, {
      kind: "webhook",
      typeId: null,
      events: ["record.deleted"],
      sources: [
        {
          events: ["record.deleted"],
          changedFieldIds: [],
          query: {
            typeId: f.id("lineItem"),
            filters: [],
            relationships: [],
            relatedFilters: [
              {
                path: [
                  {
                    relationId: f.id("lineItem.service"),
                    direction: "outgoing",
                  },
                ],
                operator: "any",
                filters: [
                  {
                    fieldId: f.id("service.amount"),
                    operator: "gt",
                    value: decimal("15"),
                  },
                ],
                relationships: [],
              },
            ],
          },
        },
      ],
    });
    const key = randomUUID();
    const targets = await Promise.all(
      services.map(async (ref) => ({
        ref,
        expectedVersion: (await f.readRecord(ref)).version,
      })),
    );
    expect(await f.mutation({ action: "deleteMany", targets }, f.admin, key)).toMatchObject({ ok: true });
    const matches = await f.run(() =>
      prisma.recordEventMatch.findMany({
        where: { companyId: f.company.id },
        include: { event: true },
      }),
    );
    expect(matches.filter((row) => row.subscriptionId === subscription.id).map((row) => row.event.subjectId)).toEqual([
      services[0].recordId,
    ]);
    expect(matches.filter((row) => row.subscriptionId === lineHook.id)).toHaveLength(1);
    const events = await f.run(() =>
      prisma.eventLog.findMany({
        where: { companyId: f.company.id, causeId: key },
      }),
    );
    expect(events.filter((row) => row.kind === "record.deleted")).toHaveLength(6);
    expect(new Set(events.map((row) => `${row.subjectTypeId}:${row.subjectId}:${row.kind}`)).size).toBe(events.length);
    const matched = recordInvariant(matches.find((row) => row.subscriptionId === subscription.id));
    const request = {
      companyId: f.company.id,
      userId: f.member.id,
      eventId: matched.eventId,
      subscriptionId: subscription.id,
      recheckSubscriptionSources: true,
    };
    const reader = createTestRecordRecipientReader();
    expect(await runWithoutTenant(() => reader.readEvent(request))).toMatchObject({
      event: "record.deleted",
      data: { record: { ref: services[0] } },
    });
    await f.run(() => runInTransaction(() => f.repo.setGrants(f.id("service"), [])));
    expect(await runWithoutTenant(() => reader.readEvent(request))).toBeNull();
  });

  it(
    "matches filtered staged deletions at atomic publication and retries without duplicate events",
    { timeout: 180000 },
    async () => {
      const f = await fixture();
      const service = await f.create("service", "Staged removal catalog", [["service.amount", decimal("10")]]);
      const deal = await f.create("deal", "Staged removal deal");
      const lineIds = Array.from({ length: 501 }, () => randomUUID());
      await f.run(() =>
        runInTransaction(async () => {
          await prisma.crmRecord.createMany({
            data: lineIds.map((id) => ({
              companyId: f.company.id,
              typeId: f.id("lineItem"),
              id,
            })),
          });
          await prisma.recordValue.createMany({
            data: lineIds.map((recordId, index) => ({
              companyId: f.company.id,
              typeId: f.id("lineItem"),
              recordId,
              fieldId: f.id("lineItem.quantity"),
              state: "value",
              decimalValue: index % 2 === 0 ? "2" : "1",
              schemaRevision: 1,
            })),
          });
          await prisma.recordLink.createMany({
            data: lineIds.flatMap((sourceId) =>
              [service, deal].map((target) => ({
                companyId: f.company.id,
                relationId: f.id(target.typeId === service.typeId ? "lineItem.service" : "lineItem.deal"),
                sourceTypeId: f.id("lineItem"),
                sourceId,
                targetTypeId: target.typeId,
                targetId: target.recordId,
              })),
            ),
          });
        }),
      );
      const subscription = await subscribeRecordEvents(f, {
        kind: "webhook",
        typeId: null,
        events: ["record.deleted"],
        sources: [
          {
            events: ["record.deleted"],
            changedFieldIds: [],
            query: {
              typeId: f.id("lineItem"),
              filters: [
                {
                  fieldId: f.id("lineItem.quantity"),
                  operator: "gt",
                  value: decimal("1", null),
                },
              ],
              relationships: [],
              relatedFilters: [
                {
                  path: [
                    {
                      relationId: f.id("lineItem.service"),
                      direction: "outgoing",
                    },
                  ],
                  operator: "any",
                  filters: [
                    {
                      fieldId: f.id("service.name"),
                      operator: "eq",
                      value: textValue("Staged removal catalog"),
                    },
                  ],
                  relationships: [],
                },
              ],
            },
          },
        ],
      });
      const key = randomUUID();
      const result = await f.mutation(
        {
          action: "delete",
          ref: service,
          expectedVersion: (await f.readRecord(service)).version,
        },
        f.admin,
        key,
      );
      expect(result).toMatchObject({ ok: true, data: { status: "pending" } });
      if (!result.ok || result.data.status !== "pending") throw new Error("Deletion was not staged");
      const operationId = result.data.operationId;
      let done = false;
      const phases = new Set<string>();
      for (let step = 0; step < 400 && !done; step++) {
        const operation = await f.run(() => f.repo.getOperation(operationId));
        phases.add((operation?.cursor as { phase?: string })?.phase ?? "source");
        expect(
          await f.run(() =>
            prisma.recordEventMatch.count({
              where: {
                companyId: f.company.id,
                subscriptionId: subscription.id,
              },
            }),
          ),
        ).toBe(0);
        expect(
          await f.run(() =>
            prisma.crmRecord.count({
              where: { companyId: f.company.id, typeId: f.id("lineItem") },
            }),
          ),
        ).toBe(501);
        done = (await f.run(() => f.worker().advance(operationId))).done;
      }
      expect(done).toBe(true);
      expect(phases).toEqual(
        new Set([
          "source",
          "deletePlan",
          "deleteLinks",
          "deleteRecords",
          "deleteTouches",
          "calculations",
          "events",
          "publish",
        ]),
      );
      const matches = () =>
        f.run(() =>
          prisma.recordEventMatch.findMany({
            where: { companyId: f.company.id, subscriptionId: subscription.id },
            include: { event: true },
          }),
        );
      const accepted = await matches();
      expect(accepted).toHaveLength(251);
      expect(new Set(accepted.map((row) => row.event.subjectId))).toEqual(
        new Set(lineIds.filter((_, index) => index % 2 === 0)),
      );
      expect(
        await f.run(() =>
          prisma.crmRecord.count({
            where: { companyId: f.company.id, typeId: f.id("lineItem"), deletedAt: null },
          }),
        ),
      ).toBe(0);
      expect(await f.run(() => f.worker().advance(operationId))).toEqual({
        done: true,
      });
      expect(await matches()).toEqual(accepted);
      const first = recordInvariant(accepted[0]);
      expect(
        await runWithoutTenant(() =>
          createTestRecordRecipientReader().readEvent({
            companyId: f.company.id,
            userId: f.admin.id,
            eventId: first.eventId,
            subscriptionId: subscription.id,
          }),
        ),
      ).toMatchObject({ event: "record.deleted" });
    },
  );

  it.each(["resume", "stale-impact", "revoked", "changed-plan", "cancel"] as const)(
    "preserves the complete live graph during a staged overlapping deletion: %s",
    async (scenario) => {
      const f = await fixture();
      const service = await f.create("service", "Shared deletion catalog", [["service.amount", decimal("10")]]);
      const deal = await f.create("deal", "Shared deletion deal");
      const lines = [];
      for (let index = 0; index < 2; index++) {
        lines.push(
          await f.create(
            "lineItem",
            `Line ${index}`,
            [["lineItem.quantity", decimal("2", null)]],
            [
              {
                relationId: f.id("lineItem.service"),
                direction: "outgoing",
                record: service,
              },
              {
                relationId: f.id("lineItem.deal"),
                direction: "outgoing",
                record: deal,
              },
            ],
          ),
        );
      }
      const actor = scenario === "revoked" ? f.member : f.admin;
      if (scenario === "revoked") {
        await f.run(() =>
          runInTransaction(async () => {
            for (const typeId of [service.typeId, deal.typeId]) {
              await f.repo.setGrants(typeId, [
                {
                  roleId: f.memberRole.id,
                  actions: ["readAll", "update", "delete"],
                },
              ]);
            }
          }),
        );
      }
      const targets = await Promise.all(
        [service, deal].map(async (ref) => ({
          ref,
          expectedVersion: (await f.readRecord(ref)).version,
        })),
      );
      const preview = await f.run(() => f.previewDeletion.invoke({ targets, expectedRevision: 1 }), actor);
      if (!preview.ok) throw new Error("Deletion preview was rejected");
      const operationId = randomUUID();
      const idempotencyKey = randomUUID();
      await f.run(
        () =>
          runInTransaction(() =>
            f.repo.createOperation({
              id: operationId,
              userId: actor.id,
              kind: "mutation",
              expectedRevision: 1,
              request: {
                expectedRevision: 1,
                idempotencyKey,
                mutation: {
                  action: "deleteMany",
                  targets,
                  expectedImpactHash: scenario === "stale-impact" ? "0".repeat(64) : preview.data.impactHash,
                },
              },
            }),
          ),
        actor,
      );
      const advance = () => f.run(() => f.worker().advance(operationId), actor);
      const state = () => f.run(() => f.repo.getOperation(operationId), actor);
      const liveGraph = () =>
        f.run(() =>
          Promise.all([
            prisma.crmRecord.count({ where: { companyId: f.company.id, deletedAt: null } }),
            prisma.recordLink.count({ where: { companyId: f.company.id, deletedAt: null } }),
            prisma.eventLog.count({
              where: { companyId: f.company.id, causeId: idempotencyKey },
            }),
          ]),
        );
      const before = await liveGraph();
      if (scenario === "stale-impact") {
        for (let step = 0; step < 10 && (await state())?.state !== "failed"; step++) await advance();
        expect(await state()).toMatchObject({
          state: "failed",
          errorCode: CustomErrorCode.recordVersionChanged,
        });
      } else {
        for (
          let step = 0;
          step < 20 && ((await state())?.cursor as { phase?: string })?.phase !== "deleteLinks";
          step++
        ) {
          await advance();
          expect(await liveGraph()).toEqual(before);
        }
        if (scenario === "changed-plan") {
          const line = recordInvariant(lines[0]);
          await f.run(() =>
            runInTransaction(() =>
              prisma.crmRecord.update({
                where: {
                  companyId: f.company.id,
                  companyId_typeId_id: {
                    companyId: f.company.id,
                    typeId: line.typeId,
                    id: line.recordId,
                  },
                },
                data: { version: { increment: 1 } },
              }),
            ),
          );
        }
        if (scenario === "resume") {
          const cursor = (await state())?.cursor;
          const original = f.repo.stageRows.bind(f.repo);
          let interrupted = false;
          const injection = vi.spyOn(f.repo, "stageRows").mockImplementation(async (...args) => {
            await original(...args);
            if (args[1] === "journal" && !interrupted) {
              interrupted = true;
              throw new Error("Interrupted after a staged journal write");
            }
          });
          try {
            await expect(advance()).rejects.toThrow("Interrupted after a staged journal write");
          } finally {
            injection.mockRestore();
          }
          expect((await state())?.cursor).toEqual(cursor);
          expect(await f.run(() => f.repo.getStageRows(operationId, "journal"))).toEqual([]);
        }
        for (let step = 0; step < 40 && ((await state())?.cursor as { phase?: string })?.phase !== "publish"; step++) {
          await advance();
          expect(await liveGraph()).toEqual(before);
          if (scenario === "cancel" && (await f.run(() => f.repo.getStageRows(operationId, "record"))).length) break;
        }
        if (scenario === "cancel") {
          expect(await f.run(() => f.cancel.invoke({ operationId }), actor)).toMatchObject({ ok: true });
          expect(await state()).toMatchObject({ state: "cancelled" });
        } else {
          expect((await state())?.cursor).toMatchObject({ phase: "publish" });
          if (scenario === "revoked") await f.run(() => runInTransaction(() => f.repo.setGrants(deal.typeId, [])));
          expect(await advance()).toEqual({ done: true });
          expect(await state()).toMatchObject({
            state: ["revoked", "changed-plan"].includes(scenario) ? "failed" : "completed",
          });
        }
      }
      if (scenario === "resume") {
        const events = await f.run(() =>
          prisma.eventLog.findMany({
            where: { companyId: f.company.id, causeId: idempotencyKey },
          }),
        );
        expect(events.filter((event) => event.kind === "record.deleted")).toHaveLength(4);
        expect(new Set(events.map((event) => event.subjectId))).toEqual(
          new Set([service, deal, ...lines].map((ref) => ref.recordId)),
        );
        expect(await liveGraph()).toEqual([before[0] - 4, before[1] - 4, 4]);
        expect(await advance()).toEqual({ done: true });
        expect(
          await f.run(() =>
            prisma.eventLog.findMany({
              where: { companyId: f.company.id, causeId: idempotencyKey },
            }),
          ),
        ).toEqual(events);
      } else expect(await liveGraph()).toEqual(before);
      expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
      expect(
        await f.run(() =>
          prisma.recordStageRow.count({
            where: { companyId: f.company.id, operationId },
          }),
        ),
      ).toBe(0);
    },
  );

  it("finishes a staged change that carries a confirmation with the mark, only where the confirmed value is new", async () => {
    const f = await fixture();
    const stage = (key: string): RecordScalar => ({ kind: "select", value: f.id(`deal.stage.${key}`) });
    const open = await f.create("deal", "Open deal", [["deal.stage", stage("new")]]);
    const won = await f.create("deal", "Won deal", [["deal.stage", stage("won")]]);
    const targets = await Promise.all(
      [open, won].map(async (ref) => ({ ref, expectedVersion: (await f.readRecord(ref)).version })),
    );
    const operationId = randomUUID();
    const idempotencyKey = randomUUID();
    const by = { at: new Date().toISOString(), userId: f.admin.id, passkeyId: randomUUID() };
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: 1,
          request: {
            expectedRevision: 1,
            idempotencyKey,
            mutation: {
              action: "updateMany",
              targets,
              fields: [
                { fieldId: f.id("deal.name"), value: textValue("Renewal") },
                { fieldId: f.id("deal.stage"), value: stage("won") },
              ],
            },
          },
        });
        await f.repo.stageRow(operationId, "context", "cause", {
          kind: "mutation",
          operationId,
          confirmation: { ...by, choices: [{ fieldId: f.id("deal.stage"), optionId: f.id("deal.stage.won") }] },
        });
      }),
    );

    let done = false;
    for (let step = 0; step < 40 && !done; step++) done = (await f.run(() => f.worker().advance(operationId))).done;

    expect(await f.run(() => f.repo.getOperation(operationId))).toMatchObject({ state: "completed" });
    const events = await f.run(() =>
      prisma.eventLog.findMany({
        where: { companyId: f.company.id, causeId: idempotencyKey, kind: "record.updated" },
      }),
    );
    const payloads = new Map(events.map((event) => [event.subjectId, event.payload]));
    expect([...payloads.keys()].sort()).toEqual([open.recordId, won.recordId].sort());
    expect(payloads.get(open.recordId)).toMatchObject({ confirmation: { ...by, fieldIds: [f.id("deal.stage")] } });
    expect(payloads.get(won.recordId)).not.toHaveProperty("confirmation");
  });

  it("delivers removal events to the assigned owner without making deleted history public", async () => {
    const f = await fixture();
    const subscription = await subscribeRecordEvents(f, {
      ownerUserId: f.member.id,
      events: ["record.deleted"],
    });
    const service = await f.create("service", "Assigned removal");
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(service, [f.member.id]);
      }),
    );
    expect(
      await f.mutation({
        action: "delete",
        ref: service,
        expectedVersion: (await f.readRecord(service)).version,
      }),
    ).toMatchObject({ ok: true });
    const match = recordInvariant(
      await f.run(() =>
        prisma.recordEventMatch.findFirst({
          where: { companyId: f.company.id, subscriptionId: subscription.id },
          include: { event: true },
        }),
      ),
    );
    const reader = createTestRecordRecipientReader();
    expect(
      await runWithoutTenant(() =>
        reader.readEvent({
          companyId: f.company.id,
          userId: f.member.id,
          eventId: match.eventId,
          subscriptionId: subscription.id,
        }),
      ),
    ).toMatchObject({ event: "record.deleted", data: { record: { ref: service } } });
    expect(
      await f.run(
        async () =>
          new RecordHistoryReader(f.repo).redact(
            RecordEventPayloadSchema.parse(match.event.payload),
            await f.repo.getModel(),
            await f.policy.load(),
          ),
        f.member,
      ),
    ).toBeNull();
  });

  const roleInput = (overrides: Record<string, unknown> = {}) =>
    UpsertRoleSchema.parse({
      name: "Sales",
      description: "Configurable access",
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      recordGrants: [],
      permissions: [
        { resource: "users", actions: ["readOwn"] },
        { resource: "company", actions: [] },
        { resource: "dataModel", actions: [] },
        { resource: "api", actions: [] },
        { resource: "inboxMessages", actions: [] },
        { resource: "activityLog", actions: [] },
        { resource: "routines", actions: [] },
      ],
      ...overrides,
    });

  it("retries committed events after admission rollback and admits concurrent retries only once", async () => {
    const f = await fixture();
    const service = await f.create("service", "Outbox source");
    const event = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: {
            companyId: f.company.id,
            subjectTypeId: service.typeId,
            subjectId: service.recordId,
          },
        }),
      ),
    );
    const outbox = new PrismaEventLogRepo({ dispatch: () => Promise.resolve() });
    let fail = true;
    const admission = {
      admit: vi.fn(async () => {
        await new PrismaEventLogRepo({ dispatch: vi.fn() }).appendUnscoped(f.company.id, {
          kind: "outbox.test",
          subjectId: event.id,
          actorId: f.admin.id,
          payload: {},
          delivered: true,
        });
        if (fail) throw new Error("Injected failure before admission commit");
      }),
    };
    const worker = new ProcessEventInteractor(outbox, admission);
    const input = { companyId: f.company.id, eventId: event.id };
    const audits = () =>
      f.run(() =>
        prisma.eventLog.count({
          where: { companyId: f.company.id, subjectId: event.id },
        }),
      );
    expect(await worker.invoke(input)).toEqual({ status: "deferred" });
    expect(await audits()).toBe(0);
    expect(await outbox.findUnscoped(f.company.id, event.id)).toMatchObject({
      attempts: 1,
      deliveredAt: null,
    });
    expect(await f.readRecord(service)).toMatchObject({
      ref: service,
      version: 1,
    });
    expect(await worker.invoke(input)).toEqual({ status: "deferred" });
    expect(admission.admit).toHaveBeenCalledTimes(1);
    fail = false;
    await f.run(() =>
      prisma.eventLog.update({
        where: {
          companyId: f.company.id,
          companyId_id: { companyId: f.company.id, id: event.id },
        },
        data: { nextAttemptAt: new Date(0) },
      }),
    );
    expect(await Promise.all([worker.invoke(input), worker.invoke(input)])).toEqual([
      { status: "delivered" },
      { status: "delivered" },
    ]);
    expect(admission.admit).toHaveBeenCalledTimes(2);
    expect(await audits()).toBe(1);
    expect(await outbox.findUnscoped(f.company.id, event.id)).toMatchObject({
      attempts: 2,
      deliveredAt: expect.any(Date),
    });
    expect(await worker.invoke(input)).toEqual({ status: "delivered" });
    expect(await audits()).toBe(1);
    expect(await outbox.dueEventsUnscoped(f.company.id, new Date(), 10)).not.toContain(event.id);
  });

  it("starts one after-commit event worker per workspace and never starts one for a rolled-back write", async () => {
    const f = await fixture();
    const ref = await f.create("service", "Wakeup source");
    const started = vi.fn();
    const dispatch = vi.fn(() => {
      const store = transactionStorage.getStore();
      if (store) {
        store.afterCommit.push(() => {
          started();
          return Promise.resolve();
        });
      } else started();
      return Promise.resolve();
    });
    const wakingRepo = createTestRecordRepo(undefined, { dispatch });
    await f.run(() =>
      runInTransaction(async () => {
        await wakingRepo.appendEvent(ref, f.admin.id, randomUUID(), "record.updated", {});
        await wakingRepo.appendEvent(ref, f.admin.id, randomUUID(), "record.updated", {});
        expect(started).not.toHaveBeenCalled();
      }),
    );
    expect(dispatch).toHaveBeenCalledExactlyOnceWith("process-events", {
      companyId: f.company.id,
    });
    expect(started).toHaveBeenCalledTimes(1);
    dispatch.mockClear();
    started.mockClear();
    await expect(
      f.run(() =>
        runInTransaction(async () => {
          await wakingRepo.appendEvent(ref, f.admin.id, randomUUID(), "record.updated", {});
          throw new Error("Rollback source mutation");
        }),
      ),
    ).rejects.toThrow("Rollback source mutation");
    expect(dispatch).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
  });

  it("processes due outbox events in a bounded workspace batch", async () => {
    const f = await fixture();
    const ref = await f.create("service", "Due event source");
    const event = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: { companyId: f.company.id, subjectId: ref.recordId },
        }),
      ),
    );
    const outbox = new PrismaEventLogRepo({ dispatch: () => Promise.resolve() });
    const admit = vi.fn(() => Promise.resolve());
    const dispatch = vi.fn().mockResolvedValue(undefined);
    const batch = new ProcessDueEventsInteractor(outbox, new ProcessEventInteractor(outbox, { admit }), { dispatch });
    expect(await batch.invoke({ companyId: f.company.id })).toEqual({ processed: 1, continued: false });
    expect(dispatch).not.toHaveBeenCalled();
    expect(admit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: event.id }));
    expect(await outbox.findUnscoped(f.company.id, event.id)).toMatchObject({
      deliveredAt: expect.any(Date),
    });
  });

  it("scopes event admission to its workspace and isolates a failed event from other due work", async () => {
    const f = await fixture();
    const other = await fixture();
    const first = await f.create("service", "First outbox record");
    const second = await f.create("service", "Second outbox record");
    const foreign = await other.create("service", "Foreign outbox record");
    const outbox = new PrismaEventLogRepo({ dispatch: () => Promise.resolve() });
    const firstEvent = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: { companyId: f.company.id, subjectId: first.recordId },
        }),
      ),
    );
    const secondEvent = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: { companyId: f.company.id, subjectId: second.recordId },
        }),
      ),
    );
    const foreignEvent = recordInvariant(
      await other.run(() =>
        prisma.eventLog.findFirst({
          where: { companyId: other.company.id, subjectId: foreign.recordId },
        }),
      ),
    );
    const admission = {
      admit: vi.fn((event: typeof firstEvent) =>
        event.id === firstEvent.id ? Promise.reject(new Error("Injected failure")) : Promise.resolve(),
      ),
    };
    const worker = new ProcessEventInteractor(outbox, admission);
    expect(
      await worker.invoke({
        companyId: f.company.id,
        eventId: foreignEvent.id,
      }),
    ).toEqual({ status: "not_found" });
    expect(admission.admit).not.toHaveBeenCalled();
    expect(await worker.invoke({ companyId: f.company.id, eventId: firstEvent.id })).toEqual({ status: "deferred" });
    expect(await outbox.dueEventsUnscoped(f.company.id, new Date(), 10)).toEqual([secondEvent.id]);
    expect(await worker.invoke({ companyId: f.company.id, eventId: secondEvent.id })).toEqual({ status: "delivered" });
    const dueAt = new Date("1900-01-01T00:00:00.000Z");
    await other.run(() =>
      prisma.eventLog.update({
        where: {
          companyId: other.company.id,
          companyId_id: { companyId: other.company.id, id: foreignEvent.id },
        },
        data: { nextAttemptAt: dueAt },
      }),
    );
    expect(await outbox.dueCompaniesUnscoped(dueAt, 1)).toEqual([other.company.id]);
    expect(await outbox.findUnscoped(other.company.id, foreignEvent.id)).toMatchObject({
      attempts: 0,
      deliveredAt: null,
    });
  });

  it("reads delivery events with the recipient's current access and tenant scope", async () => {
    const f = await fixture();
    const other = await fixture();
    const service = await f.create("service", "Visible service", [["service.amount", decimal("7")]]);
    const event = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: {
            companyId: f.company.id,
            subjectTypeId: service.typeId,
            subjectId: service.recordId,
            kind: "record.created",
          },
        }),
      ),
    );
    const reader = createTestRecordRecipientReader();
    const request = {
      companyId: f.company.id,
      userId: f.member.id,
      eventId: event.id,
    };
    expect(await runWithoutTenant(() => reader.readEvent(request))).toBeNull();
    expect(await runWithoutTenant(() => reader.readEvent({ ...request, userId: f.admin.id }))).toMatchObject({
      id: event.id,
      event: "record.created",
      data: { record: { ref: service } },
    });
    expect(
      await runWithoutTenant(() =>
        reader.readEvent({
          ...request,
          companyId: other.company.id,
          userId: other.admin.id,
        }),
      ),
    ).toBeNull();
    expect(await runWithoutTenant(() => reader.readEvent({ ...request, userId: other.admin.id }))).toBeNull();
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    expect(await runWithoutTenant(() => reader.readEvent(request))).toBeNull();
    expect(
      await f.mutation({
        action: "update",
        ref: service,
        expectedVersion: 1,
        fields: [],
        assignedUserIds: [f.member.id],
      }),
    ).toMatchObject({ ok: true });
    expect(await runWithoutTenant(() => reader.readEvent(request))).toMatchObject({
      data: { record: { ref: service } },
    });
    const query = RecordQuerySchema.parse({
      typeId: service.typeId,
      filters: [
        {
          fieldId: f.id("service.name"),
          operator: "eq",
          value: textValue("Visible service"),
        },
      ],
    });
    expect(await runWithoutTenant(() => reader.readEvent({ ...request, query }))).toMatchObject({
      data: { record: { ref: service } },
    });
    expect(
      await runWithoutTenant(() =>
        reader.readEvent({
          ...request,
          query: {
            ...query,
            filters: [
              {
                ...recordInvariant(query.filters[0]),
                value: textValue("Different"),
              },
            ],
          },
        }),
      ),
    ).toBeNull();
    expect(
      await runWithoutTenant(() =>
        reader.readEvent({
          ...request,
          query: { ...query, typeId: other.id("service") },
        }),
      ),
    ).toBeNull();
    const foreign = await other.create("service", "Foreign");
    const foreignRow = recordInvariant(await other.run(() => other.repo.getRecordCompanyWide(foreign)));
    expect(await (await f.run(() => f.policy.load())).canRead(foreignRow)).toBe(false);
    await f.run(() => runInTransaction(() => f.repo.setGrants(service.typeId, [])));
    expect(await runWithoutTenant(() => reader.readEvent(request))).toBeNull();
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    await f.run(() =>
      prisma.user.update({
        where: { companyId: f.company.id, id: f.member.id },
        data: { status: "inactive" },
      }),
    );
    expect(await runWithoutTenant(() => reader.readEvent(request))).toBeNull();
  });

  it("redacts restricted calculation dependencies from delivery payloads and filter matches", async () => {
    const f = await fixture();
    const service = await f.create("service", "Restricted service", [["service.amount", decimal("17")]]);
    const deal = await f.create("deal", "Visible deal");
    await f.create(
      "lineItem",
      "Line",
      [["lineItem.quantity", decimal("2", null)]],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const event = recordInvariant(
      await f.run(() =>
        prisma.eventLog.findFirst({
          where: {
            companyId: f.company.id,
            subjectTypeId: deal.typeId,
            subjectId: deal.recordId,
            kind: "record.updated",
          },
          orderBy: { createdAt: "desc" },
        }),
      ),
    );
    const reader = createTestRecordRecipientReader();
    const request = {
      companyId: f.company.id,
      userId: f.member.id,
      eventId: event.id,
    };
    const restricted = await runWithoutTenant(() => reader.readEvent(request));
    expect(restricted?.data.record.fields.find((field) => field.fieldId === f.id("deal.totalValue"))).toMatchObject({
      after: { value: { state: "restricted" } },
    });
    expect(JSON.stringify(restricted)).not.toContain(service.recordId);
    expect(JSON.stringify(restricted)).not.toContain("sources");
    const query = RecordQuerySchema.parse({
      typeId: deal.typeId,
      filters: [
        {
          fieldId: f.id("deal.totalValue"),
          operator: "eq",
          value: decimal("34"),
        },
      ],
    });
    expect(await runWithoutTenant(() => reader.readEvent({ ...request, query }))).toBeNull();
    const subscription = await subscribeRecordEvents(f, {
      ownerUserId: f.member.id,
      typeId: deal.typeId,
      query: {
        typeId: deal.typeId,
        filters: [
          {
            fieldId: f.id("deal.totalValue"),
            operator: "gt",
            value: decimal("1"),
          },
        ],
        relationships: [],
      },
    });
    expect(await f.update(service, [["service.amount", decimal("18")]])).toMatchObject({ ok: true });
    expect(
      await f.run(() =>
        prisma.recordEventMatch.count({
          where: { companyId: f.company.id, subscriptionId: subscription.id },
        }),
      ),
    ).toBe(0);
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    expect(await f.update(service, [["service.amount", decimal("17")]])).toMatchObject({ ok: true });
    expect(
      await f.run(() =>
        prisma.recordEventMatch.count({
          where: { companyId: f.company.id, subscriptionId: subscription.id },
        }),
      ),
    ).toBe(1);
    const readable = await runWithoutTenant(() => reader.readEvent({ ...request, query }));
    expect(readable?.data.record.fields.find((field) => field.fieldId === f.id("deal.totalValue"))).toMatchObject({
      after: { value: { state: "value", value: decimal("34") } },
    });
  });

  it("records accepted grant-only revisions once and preserves earlier permission history", async () => {
    const f = await fixture();
    const typeId = f.id("service");
    const request: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "setTypeGrants",
          typeId,
          grants: [{ roleId: f.memberRole.id, actions: ["readOwn"] }],
        },
      ],
    };
    const revisions = () =>
      f.run(() =>
        prisma.recordSchemaRevision.findMany({
          where: { companyId: f.company.id },
          orderBy: { revision: "asc" },
        }),
      );
    expect((await revisions())[0]?.change).toBeNull();
    expect(await f.run(() => f.preview.invoke(request))).toMatchObject({
      ok: true,
      data: { affectedRecords: 0 },
    });
    expect(await revisions()).toHaveLength(1);
    const applied = await f.run(() => f.configure.invoke(request));
    expect(applied).toMatchObject({
      ok: true,
      data: { status: "completed", schemaRevision: 2 },
    });
    expect(await f.run(() => f.configure.invoke(request))).toEqual(applied);
    const saved = await revisions();
    expect(saved).toHaveLength(2);
    expect(saved[1]?.actorId).toBe(f.admin.id);
    expect(RecordRevisionChangeSchema.parse(saved[1]?.change)).toEqual({
      version: 1,
      source: { kind: "configuration" },
      causeId: request.idempotencyKey,
      expectedRevision: 1,
      configuration: request,
      references: [],
      grants: [
        {
          typeId,
          before: [],
          after: [{ roleId: f.memberRole.id, actions: ["readOwn"] }],
        },
      ],
    });
    expect(await f.run(() => prisma.eventLog.count({ where: { companyId: f.company.id } }))).toBe(0);
    const revoke: ConfigurationChange = {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "setTypeGrants", typeId, grants: [] }],
    };
    expect(await f.run(() => f.configure.invoke(revoke), f.member)).toMatchObject({ ok: false });
    expect(await revisions()).toHaveLength(2);
    expect(await f.run(() => f.configure.invoke(revoke))).toMatchObject({
      ok: true,
    });
    const history = await revisions();
    expect(history.slice(0, 2)).toEqual(saved);
    expect(RecordRevisionChangeSchema.parse(history[2]?.change).grants).toEqual([
      {
        typeId,
        before: [{ roleId: f.memberRole.id, actions: ["readOwn"] }],
        after: [],
      },
    ]);
  });

  it(
    "publishes staged configuration history with values and grants, and leaves no accepted revision on cancellation",
    { timeout: 60000 },
    async () => {
      const f = await fixture();
      const typeId = f.id("service");
      const subscription = await subscribeRecordEvents(f, {
        ownerUserId: f.member.id,
        events: ["record.updated"],
        query: {
          typeId,
          filters: [
            {
              fieldId: f.id("service.amount"),
              operator: "gt",
              value: decimal("1"),
            },
          ],
          relationships: [],
        },
      });
      const matches = () =>
        f.run(() =>
          prisma.recordEventMatch.count({
            where: { companyId: f.company.id, subscriptionId: subscription.id },
          }),
        );
      const historyEvents = (causeId: string) =>
        f.run(() =>
          prisma.eventLog.count({
            where: { companyId: f.company.id, causeId, subjectKind: "record", kind: "record.updated" },
          }),
        );
      const recordIds = Array.from({ length: 501 }, () => randomUUID());
      await f.run(() =>
        runInTransaction(async () => {
          await prisma.crmRecord.createMany({
            data: recordIds.map((id) => ({
              id,
              companyId: f.company.id,
              typeId,
            })),
          });
          await prisma.recordValue.createMany({
            data: recordIds.flatMap((recordId, index) => [
              {
                companyId: f.company.id,
                typeId,
                recordId,
                fieldId: f.id("service.name"),
                state: "value",
                textValue: `Service ${index}`,
                schemaRevision: 1,
              },
              {
                companyId: f.company.id,
                typeId,
                recordId,
                fieldId: f.id("service.amount"),
                state: "value",
                decimalValue: "1.5",
                currency: "EUR",
                schemaRevision: 1,
              },
            ]),
          });
        }),
      );
      const request: ConfigurationChange = {
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "putField",
            field: {
              id: "$double",
              typeId,
              label: "Double price",
              valueType: "currency",
              format: { currency: "EUR" },
              required: false,
              archived: false,
              options: [],
              position: 99,
              behavior: {
                kind: "formula",
                expression: {
                  kind: "operation",
                  operator: "multiply",
                  arguments: [
                    { kind: "field", fieldId: f.id("service.amount") },
                    { kind: "literal", value: decimal("2", null) },
                  ],
                },
              },
            },
          },
          {
            operation: "setTypeGrants",
            typeId,
            grants: [{ roleId: f.memberRole.id, actions: ["readAll"] }],
          },
        ],
      };
      const revisions = () =>
        f.run(() =>
          prisma.recordSchemaRevision.findMany({
            where: { companyId: f.company.id },
            orderBy: { revision: "asc" },
          }),
        );
      const cancelled = await f.run(() => f.configure.invoke(request));
      expect(cancelled).toMatchObject({
        ok: true,
        data: { status: "pending" },
      });
      if (!cancelled.ok || cancelled.data.status !== "pending") throw new Error("Configuration was not staged");
      const cancelledId = cancelled.data.operationId;
      expect(await f.run(() => f.worker().advance(cancelledId))).toEqual({
        done: false,
      });
      expect(await revisions()).toHaveLength(1);
      expect(await f.run(() => f.cancel.invoke({ operationId: cancelledId }))).toMatchObject({ ok: true });
      expect(await revisions()).toHaveLength(1);
      expect(await f.run(() => f.repo.getGrants())).toEqual([]);
      expect(await matches()).toBe(0);
      const retried = { ...request, idempotencyKey: randomUUID() };
      const accepted = await f.run(() => f.configure.invoke(retried));
      if (!accepted.ok || accepted.data.status !== "pending") throw new Error("Configuration retry was not staged");
      const operationId = accepted.data.operationId;
      for (let step = 0; step < 80; step++) {
        const state = await f.run(() => f.repo.getOperation(operationId));
        if ((state?.cursor as { phase?: string })?.phase === "publish") break;
        expect(await f.run(() => f.worker().advance(operationId))).toEqual({
          done: false,
        });
        expect(await revisions()).toHaveLength(1);
        expect(await f.run(() => f.repo.getGrants())).toEqual([]);
        expect(await matches()).toBe(0);
        expect((await f.run(() => f.repo.getModel())).fields.some((field) => field.label === "Double price")).toBe(
          false,
        );
      }
      expect(await f.run(() => f.worker().advance(operationId))).toEqual({
        done: true,
      });
      expect(await f.run(() => f.status.invoke({ operationId }))).toMatchObject({
        ok: true,
        data: { state: "completed" },
      });
      const acceptedRevisions = await revisions();
      expect(acceptedRevisions).toHaveLength(2);
      const change = RecordRevisionChangeSchema.parse(acceptedRevisions[1]?.change);
      expect(change.configuration).toEqual(retried);
      expect(change.grants).toEqual([
        {
          typeId,
          before: [],
          after: [{ roleId: f.memberRole.id, actions: ["readAll"] }],
        },
      ]);
      const fieldId = recordInvariant(change.references.find((entry) => entry.reference === "$double")).id;
      const values = await f.run(() =>
        prisma.recordValue.findMany({
          where: { companyId: f.company.id, typeId, fieldId },
          select: { decimalValue: true, currency: true, schemaRevision: true },
        }),
      );
      expect(values).toHaveLength(501);
      expect(await historyEvents(retried.idempotencyKey)).toBe(501);
      expect(await matches()).toBe(0);
      expect(
        values.every(
          (value) => value.decimalValue?.toString() === "3" && value.currency === "EUR" && value.schemaRevision === 2,
        ),
      ).toBe(true);
      expect(await f.run(() => f.worker().advance(operationId))).toEqual({
        done: true,
      });
      expect(await revisions()).toEqual(acceptedRevisions);
      expect(await historyEvents(retried.idempotencyKey)).toBe(501);
      expect(await matches()).toBe(0);
    },
  );

  it("role management grants exact actions to a custom type through the production interactor", async () => {
    const f = await fixture();
    const change: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType",
          reference: "$projects",
          label: "Project",
          pluralLabel: "Projects",
          description: "",
          icon: "list",
          embedded: false,
          accessPresetId: null,
        },
      ],
    };
    const preview = await f.run(() => f.preview.invoke(change));
    expect(preview.ok).toBe(true);
    if (!preview.ok) throw preview.error;
    const typeId = recordInvariant(preview.data.references.find((ref) => ref.reference === "$projects")).id;
    expect(await f.run(() => f.configure.invoke(change))).toMatchObject({
      ok: true,
    });
    const input = roleInput({
      id: f.memberRole.id,
      expectedRevision: 2,
      recordGrants: [{ typeId, actions: ["create", "readOwn"] }],
    });
    const result = await f.run(() => getUpsertRoleInteractor().invoke(input));
    expect(result).toMatchObject({
      ok: true,
      data: {
        schemaRevision: 3,
        role: { id: f.memberRole.id, recordGrants: input.recordGrants },
      },
    });
    const memberPolicy = await f.run(() => f.policy.load(), f.member);
    expect(memberPolicy.allowed(typeId, "create")).toBe(true);
    expect(memberPolicy.allowed(typeId, "readOwn")).toBe(true);
    expect(memberPolicy.allowed(typeId, "update")).toBe(false);
    expect(memberPolicy.allowed(typeId, "delete")).toBe(false);
    expect(memberPolicy.allowed(f.id("contact"), "readOwn")).toBe(false);
    expect(memberPolicy.canManageSchema).toBe(false);
    const schema = await f.run(() => f.repo.getModel());
    const type = recordInvariant(schema.types.find((type) => type.id === typeId));
    const record = await f.mutation(
      {
        action: "create",
        typeId,
        fields: [
          {
            fieldId: recordInvariant(type.primaryFieldId),
            value: textValue("Assigned project"),
          },
        ],
        assignedUserIds: [f.member.id],
      },
      f.member,
      randomUUID(),
      3,
    );
    expect(record).toMatchObject({ ok: true, data: { status: "completed" } });
    if (!record.ok || record.data.status !== "completed") throw new Error("Record creation failed");
    const ref = recordInvariant(record.data.refs[0]);
    expect(await f.run(() => f.read.invoke(ref), f.member)).toMatchObject({
      ok: true,
    });
    expect(
      await f.mutation(
        {
          action: "update",
          ref: recordInvariant(record.data.refs[0]),
          expectedVersion: 1,
          fields: [],
        },
        f.member,
        randomUUID(),
        3,
      ),
    ).toMatchObject({ ok: false });
    const audit = await f.run(() =>
      prisma.eventLog.findFirst({
        where: {
          companyId: f.company.id,
          subjectId: f.memberRole.id,
          kind: "role.updated",
        },
      }),
    );
    expect(JSON.stringify(audit?.payload)).toContain(typeId);
    const revision = await f.run(() =>
      prisma.recordSchemaRevision.findUnique({
        where: {
          companyId: f.company.id,
          companyId_revision: { companyId: f.company.id, revision: 3 },
        },
      }),
    );
    expect(RecordRevisionChangeSchema.parse(revision?.change)).toMatchObject({
      source: { kind: "role", roleId: f.memberRole.id, action: "update" },
      causeId: input.idempotencyKey,
      grants: [
        {
          typeId,
          before: [],
          after: [{ roleId: f.memberRole.id, actions: ["create", "readOwn"] }],
        },
      ],
    });
  });

  it("role management preserves omitted type grants and exact system actions during focused edits", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.rolePermission.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "users",
          action: "update",
        },
      }),
    );
    const initial = roleInput({
      id: f.memberRole.id,
      permissions: [],
      recordGrants: [
        { typeId: f.id("contact"), actions: ["readOwn"] },
        { typeId: f.id("deal"), actions: ["readAll"] },
      ],
    });
    expect(await f.run(() => getUpsertRoleInteractor().invoke(initial))).toMatchObject({ ok: true });
    const context = await f.run(() =>
      getGetRoleEditorInteractor().invoke({
        id: f.memberRole.id,
        typeIds: [f.id("contact")],
      }),
    );
    expect(context).toMatchObject({
      ok: true,
      data: {
        types: [{ id: f.id("contact") }],
        role: {
          recordGrants: [{ typeId: f.id("contact"), actions: ["readOwn"] }],
        },
      },
    });
    const catalog = await f.run(() => getGetRolesApiInteractor().invoke({}));
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) throw catalog.error;
    expect(catalog.data.items.every((role) => role.recordGrants === undefined)).toBe(true);
    expect(
      await f.run(() =>
        getUpsertRoleInteractor().invoke({
          ...initial,
          idempotencyKey: randomUUID(),
          expectedRevision: 2,
          permissions: [],
          recordGrants: [{ typeId: f.id("contact"), actions: [] }],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => f.repo.getGrants())).toEqual([
      expect.objectContaining({
        typeId: f.id("deal"),
        roleId: f.memberRole.id,
        actions: ["readAll"],
      }),
    ]);
    const stored = await f.run(() =>
      prisma.rolePermission.findMany({
        where: { companyId: f.company.id, roleId: f.memberRole.id },
        select: { resource: true, action: true },
      }),
    );
    expect(stored.map(({ resource, action }) => `${resource}:${action}`).sort()).toEqual([
      "company:readAll",
      "company:readOwn",
      "dataModel:readAll",
      "dataModel:readOwn",
      "publicLinks:readAll",
      "publicLinks:readOwn",
      "users:update",
    ]);
  });

  it("role management separates grant administration from schema and record access", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.rolePermission.createMany({
        data: ["create", "update", "readAll"].map((action) => ({
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "users" as const,
          action: action as "create" | "update" | "readAll",
        })),
      }),
    );
    const context = await f.run(() => getGetRoleEditorInteractor().invoke({}), f.member);
    expect(context).toMatchObject({
      ok: true,
      data: {
        canEdit: true,
        schemaRevision: 1,
        types: expect.arrayContaining([expect.objectContaining({ id: f.id("contact") })]),
      },
    });
    expect(
      await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: f.id("contact") })), f.member),
    ).toMatchObject({ ok: false });
    const contactReader = () =>
      f.run(
        () =>
          getUpsertRoleInteractor().invoke(
            roleInput({
              recordGrants: [{ typeId: f.id("contact"), actions: ["readAll"] }],
            }),
          ),
        f.member,
      );
    const exceeding = await contactReader();
    expect(!exceeding.ok && interactorFailureCodes(exceeding.error)).toEqual([
      CustomErrorCode.roleExceedsOwnPermissions,
    ]);
    await f.run(() =>
      prisma.recordTypeGrant.create({
        data: { companyId: f.company.id, typeId: f.id("contact"), roleId: f.memberRole.id, actions: ["readAll"] },
      }),
    );
    const created = await contactReader();
    expect(created).toMatchObject({ ok: true, data: { schemaRevision: 2 } });
    if (!created.ok) throw created.error;
    const change: ConfigurationChange = {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "setTypeGrants",
          typeId: f.id("contact"),
          grants: [
            { roleId: created.data.role.id, actions: ["readOwn"] },
            { roleId: f.memberRole.id, actions: ["readAll"] },
          ],
        },
      ],
    };
    expect(
      await f.run(
        () =>
          f.preview.invoke({
            ...change,
            operations: [
              {
                operation: "setTypeGrants",
                typeId: f.id("contact"),
                grants: [{ roleId: f.memberRole.id, actions: ["readAll", "update"] }],
              },
            ],
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(
        () =>
          f.preview.invoke({
            ...change,
            operations: [
              {
                operation: "setTypeGrants",
                typeId: f.id("contact"),
                grants: [{ roleId: randomUUID(), actions: ["readAll"] }],
              },
            ],
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.preview.invoke(change), f.member)).toMatchObject({ ok: true, data: { valid: true } });
    expect(await f.run(() => f.configure.invoke(change), f.member)).toMatchObject({
      ok: true,
      data: { schemaRevision: 3 },
    });
    expect(
      await f.run(
        () =>
          f.configure.invoke({
            expectedRevision: 3,
            idempotencyKey: randomUUID(),
            operations: [
              {
                operation: "putType",
                type: {
                  ...recordInvariant(f.model.types.find((type) => type.id === f.id("contact"))),
                  label: "Forbidden rename",
                },
              },
            ],
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.policy.load(), f.member)).toMatchObject({
      canManageSchema: false,
    });
    await f.run(() =>
      prisma.rolePermission.deleteMany({
        where: { companyId: f.company.id, roleId: f.memberRole.id },
      }),
    );
    await f.run(() =>
      prisma.rolePermission.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "dataModel",
          action: "update",
        },
      }),
    );
    expect(
      await f.run(
        () => getUpsertRoleInteractor().invoke(roleInput({ expectedRevision: 3, name: "Forbidden" })),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(
        () =>
          f.configure.invoke({
            ...change,
            expectedRevision: 3,
            idempotencyKey: randomUUID(),
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
  });

  it("role management deduplicates concurrent retries and rejects stale or changed requests", async () => {
    const f = await fixture();
    const input = roleInput({
      recordGrants: [{ typeId: f.id("deal"), actions: ["readOwn"] }],
    });
    const results = await Promise.all([
      f.run(() => getUpsertRoleInteractor().invoke(input)),
      f.run(() => getUpsertRoleInteractor().invoke(input)),
    ]);
    expect(results[0]).toMatchObject({ ok: true, data: { schemaRevision: 2 } });
    expect(results[1]).toEqual(results[0]);
    expect(
      await f.run(() =>
        prisma.userRole.count({
          where: { companyId: f.company.id, name: input.name },
        }),
      ),
    ).toBe(1);
    expect(
      await f.run(() =>
        prisma.eventLog.count({
          where: { companyId: f.company.id, kind: "role.created" },
        }),
      ),
    ).toBe(1);
    expect(await f.run(() => getUpsertRoleInteractor().invoke({ ...input, name: "Changed" }))).toMatchObject({
      ok: false,
    });
    expect(
      await f.run(() =>
        getUpsertRoleInteractor().invoke({
          ...input,
          name: "Stale",
          idempotencyKey: randomUUID(),
        }),
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.repo.getState())).toMatchObject({ revision: 2 });
  });

  it("role management refuses a duplicate role name as a conflict on the name", async () => {
    const f = await fixture();
    const { interactorFailureKind } = await import("@/core/validation/validation.utils");
    const first = roleInput({ name: "Duplicate check" });
    expect(await f.run(() => getUpsertRoleInteractor().invoke(first))).toMatchObject({ ok: true });

    const duplicate = await f.run(() =>
      getUpsertRoleInteractor().invoke(roleInput({ name: "Duplicate check", expectedRevision: 2 })),
    );
    if (duplicate.ok) throw new Error("A duplicate role name was saved");
    expect(interactorFailureKind(duplicate.error)).toBe("conflict");
    expect(duplicate.error.issues).toEqual([
      expect.objectContaining({ path: ["name"], params: expect.objectContaining({ error: "roleNameTaken" }) }),
    ]);
    expect(
      await f.run(() => prisma.userRole.count({ where: { companyId: f.company.id, name: "Duplicate check" } })),
    ).toBe(1);
  });

  it("role management rejects cross-workspace references and rolls back invalid grants", async () => {
    const f = await fixture();
    const other = await fixture();
    for (const invalid of [
      { id: other.memberRole.id },
      { recordGrants: [{ typeId: other.id("contact"), actions: ["readAll"] }] },
      { recordGrants: [{ typeId: f.id("lineItem"), actions: ["readAll"] }] },
    ])
      expect(await f.run(() => getUpsertRoleInteractor().invoke(roleInput(invalid)))).toMatchObject({ ok: false });

    expect(await f.run(() => getGetRoleEditorInteractor().invoke({ id: other.memberRole.id }))).toMatchObject({
      ok: false,
    });
    expect(await f.run(() => prisma.userRole.count({ where: { companyId: f.company.id } }))).toBe(2);
    expect(await f.run(() => f.repo.getState())).toMatchObject({ revision: 1 });
  });

  it("role management rechecks revocation and protects own, system and assigned roles", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.rolePermission.createMany({
        data: ["create", "update", "delete"].map((action) => ({
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "users" as const,
          action: action as "create" | "update" | "delete",
        })),
      }),
    );
    expect(
      await f.run(() => getUpsertRoleInteractor().invoke(roleInput({ id: f.memberRole.id })), f.member),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => getUpsertRoleInteractor().invoke(roleInput({ id: f.role.id })), f.member)).toMatchObject({
      ok: false,
    });
    expect(
      await f.run(() =>
        getDeleteRoleInteractor().invoke({
          id: f.memberRole.id,
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
        }),
      ),
    ).toMatchObject({ ok: false });
    const cached = createMockUser({
      ...f.member,
      role: {
        ...f.memberRole,
        permissions: ["create", "update", "delete"].map((action) => ({
          id: randomUUID(),
          resource: "users" as const,
          action: action as "create" | "update" | "delete",
        })),
      },
    });
    await f.run(() =>
      prisma.rolePermission.deleteMany({
        where: { companyId: f.company.id, roleId: f.memberRole.id },
      }),
    );
    expect(await f.run(() => getUpsertRoleInteractor().invoke(roleInput()), cached)).toMatchObject({ ok: false });
    expect(
      await f.run(
        () =>
          getDeleteRoleInteractor().invoke({
            id: f.memberRole.id,
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
          }),
        cached,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.repo.getState())).toMatchObject({ revision: 1 });
  });

  it("role management requires the specific Members & Roles action for create, edit and delete", async () => {
    const f = await fixture();
    const target = await f.run(() => getUpsertRoleInteractor().invoke(roleInput({ name: "Target" })));
    if (!target.ok) throw target.error;
    const grantOnly = (action: "create" | "update" | "delete") =>
      f.run(async () => {
        await prisma.rolePermission.deleteMany({ where: { companyId: f.company.id, roleId: f.memberRole.id } });
        await prisma.rolePermission.createMany({
          data: [action, "readOwn" as const].map((granted) => ({
            companyId: f.company.id,
            roleId: f.memberRole.id,
            resource: "users" as const,
            action: granted,
          })),
        });
      });
    const revision = async () => (await f.run(() => f.repo.getState()))?.revision ?? 0;
    const edit = async () =>
      f.run(
        async () =>
          getUpsertRoleInteractor().invoke(
            roleInput({ id: target.data.role.id, name: `Target ${randomUUID()}`, expectedRevision: await revision() }),
          ),
        f.member,
      );
    const create = async () =>
      f.run(
        async () =>
          getUpsertRoleInteractor().invoke(
            roleInput({ name: `New ${randomUUID()}`, expectedRevision: await revision() }),
          ),
        f.member,
      );
    const remove = async (id: string) =>
      f.run(
        async () =>
          getDeleteRoleInteractor().invoke({ id, expectedRevision: await revision(), idempotencyKey: randomUUID() }),
        f.member,
      );

    await grantOnly("create");
    const created = await create();
    expect(created).toMatchObject({ ok: true });
    expect(await edit()).toMatchObject({ ok: false });
    expect(await remove(target.data.role.id)).toMatchObject({ ok: false });

    await grantOnly("update");
    expect(await edit()).toMatchObject({ ok: true });
    expect(await create()).toMatchObject({ ok: false });
    expect(await remove(target.data.role.id)).toMatchObject({ ok: false });

    await grantOnly("delete");
    expect(await create()).toMatchObject({ ok: false });
    expect(await edit()).toMatchObject({ ok: false });
    expect(await remove(target.data.role.id)).toMatchObject({ ok: true });
  });

  it("role management prevents preset dangling references and deletes with retry protection", async () => {
    const f = await fixture();
    const created = await f.run(() => getUpsertRoleInteractor().invoke(roleInput()));
    if (!created.ok) throw created.error;
    const id = created.data.role.id;
    const preset = {
      id: randomUUID(),
      label: "Sales access",
      archived: false,
      grants: [{ roleId: id, actions: ["readOwn" as const] }],
    };
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putAccessPreset", preset }],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => getGetRoleEditorInteractor().invoke({ id }))).toMatchObject({
      ok: true,
      data: { canDelete: false },
    });
    const blocked = await f.run(() =>
      getDeleteRoleInteractor().invoke({
        id,
        expectedRevision: 3,
        idempotencyKey: randomUUID(),
      }),
    );
    expect(blocked).toMatchObject({ ok: false });
    if (!blocked.ok) {
      expect(blocked.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            params: expect.objectContaining({ error: "roleAccessPresetInUse" }),
          }),
        ]),
      );
    }
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 3,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putAccessPreset", preset: { ...preset, grants: [] } }],
        }),
      ),
    ).toMatchObject({ ok: true });
    const deletion = { id, expectedRevision: 4, idempotencyKey: randomUUID() };
    expect(await f.run(() => getDeleteRoleInteractor().invoke(deletion))).toEqual({ ok: true, data: id });
    expect(await f.run(() => getDeleteRoleInteractor().invoke(deletion))).toEqual({ ok: true, data: id });
    expect(await f.run(() => f.repo.getState())).toMatchObject({ revision: 5 });
    expect(
      await f.run(() =>
        prisma.eventLog.count({
          where: {
            companyId: f.company.id,
            subjectId: id,
            kind: "role.deleted",
          },
        }),
      ),
    ).toBe(1);
  });

  it("role management pauses writes during staged work and rolls back failures after grant writes", async () => {
    const f = await fixture();
    const input = roleInput({
      recordGrants: [{ typeId: f.id("task"), actions: ["readOwn"] }],
    });
    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "configuration",
          expectedRevision: 1,
          request: {},
        }),
      ),
    );
    expect(await f.run(() => getUpsertRoleInteractor().invoke(input))).toMatchObject({ ok: false });
    expect(await f.run(() => getGetRoleEditorInteractor().invoke({}))).toMatchObject({ ok: true });
    expect(await f.run(() => f.cancel.invoke({ operationId }))).toMatchObject({
      ok: true,
    });
    const events = getEventService();
    vi.spyOn(events, "publish").mockRejectedValue(new Error("Simulated audit failure"));
    const service = new RoleManagementService(
      new PrismaRoleRepo(new PrismaBillingUsageRepo()),
      f.repo,
      f.policy,
      new RecordConfigurationService(f.repo),
      new RecordConfigurationWriter(f.repo, new RecordCalculationService(f.repo), getWebhookPauseNotifier()),
      events,
    );
    await expect(f.run(() => service.upsert(input))).rejects.toThrow("Simulated audit failure");
    expect(
      await f.run(() =>
        prisma.userRole.count({
          where: { companyId: f.company.id, name: input.name },
        }),
      ),
    ).toBe(0);
    expect(await f.run(() => f.repo.getGrants())).toEqual([]);
    expect(await f.run(() => f.repo.receipt(input.idempotencyKey, f.admin.id))).toBeNull();
    expect(await f.run(() => f.repo.getState())).toMatchObject({ revision: 1 });
    expect(
      await f.run(() =>
        prisma.recordSchemaRevision.count({
          where: { companyId: f.company.id },
        }),
      ),
    ).toBe(1);
    expect(await f.run(() => getUpsertRoleInteractor().invoke(input))).toMatchObject({
      ok: true,
      data: { schemaRevision: 2 },
    });
  });

  it("role management uses the production MCP path for discovery, creation and safe retries", async () => {
    const f = await fixture();
    expect(await f.run(() => executeMcpTool(manageRolesTool, [{ action: "read" }]))).toMatchObject({
      ok: true,
      structuredContent: { result: { schemaRevision: 1, canEdit: true } },
    });
    const request = {
      action: "save",
      role: roleInput({
        recordGrants: [{ typeId: f.id("organization"), actions: ["readAll"] }],
      }),
    };
    const first = await f.run(() => executeMcpTool(manageRolesTool, [request]));
    expect(first).toMatchObject({
      ok: true,
      structuredContent: {
        result: {
          schemaRevision: 2,
          role: { recordGrants: request.role.recordGrants },
        },
      },
    });
    expect(await f.run(() => executeMcpTool(manageRolesTool, [request]))).toEqual(first);
    expect(
      await f.run(
        () =>
          executeMcpTool(manageRolesTool, [
            {
              ...request,
              role: { ...request.role, idempotencyKey: randomUUID() },
            },
          ]),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(() =>
        prisma.userRole.count({
          where: { companyId: f.company.id, name: request.role.name },
        }),
      ),
    ).toBe(1);
  });

  it("registers an invited member as pending without writing a record, even while CRM writes are paused", async () => {
    const f = await fixture();
    const email = `${randomUUID()}@example.test`;
    const authUser = await runWithoutTenant(() =>
      prisma.authUser.create({
        data: { id: randomUUID(), email, name: "Invited Member" },
      }),
    );
    const notify = vi.fn().mockResolvedValue(undefined);
    afterResponseTasks.length = 0;
    const register = new RegisterUserInteractor(
      { sendNewUserNotificationEmail: notify } as never,
      new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
      getEventService(),
      {
        resolveAccountState: () =>
          Promise.resolve({
            state: "unregistered",
            emailVerified: true,
            sessionUser: { id: authUser.id, email },
          }),
      } as never,
      new PrismaCompanyRepo(new PrismaBillingUsageRepo()),
      createTestWorkspaceRegistration(),
    );
    const records = () => f.run(() => prisma.crmRecord.count({ where: { companyId: f.company.id } }));
    const before = await records();
    try {
      await f.run(() =>
        prisma.recordSchemaState.update({
          where: { companyId: f.company.id },
          data: { activeOperationId: randomUUID() },
        }),
      );
      expect(
        await register.invoke(
          { email, firstName: "Invited", lastName: "Member", agreeToTerms: true, avatarUrl: null },
          { target: { type: "invitation", companyId: f.company.id } },
        ),
      ).toEqual({ ok: true, data: { redirectTo: "/auth/pending" } });
      for (const task of afterResponseTasks.splice(0)) await task();
      expect(notify).toHaveBeenCalledTimes(1);
      expect(await runWithoutTenant(() => prisma.user.findFirstOrThrow({ where: { email } }))).toMatchObject({
        companyId: f.company.id,
        status: "pendingAuthorization",
      });
      expect(await records()).toBe(before);
    } finally {
      await f.run(() =>
        prisma.recordSchemaState.update({
          where: { companyId: f.company.id },
          data: { activeOperationId: null },
        }),
      );
      await runWithoutTenant(() => prisma.authUser.delete({ where: { id: authUser.id } }));
    }
  });

  it("counts members waiting for approval only for those who may approve them", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.subscription.create({
        data: { companyId: f.company.id, plan: "enterprise", status: "active" },
      }),
    );
    const applicant = (status: "pendingAuthorization" | "inactive") =>
      f.run(() =>
        prisma.user.create({
          data: {
            companyId: f.company.id,
            roleId: status === "pendingAuthorization" ? f.memberRole.id : null,
            firstName: "Pending",
            lastName: "Applicant",
            email: `${randomUUID()}@example.test`,
            status,
            ...(status === "inactive" ? { leftAt: new Date() } : {}),
          },
        }),
      );
    const pending = await applicant("pendingAuthorization");
    await applicant("inactive");
    const count = (as: typeof f.admin) => f.run(() => getCountPendingMembersInteractor().invoke(), as);
    const approver = createMockUser({
      ...f.member,
      role: {
        ...f.memberRole,
        permissions: [
          { id: randomUUID(), resource: "users", action: "readAll" },
          { id: randomUUID(), resource: "users", action: "update" },
        ],
      },
    });

    expect(await count(f.admin)).toEqual({ ok: true, data: 1 });
    expect(await count(approver)).toEqual({ ok: true, data: 1 });
    await expect(count(f.member)).rejects.toBeInstanceOf(ForbiddenError);
    expect(
      await f.run(() =>
        getAdminUpdateUserDetailsInteractor().invoke({ userId: pending.id, status: "active", roleId: f.memberRole.id }),
      ),
    ).toMatchObject({ ok: true, data: { status: "active" } });
    expect(await count(f.admin)).toEqual({ ok: true, data: 0 });
    expect(await f.run(() => prisma.crmRecord.count({ where: { companyId: f.company.id } }))).toBe(0);
  });

  it("deletes the Tasks list like any other list and restores it with its records from Trash", async () => {
    const f = await fixture();
    const task = await f.create("task", "Call the customer back");
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "delete", target: { kind: "type", id: f.id("task") } }],
        }),
      ),
    ).toMatchObject({ ok: true, data: { status: "completed" } });
    const deleted = await f.run(() => f.repo.getModel());
    expect(deleted.types.find((type) => type.id === f.id("task"))?.archived).toBe(true);
    expect(await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: f.id("task") })))).toMatchObject({
      ok: false,
    });
    const items = await f.run(() =>
      prisma.trashItem.findMany({ where: { companyId: f.company.id, kind: "list", targetId: f.id("task") } }),
    );
    expect(items).toHaveLength(1);

    expect(
      await f.run(() => getRestoreTrashInteractor().invoke({ itemIds: [recordInvariant(items[0]).id] })),
    ).toMatchObject({ ok: true });
    const restored = await f.run(() => f.repo.getModel());
    expect(restored.revision).toBeGreaterThan(deleted.revision);
    expect(restored.types.find((type) => type.id === f.id("task"))?.archived).toBe(false);
    expect(await f.value(task, "task.name")).toEqual({ state: "value", value: textValue("Call the customer back") });
    expect(
      await f.run(() =>
        prisma.trashItem.count({ where: { companyId: f.company.id, kind: "list", targetId: f.id("task") } }),
      ),
    ).toBe(0);
  });

  it("journals committed field, assignment and identity changes without duplicate or no-op events", async () => {
    const f = await fixture();
    const key = randomUUID();
    const mutation: RecordMutation = {
      action: "create",
      typeId: f.id("contact"),
      assignedUserIds: [f.admin.id],
      fields: [{ fieldId: f.id("contact.firstName"), value: textValue("Before") }],
      identities: [{ provider: "mail", value: "before@example.test" }],
    };
    const result = await f.mutation(mutation, f.admin, key);
    expect(result).toMatchObject({ ok: true });
    expect(await f.mutation(mutation, f.admin, key)).toEqual(result);
    const events = () =>
      f.run(() =>
        prisma.eventLog.findMany({
          where: { companyId: f.company.id },
          orderBy: { createdAt: "asc" },
        }),
      );
    const created = await events();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      kind: "record.created",
      actorId: f.admin.id,
      causeId: key,
    });
    const payload = RecordEventPayloadSchema.parse(created[0].payload);
    expect(payload).toMatchObject({
      beforeVersion: null,
      afterVersion: 1,
      assignments: { before: [], after: [f.admin.id] },
      identities: {
        before: [],
        after: [expect.objectContaining({ value: "before@example.test" })],
      },
    });
    const ref = payload.ref;
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: 1,
        fields: [{ fieldId: f.id("contact.firstName"), value: textValue("Before") }],
        assignedUserIds: [f.admin.id],
        identities: [{ provider: "mail", value: "before@example.test" }],
      }),
    ).toMatchObject({ ok: true });
    expect(await events()).toHaveLength(1);
    const updateKey = randomUUID();
    const update: RecordMutation = {
      action: "update",
      ref,
      expectedVersion: (await f.readRecord(ref)).version,
      fields: [{ fieldId: f.id("contact.firstName"), value: textValue("After") }],
      assignedUserIds: [f.member.id],
      identities: [{ provider: "mail", value: "after@example.test" }],
    };
    const updated = await runInCausation({ routineDepth: 1 }, () => f.mutation(update, f.admin, updateKey));
    expect(updated).toMatchObject({ ok: true });
    expect(await f.mutation(update, f.admin, updateKey)).toEqual(updated);
    const rows = await events();
    expect(rows).toHaveLength(2);
    expect(RecordEventPayloadSchema.parse(rows[1].payload)).toMatchObject({
      cause: { kind: "mutation", routineDepth: 1 },
      beforeVersion: 2,
      afterVersion: 3,
      changedFieldIds: expect.arrayContaining([f.id("contact.firstName")]),
      fields: expect.arrayContaining([
        {
          fieldId: f.id("contact.firstName"),
          before: expect.objectContaining({
            value: { state: "value", value: textValue("Before") },
          }),
          after: expect.objectContaining({
            value: { state: "value", value: textValue("After") },
          }),
        },
      ]),
      assignments: { before: [f.admin.id], after: [f.member.id] },
      identities: {
        before: [expect.objectContaining({ value: "before@example.test" })],
        after: [expect.objectContaining({ value: "after@example.test" })],
      },
    });
    const denied = await f.mutation({ ...update, expectedVersion: 3, fields: [] }, f.member);
    expect(denied).toMatchObject({ ok: false });
    expect(await events()).toHaveLength(2);
  });

  it("persists custom-type timeline widgets with atomic versions, retries, current permissions and schema dependencies", async () => {
    const f = await fixture();
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "createType",
              reference: "$projects",
              label: "Project",
              pluralLabel: "Projects",
              description: "",
              icon: "folder",
              embedded: false,
              accessPresetId: null,
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const model = await f.run(() => f.repo.getModel());
    const type = recordInvariant(model.types.find((type) => type.pluralLabel === "Projects"));
    const created = await f.mutation(
      {
        action: "create",
        typeId: type.id,
        fields: [{ fieldId: recordInvariant(type.primaryFieldId), value: textValue("Launch") }],
      },
      f.admin,
      randomUUID(),
      2,
    );
    if (!created.ok || created.data.status !== "completed") throw new Error("Project creation failed");
    const ref = recordInvariant(created.data.refs[0]);
    const input = {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      name: "Project history",
      isTemplate: true,
      displayOptions: { showFilters: false },
      activityQuery: RecordActivityQuerySchema.parse({
        scope: { typeIds: [type.id], records: [] },
        kinds: ["record"],
        filters: [
          {
            kind: "record",
            typeId: type.id,
            operator: "in",
            recordIds: [ref.recordId],
          },
        ],
      }),
    };
    const saved = await f.run(() => f.writeActivityWidget.invoke(input));
    expect(saved, JSON.stringify(saved)).toMatchObject({
      ok: true,
      data: {
        kind: "activityTimeline",
        version: 1,
        data: { items: [{ kind: "record" }] },
      },
    });
    if (!saved.ok) throw new Error("Timeline save failed");
    expect(await f.run(() => f.writeActivityWidget.invoke(input))).toEqual(saved);
    expect(await f.run(() => f.writeActivityWidget.invoke({ ...input, name: "Different" }))).toMatchObject({
      ok: false,
    });
    expect(await f.run(() => prisma.widget.count({ where: { companyId: f.company.id } }))).toBe(1);
    const shared = await f.run(
      () => f.activityWidgets.findReadableRecordWidget("activityTimeline", saved.data.id),
      f.member,
    );
    expect(shared).not.toBeNull();
    expect(await f.run(() => f.activityWidgetReader.read(recordInvariant(shared)), f.member)).toMatchObject({
      status: "unavailable",
      data: null,
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(type.id, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await prisma.rolePermission.create({
          data: {
            companyId: f.company.id,
            roleId: f.memberRole.id,
            resource: "activityLog",
            action: "readAll",
          },
        });
      }),
    );
    expect(await f.run(() => f.activityWidgetReader.read(recordInvariant(shared)), f.member)).toMatchObject({
      status: "ready",
      data: { items: [{ kind: "record" }] },
    });
    expect(
      await f.run(
        () =>
          f.writeActivityWidget.invoke({
            ...input,
            id: saved.data.id,
            expectedVersion: 1,
            idempotencyKey: randomUUID(),
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    const foreign = await fixture();
    expect(
      await foreign.run(() => foreign.activityWidgets.findReadableRecordWidget("activityTimeline", saved.data.id)),
    ).toBeNull();
    expect(
      await foreign.run(() =>
        foreign.writeActivityWidget.invoke({
          ...input,
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
        }),
      ),
    ).toMatchObject({ ok: false });
    const deletion = await f.run(() =>
      f.preview.invoke({
        expectedRevision: 2,
        idempotencyKey: randomUUID(),
        operations: [{ operation: "delete", target: { kind: "type", id: type.id } }],
      }),
    );
    expect(deletion, JSON.stringify(deletion)).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          blockers: [],
          cleaned: expect.arrayContaining([
            expect.objectContaining({
              effect: "widgetTrashed",
              consumer: expect.objectContaining({ id: saved.data.id }),
            }),
          ]),
        },
      },
    });
    const updates = await Promise.all(
      ["A", "B"].map((name) =>
        f.run(() =>
          f.writeActivityWidget.invoke({
            ...input,
            id: saved.data.id,
            expectedVersion: 1,
            idempotencyKey: randomUUID(),
            name,
          }),
        ),
      ),
    );
    expect(updates.filter((result) => result.ok)).toHaveLength(1);
    expect(await f.run(() => f.activityWidgets.findOwnedRecordWidget("activityTimeline", saved.data.id))).toMatchObject(
      { version: 2 },
    );
    expect(
      await f.run(() =>
        f.writeActivityWidget.invoke({
          ...input,
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
        }),
      ),
    ).toMatchObject({ ok: false });
  });

  it("provides a custom type's history through stable references with deterministic pagination", async () => {
    const f = await fixture();
    const configured = await f.run(() =>
      f.configure.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "createType",
            reference: "$projects",
            label: "Project",
            pluralLabel: "Projects",
            icon: "folder",
            description: "",
            embedded: false,
            accessPresetId: null,
          },
        ],
      }),
    );
    expect(configured, JSON.stringify(configured)).toMatchObject({ ok: true });
    const model = await f.run(() => f.repo.getModel());
    const type = recordInvariant(model.types.find((type) => type.pluralLabel === "Projects"));
    const created = await f.mutation(
      {
        action: "create",
        typeId: type.id,
        fields: [{ fieldId: recordInvariant(type.primaryFieldId), value: textValue("One") }],
      },
      f.admin,
      randomUUID(),
      2,
    );
    if (!created.ok || created.data.status !== "completed") throw new Error("Project fixture failed");
    const ref = recordInvariant(created.data.refs[0]);
    for (const name of ["Two", "Three", "Four"]) {
      expect(
        await f.mutation(
          {
            action: "update",
            ref,
            expectedVersion: (await f.readRecord(ref)).version,
            fields: [{ fieldId: recordInvariant(type.primaryFieldId), value: textValue(name) }],
          },
          f.admin,
          randomUUID(),
          2,
        ),
      ).toMatchObject({ ok: true });
    }
    await f.run(() =>
      prisma.eventLog.updateMany({
        where: { companyId: f.company.id, subjectTypeId: type.id },
        data: { createdAt: new Date("2020-01-01T00:00:00Z") },
      }),
    );
    const expected = await f.run(() =>
      prisma.eventLog.findMany({
        where: { companyId: f.company.id, subjectTypeId: type.id },
        orderBy: { id: "desc" },
      }),
    );
    const first = await f.timeline({
      scope: { records: [ref], typeIds: [] },
      kinds: ["record"],
      limit: 2,
    });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    expect(first.data.items.map((entry) => entry.id)).toEqual(expected.slice(0, 2).map((event) => event.id));
    expect(first.data.nextCursor).not.toBeNull();
    const second = await f.timeline({
      scope: { records: [ref], typeIds: [] },
      kinds: ["record"],
      limit: 2,
      cursor: first.data.nextCursor,
    });
    expect(second).toMatchObject({ ok: true, data: { nextCursor: null } });
    if (!second.ok) throw new Error("Second history page failed");
    expect(second.data.items.map((entry) => entry.id)).toEqual(expected.slice(2).map((event) => event.id));
    expect(first.data.items[0].records.primary).toMatchObject({
      ref,
      label: "Four",
    });
    expect(await f.timeline({ scope: { records: [ref], typeIds: [] } }, f.member)).toMatchObject({ ok: false });
    const other = await fixture();
    expect(await other.timeline({ scope: { records: [ref], typeIds: [] } })).toMatchObject({ ok: false });
  });

  it("reads deleted history only with workspace-wide type access and rejects nonexistent references", async () => {
    const f = await fixture();
    const ref = await f.create("organization", "Deleted record");
    await f.run(() =>
      prisma.recordTypeGrant.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          typeId: ref.typeId,
          actions: ["readOwn"],
        },
      }),
    );
    await f.run(() =>
      prisma.rolePermission.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "activityLog",
          action: "readAll",
        },
      }),
    );
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: (await f.readRecord(ref)).version,
        fields: [],
        assignedUserIds: [f.member.id],
      }),
    ).toMatchObject({ ok: true });
    expect(await f.timeline({ scope: { records: [ref], typeIds: [] }, kinds: ["record"] }, f.member)).toMatchObject({
      ok: true,
    });
    expect(
      await f.mutation({
        action: "delete",
        ref,
        expectedVersion: (await f.readRecord(ref)).version,
      }),
    ).toMatchObject({ ok: true });
    const deleted = await f.timeline({
      scope: { records: [ref], typeIds: [] },
      kinds: ["record"],
    });
    expect(deleted, JSON.stringify(deleted)).toMatchObject({ ok: true });
    if (!deleted.ok) throw new Error("Deleted history failed");
    expect(deleted.data.items.some((item) => item.kind === "record" && item.event === "record.deleted")).toBe(true);
    expect(await f.timeline({ scope: { records: [ref], typeIds: [] }, kinds: ["record"] }, f.member)).toMatchObject({
      ok: false,
    });
    await f.run(() =>
      prisma.recordTypeGrant.updateMany({
        where: { companyId: f.company.id, roleId: f.memberRole.id },
        data: { actions: ["readAll"] },
      }),
    );
    expect(await f.timeline({ scope: { records: [ref], typeIds: [] }, kinds: ["record"] }, f.member)).toMatchObject({
      ok: true,
    });
    const global = await f.timeline({ kinds: ["record"] }, f.member);
    expect(
      global.ok && global.data.items.some((item) => item.kind === "record" && item.event === "record.deleted"),
    ).toBe(true);
    expect(
      await f.timeline({
        scope: { records: [{ ...ref, recordId: randomUUID() }], typeIds: [] },
      }),
    ).toMatchObject({
      ok: false,
    });
    const other = await fixture();
    expect(await other.timeline({ scope: { records: [ref], typeIds: [] } })).toMatchObject({ ok: false });
  });

  it("withdraws historical summary exposure when publication is revoked or its dependencies change", async () => {
    const f = await fixture();
    const service = await f.create("service", "Private price", [["service.amount", decimal("1000")]]);
    const deal = await f.create("deal", "Published total", [
      ["deal.stage", { kind: "select", value: f.id("deal.stage.proposal") }],
    ]);
    await f.create(
      "lineItem",
      "Item",
      [],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    await f.run(() =>
      prisma.recordTypeGrant.create({
        data: {
          companyId: f.company.id,
          typeId: deal.typeId,
          roleId: f.memberRole.id,
          actions: ["readAll"],
        },
      }),
    );
    const total = recordInvariant(f.model.fields.find((field) => field.id === f.id("deal.totalValue")));
    const publication = {
      operation: "publishSummary" as const,
      fieldId: total.id,
      published: true,
      dependencyHash: calculationDependencyHash(total, f.model),
    };
    expect(
      await f.run(
        () =>
          f.configure.invoke({
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            operations: [publication],
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    const preview = await f.run(() =>
      f.preview.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [publication],
      }),
    );
    expect(preview, JSON.stringify(preview)).toMatchObject({
      ok: true,
      data: { valid: true },
    });
    const published = await f.run(() =>
      f.configure.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [publication],
      }),
    );
    expect(published, JSON.stringify(published)).toMatchObject({ ok: true });
    const causeId = randomUUID();
    expect(
      await f.mutation(
        {
          action: "update",
          ref: service,
          expectedVersion: (await f.readRecord(service)).version,
          fields: [{ fieldId: f.id("service.amount"), value: decimal("1200") }],
        },
        f.admin,
        causeId,
        2,
      ),
    ).toMatchObject({ ok: true });
    const row = await f.run(() =>
      prisma.eventLog.findFirstOrThrow({
        where: {
          companyId: f.company.id,
          subjectTypeId: deal.typeId,
          subjectId: deal.recordId,
          causeId,
        },
      }),
    );
    const payload = RecordEventPayloadSchema.parse(row.payload);
    const read = (model: typeof f.model) =>
      f.run(async () => new RecordHistoryReader(f.repo).redact(payload, model, await f.policy.load()), f.member);
    const model = await f.run(() => f.repo.getModel());
    const visible = await read(model);
    expect(visible?.fields.find((field) => field.fieldId === total.id)).toMatchObject({
      before: { value: { state: "value", value: decimal("1000") } },
      after: { value: { state: "value", value: decimal("1200") } },
    });
    expect(visible?.fields.find((field) => field.fieldId === f.id("deal.weightedValue"))).toMatchObject({
      after: { value: { state: "value", value: decimal("720") } },
    });
    const expanded = structuredClone(model);
    recordInvariant(expanded.fields.find((field) => field.id === f.id("lineItem.amount"))).behavior = {
      kind: "formula",
      expression: { kind: "field", fieldId: f.id("lineItem.savedPrice") },
    };
    expect((await read(expanded))?.fields.find((field) => field.fieldId === total.id)).toMatchObject({
      after: { value: { state: "restricted" } },
    });
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [{ ...publication, published: false }],
        }),
      ),
    ).toMatchObject({ ok: true });
    const revoked = await read(await f.run(() => f.repo.getModel()));
    for (const fieldId of [total.id, f.id("deal.weightedValue")]) {
      expect(revoked?.fields.find((field) => field.fieldId === fieldId)).toMatchObject({
        after: { value: { state: "restricted" } },
      });
    }
    expect(JSON.stringify(revoked)).not.toContain(service.recordId);
  });

  it("journals relationship changes from both ends and cascading deletions with their previous values", async () => {
    const f = await fixture();
    const service = await f.create("service", "Catalog", [["service.amount", decimal("100")]]);
    const deal = await f.create("deal", "Offer");
    const line = await f.create(
      "lineItem",
      "Item",
      [["lineItem.quantity", decimal("2", null)]],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    const key = randomUUID();
    expect(
      await f.mutation(
        {
          action: "delete",
          ref: deal,
          expectedVersion: (await f.readRecord(deal)).version,
        },
        f.admin,
        key,
      ),
    ).toMatchObject({ ok: true });
    const events = await f.run(() =>
      prisma.eventLog.findMany({
        where: { companyId: f.company.id, causeId: key },
      }),
    );
    expect(events.map((event) => [event.subjectTypeId, event.subjectId, event.kind])).toEqual(
      expect.arrayContaining([
        [deal.typeId, deal.recordId, "record.deleted"],
        [line.typeId, line.recordId, "record.deleted"],
        [service.typeId, service.recordId, "record.updated"],
      ]),
    );
    const deleted = RecordEventPayloadSchema.parse(
      recordInvariant(events.find((event) => event.subjectId === deal.recordId)).payload,
    );
    expect(deleted.afterVersion).toBeNull();
    expect(deleted.fields.find((field) => field.fieldId === f.id("deal.totalValue"))).toMatchObject({
      before: { value: { state: "value", value: decimal("200") } },
      after: null,
    });
    const surviving = RecordEventPayloadSchema.parse(
      recordInvariant(events.find((event) => event.subjectId === service.recordId)).payload,
    );
    expect(surviving.links).toEqual([
      {
        relationId: f.id("lineItem.service"),
        source: line,
        target: service,
        before: true,
        after: false,
      },
    ]);
    expect(surviving.fields).toEqual([]);
  });

  it("preserves person channel identity, normalizes values, and makes duplicate retries atomic", async () => {
    const f = await fixture();
    const request: RecordMutation = {
      action: "create",
      typeId: f.id("contact"),
      fields: [{ fieldId: f.id("contact.firstName"), value: textValue("Person") }],
      identities: [
        { provider: "mail", value: "Person@Example.test" },
        {
          provider: "linkedin",
          value: "person",
          messagingId: "urn:provider-person",
        },
      ],
    };
    const key = randomUUID();
    const first = await f.mutation(request, f.admin, key);
    expect(first).toMatchObject({ ok: true, data: { status: "completed" } });
    if (!first.ok || first.data.status !== "completed") throw new Error("Person was not created");
    const ref = recordInvariant(first.data.refs[0]);
    const record = await f.readRecord(ref);
    expect(record.identities).toHaveLength(2);
    expect(record.identities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          value: "person@example.test",
          channelClass: "email",
        }),
      ]),
    );
    expect(await f.mutation(request, f.admin, key)).toEqual(first);
    expect((await f.readRecord(ref)).identities).toEqual(record.identities);
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: record.version,
        fields: [],
        identities: request.identities,
      }),
    ).toMatchObject({ ok: true });
    expect((await f.readRecord(ref)).identities).toEqual(record.identities);
    expect(
      await f.mutation({
        ...request,
        identities: [{ provider: "outlook", value: "person@example.test" }],
      }),
    ).toMatchObject({
      ok: true,
    });
    expect(
      await f.mutation({
        ...request,
        identities: [{ provider: "linkedin", value: "urn:provider-person" }],
      }),
    ).toMatchObject({
      ok: true,
    });
    const count = await f.run(() => f.repo.countRecordsCompanyWide([ref.typeId]));
    expect(count).toBe(3);
    const fresh = await f.readRecord(ref);
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: fresh.version,
        fields: [],
        identities: [],
      }),
    ).toMatchObject({ ok: true });
    expect((await f.readRecord(ref)).identities).toEqual([]);
  });

  it("shares one indexed channel across types, hides restricted associations, and deletes the identity after its last association", async () => {
    const f = await fixture();
    const organizationTypeId = f.id("organization");
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [channelsFieldOperation(organizationTypeId)],
        }),
      ),
    ).toMatchObject({ ok: true, data: { schemaRevision: 2 } });
    const make = async (typeId: string, provider: "mail" | "outlook", displayName: string) => {
      const result = await f.mutation(
        {
          action: "create",
          typeId,
          fields:
            typeId === organizationTypeId
              ? [
                  {
                    fieldId: f.id("organization.name"),
                    value: textValue("Shared organization"),
                  },
                ]
              : [],
          identities: [{ provider, value: "shared@example.test", displayName }],
        },
        f.admin,
        randomUUID(),
        2,
      );
      if (!result.ok || result.data.status !== "completed") throw new Error("Shared channel fixture failed");
      return recordInvariant(result.data.refs.find((ref) => ref.typeId === typeId));
    };
    const contact = await make(f.id("contact"), "mail", "Original identity");
    const organization = await make(organizationTypeId, "outlook", "Must not overwrite");
    const contactIdentity = recordInvariant((await f.readRecord(contact)).identities?.[0]);
    expect((await f.readRecord(organization)).identities?.[0]).toEqual(contactIdentity);
    expect(contactIdentity.displayName).toBe("Original identity");
    const reader = new RecordIdentityReader(f.repo, f.policy);
    const resolve = (as = f.admin) =>
      f.run(() => reader.resolve([{ provider: "google", value: "SHARED@example.test" }]), as);
    expect((await resolve())[0].records.map((record) => record.ref)).toEqual(
      expect.arrayContaining([contact, organization]),
    );
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(contact.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(contact, [f.member.id]);
      }),
    );
    expect((await resolve(f.member))[0].records.map((record) => record.ref)).toEqual([contact]);
    const unlink = async (ref: RecordRef) => {
      expect(
        await f.mutation(
          {
            action: "update",
            ref,
            expectedVersion: (await f.readRecord(ref)).version,
            fields: [],
            identities: [],
          },
          f.admin,
          randomUUID(),
          2,
        ),
      ).toMatchObject({ ok: true });
    };
    const channels = (value = "shared@example.test") =>
      f.run(() => f.repo.getIdentityChannelsCompanyWide([{ channelClass: "email", value }]));
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setIdentityResolutionCompanyWide(contactIdentity.id, {
          messagingId: "provider-alias@example.test",
          displayName: "Cached provider name",
          profileUrl: "https://example.test/cached",
        }),
      ),
    );
    await unlink(contact);
    expect((await resolve())[0].records.map((record) => record.ref)).toEqual([organization]);
    expect((await channels()).map((identity) => identity.id)).toEqual([contactIdentity.id]);
    await unlink(organization);
    expect((await resolve())[0].records).toEqual([]);
    expect(await channels()).toEqual([]);
    expect(await channels("provider-alias@example.test")).toEqual([]);
    expect(
      await runWithoutTenant(() =>
        prisma.recordIdentityKey.count({ where: { companyId: f.company.id, identityId: contactIdentity.id } }),
      ),
    ).toBe(0);
    expect(
      await f.mutation(
        {
          action: "update",
          ref: contact,
          expectedVersion: (await f.readRecord(contact)).version,
          fields: [],
          identities: [{ provider: "outlook", value: "shared@example.test" }],
        },
        f.admin,
        randomUUID(),
        2,
      ),
    ).toMatchObject({ ok: true });
    const relinked = recordInvariant((await f.readRecord(contact)).identities?.[0]);
    expect(relinked.id).not.toBe(contactIdentity.id);
    expect(relinked).toMatchObject({
      messagingId: null,
      displayName: null,
      profileUrl: null,
      aliases: ["shared@example.test"],
    });
    expect(
      await f.mutation(
        {
          action: "delete",
          ref: contact,
          expectedVersion: (await f.readRecord(contact)).version,
          permanent: true,
        },
        f.admin,
        randomUUID(),
        2,
      ),
    ).toMatchObject({ ok: true });
    expect((await resolve())[0].records).toEqual([]);
    expect(await channels()).toEqual([]);
  });

  it("deletes orphaned identities on direct and staged record deletion and unlinking, but not on type archive", async () => {
    const { createRecordStagingRepo } = await import("../record-staging");
    const f = await fixture();
    const typeId = f.id("contact");
    const created = await f.run(() =>
      f.configure.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "createType",
            reference: "$archivable",
            label: "Archivable",
            pluralLabel: "Archivables",
            description: "",
            icon: "list",
            embedded: false,
            accessPresetId: null,
          },
          channelsFieldOperation("$archivable"),
        ],
      }),
    );
    expect(created, JSON.stringify(created)).toMatchObject({ ok: true });
    const archivableModel = await f.run(() => f.repo.getModel());
    const archivableType = recordInvariant(archivableModel.types.find((item) => item.label === "Archivable"));
    const refs = Array.from({ length: 4 }, () => ({ typeId, recordId: randomUUID() }));
    const [shared, sharedPeer, stagedDeleted, stagedUnlinked] = refs;
    const archived = { typeId: archivableType.id, recordId: randomUUID() };
    const linkedin = (value: string) => ({
      provider: "linkedin" as const,
      value,
      messagingId: `urn:${value}`,
      displayName: `${value} cached name`,
      profileUrl: `https://example.test/${value}`,
    });
    await f.run(() =>
      runInTransaction(async () => {
        for (const ref of [...refs, archived]) await f.repo.create(ref, []);
        await f.repo.setIdentities(shared, [linkedin("shared")]);
        await f.repo.setIdentities(sharedPeer, [linkedin("shared")]);
        await f.repo.setIdentities(stagedDeleted, [linkedin("staged-deleted")]);
        await f.repo.setIdentities(stagedUnlinked, [linkedin("staged-unlinked")]);
        await f.repo.setIdentities(archived, [linkedin("archived")]);
      }),
    );
    const identity = async (value: string) =>
      (await f.run(() => f.repo.getIdentityChannelsCompanyWide([{ channelClass: "linkedin", value }])))[0];
    const keyCount = (identityId: string) =>
      runWithoutTenant(() => prisma.recordIdentityKey.count({ where: { companyId: f.company.id, identityId } }));
    const sharedIdentity = recordInvariant(await identity("shared"));

    await f.run(() => runInTransaction(() => f.repo.delete(shared)));
    expect(await identity("urn:shared")).toMatchObject({ id: sharedIdentity.id, displayName: "shared cached name" });
    await f.run(() => runInTransaction(() => f.repo.delete(sharedPeer)));
    expect(await identity("shared")).toBeUndefined();
    expect(await identity("urn:shared")).toBeUndefined();
    expect(await keyCount(sharedIdentity.id)).toBe(0);

    const stagedIds = [
      recordInvariant(await identity("staged-deleted")).id,
      recordInvariant(await identity("staged-unlinked")).id,
    ];
    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: archivableModel.revision,
          request: {},
        }),
      ),
    );
    const staged = createRecordStagingRepo(f.repo, operationId, f.company.id);
    await f.run(() =>
      runInTransaction(async () => {
        await staged.delete(stagedDeleted);
        await staged.setIdentities(stagedUnlinked, []);
      }),
    );
    expect(await identity("urn:staged-deleted")).toBeDefined();
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.publishStage(operationId, archivableModel.revision);
        await f.repo.updateOperation(operationId, { state: "completed" });
        await f.repo.clearOperationLock(operationId);
      }),
    );
    for (const value of ["staged-deleted", "urn:staged-deleted", "staged-unlinked", "urn:staged-unlinked"])
      expect(await identity(value)).toBeUndefined();
    for (const id of stagedIds) expect(await keyCount(id)).toBe(0);

    const archivedIdentity = recordInvariant(await identity("archived"));
    const archivedResult = await f.run(() =>
      f.configure.invoke({
        expectedRevision: archivableModel.revision,
        idempotencyKey: randomUUID(),
        operations: [{ operation: "delete", target: { kind: "type", id: archivableType.id } }],
      }),
    );
    expect(archivedResult, JSON.stringify(archivedResult)).toMatchObject({ ok: true });
    expect(await identity("urn:archived")).toEqual(archivedIdentity);
    expect(await f.run(() => f.repo.getIdentitiesCompanyWide(archived))).toEqual([archivedIdentity]);
  });

  it("lets schema managers enable Channels without granting record access and preserves associations across disabling", async () => {
    const f = await fixture();
    const typeId = f.id("organization");
    const channels = channelsFieldOperation(typeId);
    const change = (revision: number, lifecycle?: "delete" | "restore"): ConfigurationChange => ({
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      operations: lifecycle ? [{ operation: lifecycle, target: { kind: "field", id: channels.field.id } }] : [channels],
    });
    expect(await f.run(() => f.configure.run(change(1)), f.member)).toMatchObject({ ok: false });
    await runWithoutTenant(() =>
      prisma.rolePermission.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "dataModel",
          action: "update",
        },
      }),
    );
    expect(await f.run(() => f.configure.run(change(1)), f.member)).toMatchObject({
      ok: true,
      data: { schemaRevision: 2 },
    });
    const result = await f.mutation(
      {
        action: "create",
        typeId,
        fields: [
          {
            fieldId: f.id("organization.name"),
            value: textValue("Disabled organization"),
          },
        ],
        identities: [{ provider: "mail", value: "disabled@example.test" }],
      },
      f.admin,
      randomUUID(),
      2,
    );
    if (!result.ok || result.data.status !== "completed") throw new Error("Disabled channel fixture failed");
    const ref = recordInvariant(result.data.refs.find((ref) => ref.typeId === typeId));
    const identityId = (await f.readRecord(ref)).identities?.[0]?.id;
    const withChannels = await f.run(() =>
      f.query.invoke(RecordQuerySchema.parse({ typeId, includeIdentities: true })),
    );
    expect(withChannels).toMatchObject({ ok: true, data: { records: [{ ref, identities: [{ id: identityId }] }] } });
    const reader = new RecordIdentityReader(f.repo, f.policy);
    const resolve = (as = f.admin) =>
      f.run(() => reader.resolve([{ provider: "mail", value: "disabled@example.test" }]), as);
    expect((await resolve(f.member))[0].records).toEqual([]);
    expect(await f.run(() => f.configure.run(change(2, "delete")), f.member)).toMatchObject({
      ok: true,
      data: { schemaRevision: 3 },
    });
    expect((await resolve())[0].records).toEqual([]);
    expect((await f.readRecord(ref)).identities).toBeUndefined();
    const withoutChannels = await f.run(() =>
      f.query.invoke(RecordQuerySchema.parse({ typeId, includeIdentities: true })),
    );
    expect(withoutChannels).toMatchObject({ ok: false });
    expect((await f.run(() => f.repo.getIdentitiesCompanyWide(ref)))[0]?.id).toBe(identityId);
    expect(
      await f.mutation(
        {
          action: "update",
          ref,
          expectedVersion: (await f.readRecord(ref)).version,
          fields: [],
          identities: [],
        },
        f.admin,
        randomUUID(),
        3,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.configure.run(change(3, "restore")), f.member)).toMatchObject({
      ok: true,
      data: { schemaRevision: 4 },
    });
    expect((await resolve())[0].records[0]?.ref).toEqual(ref);
    expect((await f.readRecord(ref)).identities?.[0]?.id).toBe(identityId);
    expect(recordChannelsEnabled(await f.run(() => f.repo.getModel()), typeId)).toBe(true);
    const avatar = recordInvariant(f.model.capabilities.find((binding) => binding.kind === "avatar"));
    expect(
      await f.run(
        () =>
          f.configure.invoke({
            expectedRevision: 4,
            idempotencyKey: randomUUID(),
            operations: [
              {
                operation: "putCapability",
                capability: { ...avatar, fields: [] },
              },
            ],
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
  });

  it("offers existing Channels-enabled embedded records without offering parentless quick creation", async () => {
    const { GetIdentityRecordChoicesInteractor } = await import("../get-identity-record-choices.interactor");
    const f = await fixture();
    const service = await f.create("service", "Embedded catalog", [["service.amount", decimal("100")]]);
    const deal = await f.create("deal", "Embedded parent");
    const line = await f.create(
      "lineItem",
      "Embedded row",
      [["lineItem.quantity", decimal("1", null)]],
      [
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
      ],
    );
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [channelsFieldOperation(line.typeId)],
        }),
      ),
    ).toMatchObject({ ok: true, data: { schemaRevision: 2 } });
    const lookup = new GetIdentityRecordChoicesInteractor(f.repo, f.policy);
    for (const includeEmbedded of [false, true]) {
      const result = await f.run(() =>
        f.search.invoke(
          RecordSearchSchema.parse({
            searchTerm: "Embedded row",
            includeEmbedded,
          }),
        ),
      );
      if (!result.ok) throw result.error;
      expect(result.data.results.some((record) => record.ref.recordId === line.recordId)).toBe(includeEmbedded);
    }
    for (const input of [{ search: "Embedded row" }, { search: "", refs: [line] }]) {
      const result = await f.run(() => lookup.invoke(input));
      expect(result).toMatchObject({
        ok: true,
        data: {
          records: expect.arrayContaining([expect.objectContaining({ ref: line })]),
          schemaRevision: 2,
        },
      });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      expect(result.data.createTypes.map((type) => type.typeId)).not.toContain(line.typeId);
    }
  });

  it("stages shared identities once and publishes both associations together without rewriting registered metadata", async () => {
    const { createRecordStagingRepo } = await import("../record-staging");
    const f = await fixture();
    const first = { typeId: f.id("contact"), recordId: randomUUID() };
    const second = { typeId: first.typeId, recordId: randomUUID() };
    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.create(first, []);
        await f.repo.create(second, []);
        await f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: 1,
          request: {},
        });
      }),
    );
    const staged = createRecordStagingRepo(f.repo, operationId, f.company.id);
    await f.run(() =>
      runInTransaction(async () => {
        await staged.setIdentities(first, [
          {
            provider: "linkedin",
            value: "shared",
            messagingId: "urn:shared",
            displayName: "Registered name",
          },
        ]);
        await staged.setIdentities(second, [
          {
            provider: "linkedin",
            value: "urn:shared",
            displayName: "Overwrite attempt",
          },
        ]);
      }),
    );
    const canonical = recordInvariant((await f.run(() => staged.getIdentitiesCompanyWide(first)))[0]);
    expect((await f.run(() => staged.getIdentitiesCompanyWide(second)))[0]).toEqual(canonical);
    expect(await f.run(() => f.repo.getIdentitiesCompanyWide(first))).toEqual([]);
    expect(await f.run(() => f.repo.getIdentitiesCompanyWide(second))).toEqual([]);
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.publishStage(operationId, 1);
        await f.repo.updateOperation(operationId, { state: "completed" });
        await f.repo.clearOperationLock(operationId);
      }),
    );
    expect((await f.readRecord(first)).identities?.[0]).toMatchObject(canonical);
    expect((await f.readRecord(second)).identities?.[0]).toMatchObject(canonical);
    const owners = await f.run(() =>
      f.repo.getIdentityOwnersCompanyWide([{ channelClass: "linkedin", value: "urn:shared" }]),
    );
    expect(owners.map((owner) => owner.ref)).toEqual(expect.arrayContaining([first, second]));
    expect(new Set(owners.map((owner) => owner.identityId))).toEqual(new Set([canonical.id]));
    expect(
      await f.run(() =>
        f.repo.getIdentityOwnersCompanyWide([
          { channelClass: "linkedin", value: "urn:shared" },
          { channelClass: "linkedin", value: "urn:shared" },
        ]),
      ),
    ).toEqual(owners);
    expect(
      await f.run(() =>
        f.repo.getIdentityOwnersCompanyWide([{ channelClass: "linkedin", value: "urn:shared" }], [f.id("service")]),
      ),
    ).toEqual([]);
  });

  it("caps a many-alias identity join before hydrating owner rows", async () => {
    const f = await fixture();
    const ref = { typeId: f.id("contact"), recordId: randomUUID() };
    const extraIds = Array.from({ length: 20 }, () => randomUUID());
    const keys = Array.from({ length: 500 }, (_, index) => ({
      channelClass: "email",
      value: `owner-alias-${index}@example.test`,
    }));
    await f.run(() =>
      runInTransaction(async () => {
        const tx = transactionStorage.getStore()?.client as typeof prisma;
        await f.repo.create(ref, []);
        await f.repo.setIdentities(ref, [{ provider: "mail", value: keys[0].value }]);
        const identity = recordInvariant((await f.repo.getIdentitiesCompanyWide(ref))[0]);
        await tx.crmRecord.createMany({
          data: extraIds.map((id) => ({ companyId: f.company.id, typeId: ref.typeId, id })),
        });
        await tx.recordIdentityLink.createMany({
          data: extraIds.map((recordId) => ({
            companyId: f.company.id,
            identityId: identity.id,
            typeId: ref.typeId,
            recordId,
          })),
        });
        await tx.recordIdentityKey.createMany({
          data: keys.slice(1).map((key) => ({ ...key, companyId: f.company.id, identityId: identity.id })),
        });
      }),
    );
    expect(await f.run(() => f.repo.getIdentityOwnersCompanyWide(keys.slice(0, 1)))).toHaveLength(21);
    await expect(f.run(() => f.repo.getIdentityOwnersCompanyWide(keys))).rejects.toMatchObject({
      cause: { code: CustomErrorCode.recordCalculationBudget, failureKind: "conflict" },
    });
    expect(await f.run(() => f.repo.getIdentityOwnersCompanyWide(keys, [f.id("service")]))).toEqual([]);
  });

  it(
    "bounds display lookups of an identifier shared by over 10,000 records after applying readability",
    { timeout: 120000 },
    async () => {
      const f = await fixture();
      const typeId = f.id("contact");
      const owned = { typeId, recordId: randomUUID() };
      const key = { channelClass: "email", value: "heavily-shared@example.test" };
      await f.run(() =>
        runInTransaction(
          async () => {
            const tx = transactionStorage.getStore()?.client as typeof prisma;
            await f.repo.create(owned, [f.member.id]);
            await f.repo.setIdentities(owned, [{ provider: "mail", value: key.value }]);
            const identity = recordInvariant((await f.repo.getIdentitiesCompanyWide(owned))[0]);
            await tx.$executeRaw`INSERT INTO "CrmRecord" ("companyId", "typeId", id, "updatedAt")
          SELECT ${f.company.id}, ${typeId}, gen_random_uuid()::text, NOW() FROM generate_series(1, 10050)`;
            await tx.$executeRaw`INSERT INTO "RecordIdentityLink" ("companyId", "identityId", "typeId", "recordId")
          SELECT ${f.company.id}, ${identity.id}, record."typeId", record.id FROM "CrmRecord" record
          WHERE record."companyId" = ${f.company.id} AND record."typeId" = ${typeId}
          ON CONFLICT DO NOTHING`;
            await f.repo.setGrants(typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
          },
          { timeout: 60000 },
        ),
      );
      await prisma.$executeRaw`ANALYZE "CrmRecord", "RecordIdentityLink", "RecordAssignment"`;
      await expect(f.run(() => f.repo.getIdentityOwnersCompanyWide([key]))).rejects.toMatchObject({
        cause: { code: CustomErrorCode.recordCalculationBudget, failureKind: "conflict" },
      });
      const reader = new RecordIdentityReader(f.repo, f.policy);
      const resolve = (...args: Parameters<InstanceType<typeof RecordIdentityReader>["resolve"]>) =>
        runInTransaction(() => reader.resolve(...args), { timeout: 60000 });
      const lookup = { provider: "mail" as const, value: "Heavily-Shared@example.test" };
      const [display] = await f.run(() => resolve([lookup]));
      expect(display.records).toHaveLength(IDENTITY_MATCH_DISPLAY_LIMIT);
      expect(display.moreRecords).toBe(true);
      await expect(f.run(() => resolve([lookup], undefined, { complete: true }))).rejects.toMatchObject({
        cause: { code: CustomErrorCode.recordCalculationBudget },
      });
      const memberAccess = (await f.run(() => f.policy.load(), f.member)).access([typeId]);
      expect(
        (
          await f.run(() => f.repo.getIdentityOwnersCompanyWide([key], [typeId], { access: memberAccess }), f.member)
        ).map((owner) => owner.ref),
      ).toEqual([owned]);
      for (const options of [{}, { complete: true }]) {
        const [member] = await f.run(() => resolve([lookup], undefined, options), f.member);
        expect(member.records.map((record) => record.ref)).toEqual([owned]);
        expect(member.moreRecords).toBeUndefined();
      }
    },
  );

  it("fills only missing provider metadata when start chat resolves a shared identity", async () => {
    const { StartChatRecordChannelRepo } = await import("../start-chat-record-channel.repository");
    const f = await fixture();
    const first = { typeId: f.id("contact"), recordId: randomUUID() };
    const second = { typeId: first.typeId, recordId: randomUUID() };
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.create(first, []);
        await f.repo.create(second, []);
        await f.repo.setIdentities(first, [
          { provider: "linkedin", value: "shared-chat", displayName: "Registered name" },
        ]);
        await f.repo.setIdentities(second, [{ provider: "linkedin", value: "shared-chat" }]);
      }),
    );
    const identity = recordInvariant((await f.run(() => f.repo.getIdentitiesCompanyWide(second)))[0]);
    const versions = [(await f.readRecord(first)).version, (await f.readRecord(second)).version];
    const channels = new StartChatRecordChannelRepo(f.repo);
    const save = (messagingId: string, displayName: string | null, profileUrl: string | null) =>
      f.run(() => channels.setIdentityResolutionCompanyWide(identity.id, { messagingId, displayName, profileUrl }));
    const current = async () => recordInvariant((await f.run(() => f.repo.getIdentitiesCompanyWide(first)))[0]);
    await save("urn:resolved-chat", "Provider name", "https://example.test/resolved");
    expect(await current()).toMatchObject({
      messagingId: "urn:resolved-chat",
      displayName: "Registered name",
      profileUrl: "https://example.test/resolved",
    });
    await save("urn:other-chat", "Other name", "https://example.test/other");
    expect(await current()).toMatchObject({
      messagingId: "urn:resolved-chat",
      displayName: "Registered name",
      profileUrl: "https://example.test/resolved",
    });
    expect(
      await f.run(() => f.repo.getIdentityChannelsCompanyWide([{ channelClass: "linkedin", value: "urn:other-chat" }])),
    ).toEqual([]);
    expect([(await f.readRecord(first)).version, (await f.readRecord(second)).version]).toEqual(versions);
  });

  it("preserves personal detail choices across configuration changes and pins nothing without them", async () => {
    const f = await fixture();
    const type = recordInvariant(f.model.types.find((type) => type.id === f.id("organization")));
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(type.id, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    const read = (as = f.admin) => f.run(() => f.readLayout.invoke({ typeId: type.id }), as);
    expect(await read()).toMatchObject({
      ok: true,
      data: { hasPersonalization: false, layout: { pinnedFields: [] } },
    });
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: { ...type, description: "Companies we work with" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await read(f.member)).toMatchObject({
      ok: true,
      data: { hasPersonalization: false, layout: { pinnedFields: [], hiddenFields: [], fieldOrder: [] } },
    });
    const layout = {
      pinnedFields: [],
      hiddenFields: ["system:createdAt"],
      fieldOrder: [recordInvariant(type.primaryFieldId), "system:updatedAt"],
    };
    const request = {
      typeId: type.id,
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      layout,
    };
    const saved = await f.run(() => f.saveLayout.invoke(request), f.member);
    expect(saved).toMatchObject({
      ok: true,
      data: { hasPersonalization: true, layout },
    });
    expect(await f.run(() => f.saveLayout.invoke(request), f.member)).toEqual(saved);
    expect(await f.run(() => f.saveLayout.invoke({ ...request, layout: null }), f.member)).toMatchObject({ ok: false });
    expect(await read()).toMatchObject({
      ok: true,
      data: { hasPersonalization: false },
    });
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: { ...type, description: "Organisations we work with" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await read(f.member)).toMatchObject({
      ok: true,
      data: { schemaRevision: 3, layout },
    });
    expect(await f.run(() => f.saveLayout.invoke(request), f.member)).toEqual(saved);
    expect(
      await f.run(() => f.saveLayout.invoke({ ...request, idempotencyKey: randomUUID() }), f.member),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(
        () =>
          f.saveLayout.invoke({
            typeId: type.id,
            expectedRevision: 3,
            idempotencyKey: randomUUID(),
            layout: null,
          }),
        f.member,
      ),
    ).toMatchObject({
      ok: true,
      data: {
        hasPersonalization: false,
        layout: {
          pinnedFields: [],
          hiddenFields: [],
          fieldOrder: [],
        },
      },
    });
    const stored = await runWithoutTenant(() => prisma.p13n.findMany({ where: { companyId: f.company.id } }));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      userId: f.member.id,
      p13nId: `record-detail:${type.id}`,
      detailOptions: null,
    });
    const editor = await f.run(() => f.editor.invoke({ typeId: type.id }), f.member);
    expect(editor).toMatchObject({
      ok: true,
      data: {
        detailLayout: {
          hasPersonalization: false,
          layout: { pinnedFields: [] },
        },
      },
    });
  });

  it("shares validated detail preferences with MCP and protects referenced fields and revoked access", async () => {
    const f = await fixture();
    const foreign = await fixture();
    const typeId = f.id("organization");
    const field = {
      id: randomUUID(),
      typeId,
      label: "Nickname",
      valueType: "text" as const,
      behavior: { kind: "input" as const },
      archived: false,
      required: false,
      multiple: false,
      position: 20,
      options: [],
    };
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putField", field }],
        }),
      ),
    ).toMatchObject({ ok: true });
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    const layout = {
      pinnedFields: [field.id],
      hiddenFields: [],
      fieldOrder: [field.id],
    };
    const request = {
      action: "save",
      typeId,
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      layout,
    };
    expect(await f.run(() => executeMcpTool(manageRecordDetailLayoutTool, [request]), f.member)).toMatchObject({
      ok: true,
      structuredContent: { hasPersonalization: true, layout },
    });
    expect(await f.run(() => f.readLayout.invoke({ typeId }), f.member)).toMatchObject({ ok: true, data: { layout } });
    for (const pinnedFields of [[field.id, field.id], [foreign.id("organization.name")], [f.id("service.name")]]) {
      expect(
        await f.run(
          () =>
            f.saveLayout.invoke({
              typeId,
              expectedRevision: 2,
              idempotencyKey: randomUUID(),
              layout: { ...layout, pinnedFields },
            }),
          f.member,
        ),
      ).toMatchObject({ ok: false });
    }
    expect(await foreign.run(() => foreign.readLayout.invoke({ typeId }))).toMatchObject({ ok: false });
    expect(
      await foreign.run(() =>
        foreign.saveLayout.invoke({
          typeId,
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          layout,
        }),
      ),
    ).toMatchObject({ ok: false });
    const archive = {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "delete" as const, target: { kind: "field" as const, id: field.id } }],
    };
    expect(await f.run(() => f.preview.invoke(archive))).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          blockers: [],
          cleaned: expect.arrayContaining([
            expect.objectContaining({ consumer: expect.objectContaining({ kind: "detailLayout", typeId }) }),
          ]),
        },
      },
    });
    await f.run(() => runInTransaction(() => f.repo.setGrants(typeId, [])));
    expect(await f.run(() => executeMcpTool(manageRecordDetailLayoutTool, [request]), f.member)).toMatchObject({
      ok: false,
    });
    expect(await f.run(() => f.readLayout.invoke({ typeId }), f.member)).toMatchObject({ ok: false });
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "configuration",
          expectedRevision: 2,
          request: {},
        }),
      ),
    );
    const reset = {
      action: "reset",
      typeId,
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
    };
    expect(await f.run(() => executeMcpTool(manageRecordDetailLayoutTool, [reset]), f.member)).toMatchObject({
      ok: false,
    });
    expect(await f.run(() => f.cancel.invoke({ operationId }))).toMatchObject({
      ok: true,
    });
    expect(await f.run(() => executeMcpTool(manageRecordDetailLayoutTool, [reset]), f.member)).toMatchObject({
      ok: true,
      structuredContent: { hasPersonalization: false },
    });
    expect(await f.run(() => f.configure.invoke(archive))).toMatchObject({
      ok: true,
    });
  });

  it("projects channel identities in one batch for only the accessible result page", async () => {
    const f = await fixture();
    const refs: RecordRef[] = [];
    for (const [index, name] of ["Alpha", "Beta", "Hidden"].entries()) {
      const result = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [{ fieldId: f.id("contact.firstName"), value: textValue(name) }],
        assignedUserIds: [index === 2 ? f.admin.id : f.member.id],
        identities: [{ provider: "mail", value: `${name.toLowerCase()}@example.test` }],
      });
      if (!result.ok || result.data.status !== "completed") throw new Error("Person was not created");
      refs.push(recordInvariant(result.data.refs[0]));
    }
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.id("contact"), [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    const batch = vi.spyOn(f.repo, "getRecordIdentitiesCompanyWide");
    const query = RecordQuerySchema.parse({
      typeId: f.id("contact"),
      includeIdentities: true,
      pageSize: 1,
      sort: [{ fieldId: f.id("contact.firstName"), direction: "asc" }],
    });
    const first = await f.run(() => f.query.invoke(query), f.member);
    expect(first).toMatchObject({
      ok: true,
      data: {
        total: 2,
        records: [{ ref: refs[0], identities: [{ value: "alpha@example.test" }] }],
      },
    });
    expect(batch).toHaveBeenCalledExactlyOnceWith(f.id("contact"), [refs[0].recordId]);
    const second = await f.run(() => f.query.invoke({ ...query, page: 2 }), f.member);
    expect(second).toMatchObject({
      ok: true,
      data: {
        records: [{ ref: refs[1], identities: [{ value: "beta@example.test" }] }],
      },
    });
    batch.mockClear();
    const omitted = await f.run(() => f.query.invoke({ ...query, includeIdentities: false }), f.member);
    if (!omitted.ok) throw new Error("Query failed");
    expect(omitted.data.records[0].identities).toBeUndefined();
    expect(batch).not.toHaveBeenCalled();
    expect(
      await f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: f.id("organization"),
            includeIdentities: true,
          }),
        ),
      ),
    ).toMatchObject({ ok: false });
    await f.run(() => runInTransaction(() => f.repo.setGrants(f.id("contact"), [])));
    expect(await f.run(() => f.query.invoke(query), f.member)).toMatchObject({
      ok: false,
    });
    expect(batch).not.toHaveBeenCalled();
  });

  it("redacts member names in every record reader without dropping assignment identities", async () => {
    const f = await fixture();
    const ref = await f.create("organization", "Shared company");
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: 1,
        fields: [],
        assignedUserIds: [f.admin.id, f.member.id],
      }),
    ).toMatchObject({ ok: true });
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(ref.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn", "update"] }]),
      ),
    );
    const assertReaders = async (visibleIds: string[]) => {
      const detail = await f.readRecord(ref, f.member);
      const listed = await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: ref.typeId })), f.member);
      const editor = await f.run(() => f.editor.invoke(ref), f.member);
      if (!listed.ok || !editor.ok || !editor.data.record) throw new Error("Readers failed");
      for (const record of [detail, listed.data.records[0], editor.data.record]) {
        expect(record.assignedUserIds.toSorted()).toEqual([f.admin.id, f.member.id].toSorted());
        expect(record.assignedUsers.map((user) => user.id).toSorted()).toEqual(visibleIds.toSorted());
      }
    };
    await assertReaders([]);
    const permission = await runWithoutTenant(() =>
      prisma.rolePermission.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "users",
          action: "readOwn",
        },
      }),
    );
    await assertReaders([f.member.id]);
    await runWithoutTenant(() =>
      prisma.rolePermission.update({
        where: { id: permission.id },
        data: { action: "readAll" },
      }),
    );
    await assertReaders([f.admin.id, f.member.id]);
    await runWithoutTenant(() => prisma.rolePermission.delete({ where: { id: permission.id } }));
    await assertReaders([]);
    expect(
      await f.mutation(
        {
          action: "update",
          ref,
          expectedVersion: 2,
          fields: [
            {
              fieldId: f.id("organization.name"),
              value: textValue("Updated company"),
            },
          ],
        },
        f.member,
      ),
    ).toMatchObject({ ok: true });
    await assertReaders([]);
  });

  it("deduplicates channel associations inside a payload and channels on unbound types", async () => {
    const f = await fixture();
    expect(
      await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [],
        identities: [
          { provider: "mail", value: "person@example.test" },
          { provider: "google", value: "PERSON@example.test" },
        ],
      }),
    ).toMatchObject({ ok: true });
    const ref = await f.create("organization", "Company");
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: 1,
        fields: [],
        identities: [{ provider: "mail", value: "person@example.test" }],
      }),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.repo.getIdentitiesCompanyWide(ref))).toEqual([]);
  });

  it("rechecks channel write access and isolates equal record IDs in different workspaces", async () => {
    const f = await fixture();
    const foreign = await fixture();
    const ref = { typeId: f.id("contact"), recordId: randomUUID() };
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.create(ref, [f.member.id]);
        await f.repo.setIdentities(ref, [{ provider: "mail", value: "private@example.test" }]);
        await f.repo.setGrants(ref.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn", "update"] }]);
      }),
    );
    expect((await f.readRecord(ref, f.member)).identities?.[0]?.value).toBe("private@example.test");
    await f.run(() => runInTransaction(() => f.repo.setGrants(ref.typeId, [])));
    expect(await f.run(() => f.read.invoke(ref), f.member)).toMatchObject({
      ok: false,
    });
    expect(
      await f.mutation(
        {
          action: "update",
          ref,
          expectedVersion: 1,
          fields: [],
          identities: [],
        },
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(await foreign.run(() => foreign.read.invoke(ref))).toMatchObject({
      ok: false,
    });
    const other = { typeId: foreign.id("contact"), recordId: ref.recordId };
    await foreign.run(() =>
      runInTransaction(async () => {
        await foreign.repo.create(other, [foreign.admin.id]);
        await foreign.repo.setIdentities(other, [{ provider: "mail", value: "private@example.test" }]);
      }),
    );
    expect(
      await f.run(() =>
        f.repo.getIdentityOwnersCompanyWide([{ channelClass: "email", value: "private@example.test" }]),
      ),
    ).toMatchObject([{ channelClass: "email", value: "private@example.test", ref }]);
    expect(
      await foreign.run(() =>
        foreign.repo.getIdentityOwnersCompanyWide([{ channelClass: "email", value: "private@example.test" }]),
      ),
    ).toMatchObject([{ channelClass: "email", value: "private@example.test", ref: other }]);
  });

  it("keeps staged channel edits invisible until atomic publication", async () => {
    const { createRecordStagingRepo } = await import("../record-staging");
    const f = await fixture();
    const ref = { typeId: f.id("contact"), recordId: randomUUID() };
    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.create(ref, [f.admin.id]);
        await f.repo.setIdentities(ref, [{ provider: "mail", value: "before@example.test" }]);
        await f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: 1,
          request: {},
        });
      }),
    );
    const staged = createRecordStagingRepo(f.repo, operationId, f.company.id);
    await f.run(() =>
      runInTransaction(() => staged.setIdentities(ref, [{ provider: "mail", value: "after@example.test" }])),
    );
    expect((await f.run(() => f.repo.getIdentitiesCompanyWide(ref)))[0]?.value).toBe("before@example.test");
    expect((await f.run(() => staged.getIdentitiesCompanyWide(ref)))[0]?.value).toBe("after@example.test");
    expect(
      await f.mutation({
        action: "update",
        ref,
        expectedVersion: 1,
        fields: [],
        identities: [],
      }),
    ).toMatchObject({
      ok: false,
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.publishStage(operationId, 1);
        await f.repo.updateOperation(operationId, { state: "completed" });
        await f.repo.clearOperationLock(operationId);
      }),
    );
    expect((await f.readRecord(ref)).identities?.[0]?.value).toBe("after@example.test");
    expect(
      await f.run(() => f.repo.getIdentityOwnersCompanyWide([{ channelClass: "email", value: "before@example.test" }])),
    ).toEqual([]);
    expect(
      await f.run(() => f.repo.getIdentityOwnersCompanyWide([{ channelClass: "email", value: "after@example.test" }])),
    ).toMatchObject([{ channelClass: "email", value: "after@example.test", ref }]);
  });

  it("checks channel availability without exposing a restricted owner or allowing stale record access", async () => {
    const { CheckRecordIdentityInteractor } = await import("../check-record-identity.interactor");
    const f = await fixture();
    const foreign = await fixture();
    const result = await f.mutation({
      action: "create",
      typeId: f.id("contact"),
      fields: [],
      identities: [{ provider: "mail", value: "claimed@example.test" }],
    });
    if (!result.ok || result.data.status !== "completed") throw new Error("Identity fixture failed");
    const ref = recordInvariant(result.data.refs[0]);
    const checker = new CheckRecordIdentityInteractor(
      f.repo,
      new RecordAccessPolicy(new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()), f.repo),
    );
    const input = {
      typeId: f.id("contact"),
      identity: { provider: "outlook" as const, value: "CLAIMED@example.test" },
    };
    expect(await f.run(() => checker.invoke({ ...input, recordId: ref.recordId }))).toMatchObject({ ok: true });
    const conflict = await f.run(() => checker.invoke(input));
    expect(conflict.ok).toBe(true);
    expect(JSON.stringify(conflict)).not.toContain(ref.recordId);
    expect(await f.run(() => checker.invoke({ ...input, typeId: foreign.id("contact") }))).toMatchObject({ ok: false });
    expect(await f.run(() => checker.invoke({ ...input, typeId: f.id("service") }))).toMatchObject({ ok: false });
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(ref.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn", "create", "update"] }]),
      ),
    );
    expect(failureStatus(await f.run(() => checker.invoke({ ...input, recordId: ref.recordId }), f.member))).toBe(403);
    expect(failureStatus(await f.run(() => checker.invoke({ ...input, recordId: randomUUID() }), f.member))).toBe(404);
    expect(await f.run(() => checker.invoke(input), f.member)).toMatchObject({
      ok: true,
    });
  });

  it("matches messaging identities through the capability and current record permissions after renaming", async () => {
    const { ResolveRecordIdentitiesInteractor } = await import("../resolve-record-identities.interactor");
    const f = await fixture();
    const result = await f.mutation({
      action: "create",
      typeId: f.id("contact"),
      fields: [
        {
          fieldId: f.id("contact.firstName"),
          value: textValue("Connected Person"),
        },
      ],
      identities: [{ provider: "google", value: "connected@example.test" }],
    });
    if (!result.ok || result.data.status !== "completed") throw new Error("Fixture person failed");
    const ref = recordInvariant(result.data.refs[0]);
    const resolverPolicy = new RecordAccessPolicy(
      new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
      f.repo,
    );
    const resolver = new ResolveRecordIdentitiesInteractor(
      resolverPolicy,
      new RecordIdentityReader(f.repo, resolverPolicy),
    );
    const resolve = () =>
      resolver.invoke({
        identifiers: [{ provider: "outlook", value: "CONNECTED@example.test" }],
      });
    expect(await f.run(resolve, f.member)).toMatchObject({
      ok: true,
      data: { matches: [{ records: [] }] },
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(ref.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(ref, [f.member.id]);
      }),
    );
    expect(await f.run(resolve, f.member)).toMatchObject({
      ok: true,
      data: {
        matches: [
          {
            provider: "outlook",
            value: "CONNECTED@example.test",
            records: [{ ref, title: "Connected Person" }],
          },
        ],
      },
    });
    const type = recordInvariant(f.model.types.find((type) => type.id === ref.typeId));
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: { ...type, label: "Person", pluralLabel: "People" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "connected@example.test" })), f.member),
    ).toMatchObject({
      ok: true,
      data: { results: [{ ref, typeLabel: "Person" }] },
    });
    expect(await f.run(resolve, f.member)).toMatchObject({
      ok: true,
      data: { matches: [{ records: [{ ref }] }] },
    });
    await f.run(() => runInTransaction(() => f.repo.setAssignments(ref, [])));
    expect(await f.run(resolve, f.member)).toMatchObject({
      ok: true,
      data: { matches: [{ records: [] }] },
    });
    expect(
      await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "connected@example.test" })), f.member),
    ).toMatchObject({ ok: true, data: { results: [] } });
  });

  it("hydrates inbox identities from current generic access and never trusts cached CRM references", async () => {
    const { PrismaMessagingRepo } = await import("@/ee/messaging/persistence/prisma-messaging.repository");
    const { GetIdentityRecordChoicesInteractor } = await import("../get-identity-record-choices.interactor");
    const { FilterOperatorKey } = await import("@/core/base/base-query-builder");
    const f = await fixture();
    const created = await f.mutation({
      action: "create",
      typeId: f.id("contact"),
      fields: [{ fieldId: f.id("contact.firstName"), value: textValue("CRM Ada") }],
      identities: [{ provider: "google", value: "ada@example.test" }],
    });
    if (!created.ok || created.data.status !== "completed") throw new Error("Person fixture failed");
    const ref = recordInvariant(created.data.refs[0]);
    const account = await f.run(() =>
      prisma.connectedAccount.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          unipileAccountId: randomUUID(),
          provider: "outlook",
          status: "ok",
          shared: true,
        },
      }),
    );
    const thread = await f.run(() =>
      prisma.messagingThread.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          provider: "outlook",
          unipileThreadId: randomUUID(),
          lastMessageAt: new Date(),
          participants: {
            create: {
              companyId: f.company.id,
              provider: "outlook",
              providerUserId: "ada@example.test",
              identifier: "ADA@example.test",
              identityLookupValue: "ada@example.test",
              displayName: "Provider Ada",
            },
          },
        },
      }),
    );
    const cached = {
      attendeeId: "ada@example.test",
      identifier: "ADA@example.test",
      displayName: "Provider Ada",
      record: {
        ref,
        title: "Cached secret",
        avatarUrl: "https://example.test/secret.png",
        canEdit: true,
      },
      contact: { id: ref.recordId, firstName: "Cached", lastName: "secret" },
    };
    await f.run(() =>
      prisma.messagingMessage.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          messagingThreadId: thread.id,
          unipileMessageId: randomUUID(),
          provider: "outlook",
          direction: "inbound",
          origin: "unipile",
          sender: cached,
          recipients: { to: [cached], cc: [], bcc: [cached] },
          sentAt: new Date(),
          bodyText: "Visible message",
        },
      }),
    );
    const inbox = new PrismaMessagingRepo(
      getRecordRepo(),
      getRecordAccessPolicy(),
      getRecordIdentityReader(),
      getConnectedAccountRepo(),
    );
    const lookup = new GetIdentityRecordChoicesInteractor(
      f.repo,
      new RecordAccessPolicy(new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()), f.repo),
    );
    const filter = (operator: "allSet" | "hasUnset"): GetQueryParams => ({
      filters: [{ field: "participants", operator: FilterOperatorKey[operator] }],
    });
    const read = () => inbox.listMessagesForThread(thread.id, { page: 1, pageSize: 10 });
    const before = await f.run(read, f.member);
    expect(before.messages[0]?.sender.records).toEqual([]);
    expect(before.messages[0]?.sender).not.toHaveProperty("contact");
    expect(before.messages[0]?.recipients.to[0]?.records).toEqual([]);
    expect(before.messages[0]?.recipients.bcc).toEqual([]);
    expect(await f.run(() => lookup.invoke({ search: "" }), f.member)).toMatchObject({
      ok: true,
      data: { records: [], createTypes: [], canManage: false },
    });
    expect(await f.run(() => inbox.getCount(filter("hasUnset")), f.member)).toBe(1);
    expect(await f.run(() => inbox.getCount(filter("allSet")), f.member)).toBe(0);
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(ref.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn", "update"] }]);
        await f.repo.setAssignments(ref, [f.member.id]);
      }),
    );
    const after = await f.run(read, f.member);
    expect(after.messages[0]?.sender.records).toMatchObject([
      {
        ref,
        title: "CRM Ada",
        avatarUrl: null,
        canEdit: true,
      },
    ]);
    expect(after.messages[0]?.recipients.to[0]?.records).toEqual(after.messages[0]?.sender.records);
    expect(await f.run(() => lookup.invoke({ search: "ada" }), f.member)).toMatchObject({
      ok: true,
      data: {
        records: [{ ref, canEdit: true }],
        createTypes: [],
        canManage: true,
      },
    });
    expect(await f.run(() => inbox.getCount(filter("allSet")), f.member)).toBe(1);
    expect(await f.run(() => inbox.getCount(filter("hasUnset")), f.member)).toBe(0);
    for (const value of [`${ref.typeId}:${ref.recordId}`, ref.recordId]) {
      const params: GetQueryParams = {
        filters: [
          {
            field: "participantContactId",
            operator: FilterOperatorKey.in,
            value: [value],
          },
        ],
        pagination: { page: 1, pageSize: 5 as const },
      };
      expect(await f.run(() => inbox.getCount(params), f.member)).toBe(1);
      expect((await f.run(() => inbox.getItems(params), f.member)).map((row) => row.id)).toEqual([thread.id]);
    }
    await f.run(() => runInTransaction(() => f.repo.setAssignments(ref, [])));
    expect((await f.run(read, f.member)).messages[0]?.sender.records).toEqual([]);
    expect(await f.run(() => inbox.getCount(filter("allSet")), f.member)).toBe(0);
    await f.run(() =>
      prisma.connectedAccount.update({
        where: { id: account.id, companyId: f.company.id },
        data: { shared: false },
      }),
    );
    expect((await f.run(read, f.member)).messages).toEqual([]);
    expect(await f.run(() => inbox.getCount({}), f.member)).toBe(0);
  });

  it("expands a legacy bare record ID across every Channels list for identity choices and the inbox filter", async () => {
    const { PrismaMessagingRepo } = await import("@/ee/messaging/persistence/prisma-messaging.repository");
    const { GetIdentityRecordChoicesInteractor } = await import("../get-identity-record-choices.interactor");
    const { FilterOperatorKey } = await import("@/core/base/base-query-builder");
    const f = await fixture();
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: f.model.revision,
          idempotencyKey: randomUUID(),
          operations: [channelsFieldOperation(f.id("organization"))],
        }),
      ),
    ).toMatchObject({ ok: true });
    const created = await f.mutation(
      {
        action: "create",
        typeId: f.id("organization"),
        fields: [{ fieldId: f.id("organization.name"), value: textValue("Legacy Supplier") }],
        identities: [{ provider: "google", value: "supplier@example.test" }],
      },
      f.admin,
      randomUUID(),
      f.model.revision + 1,
    );
    if (!created.ok || created.data.status !== "completed") throw new Error("Organization fixture failed");
    const ref = recordInvariant(created.data.refs.find((candidate) => candidate.typeId === f.id("organization")));
    const account = await f.run(() =>
      prisma.connectedAccount.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          unipileAccountId: randomUUID(),
          provider: "outlook",
          status: "ok",
          shared: true,
        },
      }),
    );
    const thread = await f.run(() =>
      prisma.messagingThread.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          provider: "outlook",
          unipileThreadId: randomUUID(),
          lastMessageAt: new Date(),
          participants: {
            create: {
              companyId: f.company.id,
              provider: "outlook",
              providerUserId: "supplier@example.test",
              identifier: "supplier@example.test",
              identityLookupValue: "supplier@example.test",
              displayName: "Supplier",
            },
          },
        },
      }),
    );
    const lookup = new GetIdentityRecordChoicesInteractor(f.repo, f.policy);
    expect(await f.run(() => lookup.invoke({ search: "", refs: [ref.recordId] }))).toMatchObject({
      ok: true,
      data: { records: [{ ref }] },
    });
    const inbox = new PrismaMessagingRepo(
      getRecordRepo(),
      getRecordAccessPolicy(),
      getRecordIdentityReader(),
      getConnectedAccountRepo(),
    );
    const params: GetQueryParams = {
      filters: [{ field: "participantContactId", operator: FilterOperatorKey.in, value: [ref.recordId] }],
      pagination: { page: 1, pageSize: 5 as const },
    };
    expect(await f.run(() => inbox.getCount(params))).toBe(1);
    expect((await f.run(() => inbox.getItems(params))).map((row) => row.id)).toEqual([thread.id]);
  });

  it("resolves every selected Channels record while keeping search results bounded and unreadable refs absent", async () => {
    const { GetIdentityRecordChoicesInteractor } = await import("../get-identity-record-choices.interactor");
    const f = await fixture();
    const refs: RecordRef[] = [];
    for (let index = 0; index < 13; index++) {
      const result = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [
          {
            fieldId: f.id("contact.firstName"),
            value: textValue(`Selected Contact ${index}`),
          },
        ],
        assignedUserIds: [index < 12 ? f.member.id : f.admin.id],
      });
      if (!result.ok || result.data.status !== "completed") throw new Error("Selected record fixture failed");
      refs.push(recordInvariant(result.data.refs.find((ref) => ref.typeId === f.id("contact"))));
    }
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.id("contact"), [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    const choices = new GetIdentityRecordChoicesInteractor(f.repo, f.policy);
    const selected = await f.run(() => choices.invoke({ search: "", refs }), f.member);
    expect(selected).toMatchObject({ ok: true });
    if (!selected.ok) throw selected.error;
    expect(selected.data.records.map((record) => record.ref)).toHaveLength(12);
    expect(selected.data.records.map((record) => record.ref)).toEqual(expect.arrayContaining(refs.slice(0, 12)));
    expect(selected.data.records.map((record) => record.ref)).not.toContainEqual(refs[12]);
    const searched = await f.run(() => choices.invoke({ search: "Selected Contact" }), f.member);
    expect(searched).toMatchObject({ ok: true });
    if (!searched.ok) throw searched.error;
    expect(searched.data.records).toHaveLength(10);
  });

  it("resolves participant fallback names only from currently readable threads and the same provider", async () => {
    const { PrismaMessagingRepo } = await import("@/ee/messaging/persistence/prisma-messaging.repository");
    const { EMPTY_ATTENDEE } = await import("@/ee/messaging/unipile.mappers");
    const f = await fixture();
    const opaqueId = "424242";
    const accounts = await f.run(() =>
      Promise.all([
        prisma.connectedAccount.create({
          data: {
            companyId: f.company.id,
            userId: f.member.id,
            provider: "mail",
            status: "ok",
            unipileAccountId: randomUUID(),
          },
        }),
        prisma.connectedAccount.create({
          data: {
            companyId: f.company.id,
            userId: f.admin.id,
            provider: "mail",
            status: "ok",
            unipileAccountId: randomUUID(),
          },
        }),
        prisma.connectedAccount.create({
          data: {
            companyId: f.company.id,
            userId: f.member.id,
            provider: "telegram",
            status: "ok",
            unipileAccountId: randomUUID(),
          },
        }),
      ]),
    );
    const ownAccount = recordInvariant(accounts[0]);
    const privateAccount = recordInvariant(accounts[1]);
    const otherProviderAccount = recordInvariant(accounts[2]);
    const makeThread = (account: typeof ownAccount, displayName: string) =>
      f.run(() =>
        prisma.messagingThread.create({
          data: {
            companyId: f.company.id,
            connectedAccountId: account.id,
            provider: account.provider,
            type: "single",
            name: null,
            lastMessageAt: new Date(),
            unipileThreadId: randomUUID(),
            participants: {
              create: {
                companyId: f.company.id,
                provider: account.provider,
                providerUserId: opaqueId,
                identifier: account.provider === "mail" ? "unnamed@example.test" : "424242",
                displayName,
              },
            },
          },
        }),
      );
    const target = await makeThread(ownAccount, "");
    const privateThread = await makeThread(privateAccount, "Private mailbox name");
    await makeThread(otherProviderAccount, "Other provider name");
    await f.run(() =>
      prisma.messagingMessage.create({
        data: {
          companyId: f.company.id,
          messagingThreadId: target.id,
          connectedAccountId: ownAccount.id,
          provider: "mail",
          direction: "inbound",
          origin: "unipile",
          unipileMessageId: randomUUID(),
          sentAt: new Date(),
          sender: {
            ...EMPTY_ATTENDEE,
            attendeeId: opaqueId,
            identifier: "unnamed@example.test",
            displayName: "",
          },
          recipients: { to: [], cc: [], bcc: [] },
          bodyText: "Readable message",
        },
      }),
    );
    const inbox = new PrismaMessagingRepo(
      getRecordRepo(),
      getRecordAccessPolicy(),
      getRecordIdentityReader(),
      getConnectedAccountRepo(),
    );
    const names = async () => {
      const threads = await f.run(() => inbox.getItems({ pagination: { page: 1, pageSize: 10 } }), f.member);
      const selected = recordInvariant(threads.find((thread) => thread.id === target.id));
      const messages = await f.run(() => inbox.listMessagesForThread(target.id, { page: 1, pageSize: 10 }), f.member);
      return [selected.participants[0]?.displayName, messages.messages[0]?.sender.displayName];
    };
    expect(await names()).toEqual(["", ""]);
    await f.run(() =>
      prisma.messagingThread.update({
        where: { companyId: f.company.id, id: privateThread.id },
        data: { sharedToCrm: true },
      }),
    );
    expect(await names()).toEqual(["Private mailbox name", "Private mailbox name"]);
    await f.run(() =>
      prisma.messagingThread.update({
        where: { companyId: f.company.id, id: privateThread.id },
        data: { sharedToCrm: false },
      }),
    );
    expect(await names()).toEqual(["", ""]);
    await f.run(() =>
      prisma.connectedAccount.update({
        where: { companyId: f.company.id, id: privateAccount.id },
        data: { shared: true },
      }),
    );
    expect(await names()).toEqual(["Private mailbox name", "Private mailbox name"]);
    await f.run(() =>
      prisma.connectedAccount.update({
        where: { companyId: f.company.id, id: privateAccount.id },
        data: { shared: false },
      }),
    );
    expect(await names()).toEqual(["", ""]);
  });

  it("filters and paginates inbox matches in PostgreSQL without searching hidden message bodies", async () => {
    const { PrismaMessagingRepo } = await import("@/ee/messaging/persistence/prisma-messaging.repository");
    const { FilterOperatorKey } = await import("@/core/base/base-query-builder");
    const f = await fixture();
    const created = await f.mutation({
      action: "create",
      typeId: f.id("contact"),
      fields: [],
      identities: [{ provider: "mail", value: "known@example.test" }],
    });
    if (!created.ok || created.data.status !== "completed") throw new Error("Fixture failed");
    const ref = recordInvariant(created.data.refs[0]);
    const account = await f.run(() =>
      prisma.connectedAccount.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          unipileAccountId: randomUUID(),
          provider: "mail",
          status: "ok",
          foldersSyncedAt: new Date(),
          selectedFolderIds: ["INBOX"],
        },
      }),
    );
    const matched: string[] = [];
    for (let index = 0; index < 12; index++) {
      const selected = index % 2 === 0;
      const thread = await f.run(() =>
        prisma.messagingThread.create({
          data: {
            companyId: f.company.id,
            connectedAccountId: account.id,
            provider: "mail",
            unipileThreadId: randomUUID(),
            state: "open",
            lastMessageAt: new Date(Date.UTC(2020, 0, 1, 0, index)),
            participants: {
              create: {
                companyId: f.company.id,
                provider: "mail",
                providerUserId: `person-${index}`,
                identifier: selected ? "known@example.test" : "unknown@example.test",
                identityLookupValue: selected ? "known@example.test" : "unknown@example.test",
              },
            },
          },
        }),
      );
      if (selected) matched.unshift(thread.id);
      const base = {
        companyId: f.company.id,
        connectedAccountId: account.id,
        messagingThreadId: thread.id,
        provider: "mail" as const,
        direction: "inbound" as const,
        origin: "unipile" as const,
        sender: {
          attendeeId: "known",
          identifier: "known@example.test",
          displayName: null,
        },
        recipients: { to: [], cc: [], bcc: [] },
        sentAt: new Date(),
      };
      await f.run(() =>
        prisma.messagingMessage.createMany({
          data: [
            {
              ...base,
              unipileMessageId: randomUUID(),
              bodyText: "ordinary visible body",
              folderIds: ["INBOX"],
            },
            {
              ...base,
              unipileMessageId: randomUUID(),
              bodyText: "foldersecret",
              folderIds: ["PRIVATE"],
            },
            {
              ...base,
              unipileMessageId: randomUUID(),
              bodyText: "hiddensecret",
              isHidden: true,
              folderIds: ["INBOX"],
            },
          ],
        }),
      );
    }
    const inbox = new PrismaMessagingRepo(
      getRecordRepo(),
      getRecordAccessPolicy(),
      getRecordIdentityReader(),
      getConnectedAccountRepo(),
    );
    const params: GetQueryParams = {
      filters: [
        {
          field: "participantContactId",
          operator: FilterOperatorKey.in,
          value: [`${ref.typeId}:${ref.recordId}`],
        },
      ],
    };
    expect(await f.run(() => inbox.getCount(params))).toBe(6);
    expect(
      (await f.run(() => inbox.getItems({ ...params, pagination: { page: 1, pageSize: 5 } }))).map((row) => row.id),
    ).toEqual(matched.slice(0, 5));
    expect(
      (await f.run(() => inbox.getItems({ ...params, pagination: { page: 2, pageSize: 5 } }))).map((row) => row.id),
    ).toEqual(matched.slice(5));
    expect(await f.run(() => inbox.getCount({ searchTerm: "foldersecret" }))).toBe(0);
    expect(await f.run(() => inbox.getCount({ searchTerm: "hiddensecret" }))).toBe(0);
    expect(await f.run(() => inbox.getCount({ searchTerm: "visible body" }))).toBe(12);
    const timelineIds = new Set<string>();
    let cursor: RecordActivitiesInput["cursor"] = null;
    for (let page = 0; page < 10; page++) {
      const result = await f.timeline({
        scope: { records: [ref], typeIds: [] },
        kinds: ["message"],
        limit: 2,
        cursor,
      });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      for (const entry of result.data.items) {
        expect(timelineIds.has(entry.id)).toBe(false);
        timelineIds.add(entry.id);
        expect(entry).toMatchObject({
          kind: "message",
          message: {
            bodyText: "ordinary visible body",
            sender: { records: [{ ref }] },
          },
        });
      }
      expect(JSON.stringify(result.data)).not.toContain("secret");
      cursor = result.data.nextCursor;
      if (!cursor) break;
    }
    expect(timelineIds.size).toBe(6);
    expect(
      await f.run(() =>
        inbox.getCount({
          filters: [
            {
              field: "participantContactId",
              operator: FilterOperatorKey.in,
              value: [`${randomUUID()}:${ref.recordId}`],
            },
          ],
        }),
      ),
    ).toBe(0);
  });

  it.each([
    ["linkedin", "https://www.linkedin.com/in/Zo%C3%AB/", "Zoë", null],
    ["telegram", "@person", "person", null],
    ["linkedin", "urn:li:person:123", "person", "urn:li:person:123"],
  ] as const)(
    "keeps %s ingestion, hydration and filters consistent for %s",
    async (provider, identifier, value, messagingId) => {
      const { PrismaMessagingRepo } = await import("@/ee/messaging/persistence/prisma-messaging.repository");
      const { FilterOperatorKey } = await import("@/core/base/base-query-builder");
      const f = await fixture();
      const created = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [
          {
            fieldId: f.id("contact.firstName"),
            value: textValue("Matched person"),
          },
        ],
        identities: [{ provider, value, messagingId }],
      });
      if (!created.ok || created.data.status !== "completed") throw new Error("Person fixture failed");
      const ref = recordInvariant(created.data.refs[0]);
      const account = await f.run(() =>
        prisma.connectedAccount.create({
          data: {
            companyId: f.company.id,
            userId: f.admin.id,
            unipileAccountId: randomUUID(),
            provider,
            status: "ok",
          },
        }),
      );
      const thread = await f.run(() =>
        prisma.messagingThread.create({
          data: {
            companyId: f.company.id,
            connectedAccountId: account.id,
            provider,
            unipileThreadId: randomUUID(),
            lastMessageAt: new Date(),
          },
        }),
      );
      const inbox = new PrismaMessagingRepo(
        getRecordRepo(),
        getRecordAccessPolicy(),
        getRecordIdentityReader(),
        getConnectedAccountRepo(),
      );
      await inbox.upsertThreadParticipantsUnscoped({
        companyId: f.company.id,
        messagingThreadId: thread.id,
        provider,
        participants: [
          {
            attendeeId: "provider-person",
            identifier,
            displayName: "Provider person",
            records: [],
          },
        ],
      });
      const params: GetQueryParams = {
        filters: [
          {
            field: "participantContactId",
            operator: FilterOperatorKey.in,
            value: [`${ref.typeId}:${ref.recordId}`],
          },
        ],
      };
      expect(await f.run(() => inbox.getCount(params))).toBe(1);
      expect((await f.run(() => inbox.getItems(params)))[0]?.participants[0]?.records?.[0]?.ref).toEqual(ref);
      const before = await f.run(() =>
        prisma.messagingThreadParticipant.findFirstOrThrow({
          where: { companyId: f.company.id, messagingThreadId: thread.id },
        }),
      );
      expect(before.identifier).toBe(identifier);
      expect(before.identityLookupValue).toBe(messagingId ?? value);
      expect(
        await f.run(() =>
          prisma.messagingThreadParticipant.findFirstOrThrow({
            where: { companyId: f.company.id, id: before.id },
          }),
        ),
      ).toEqual(before);
      expect(await f.run(() => inbox.getCount(params))).toBe(1);
    },
  );

  it("stores typed phone numbers as one phone identity that WhatsApp conversations match", async () => {
    const { PrismaMessagingRepo } = await import("@/ee/messaging/persistence/prisma-messaging.repository");
    const { FilterOperatorKey } = await import("@/core/base/base-query-builder");
    const f = await fixture();
    const contact = async (
      firstName: string,
      identities: NonNullable<Extract<RecordMutation, { action: "create" }>["identities"]>,
    ) => {
      const created = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [{ fieldId: f.id("contact.firstName"), value: textValue(firstName) }],
        identities,
      });
      if (!created.ok || created.data.status !== "completed") throw new Error(JSON.stringify(created));
      return recordInvariant(created.data.refs.find((ref) => ref.typeId === f.id("contact")));
    };
    expect(
      await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [],
        identities: [{ provider: "phone", value: "0621 123456" }],
      }),
    ).toMatchObject({ ok: false });
    const typed = await contact("Typed", [{ provider: "phone", value: "+49 621 123456" }]);
    const [stored] = recordInvariant((await f.readRecord(typed)).identities);
    expect(stored).toMatchObject({
      provider: "phone",
      channelClass: "phone",
      value: "+49621123456",
      messagingId: null,
    });
    const synced = await contact("Synced", [{ provider: "whatsapp", value: "0049 621 123456" }]);
    expect((await f.readRecord(synced)).identities).toEqual([stored]);
    expect(
      await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [],
        identities: [{ provider: "phone", value: "+49 621 123456 ext. 9" }],
      }),
    ).toMatchObject({ ok: false });

    const account = await f.run(() =>
      prisma.connectedAccount.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          unipileAccountId: randomUUID(),
          provider: "whatsapp",
          status: "ok",
        },
      }),
    );
    const thread = await f.run(() =>
      prisma.messagingThread.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          provider: "whatsapp",
          unipileThreadId: randomUUID(),
          lastMessageAt: new Date(),
        },
      }),
    );
    const inbox = new PrismaMessagingRepo(
      getRecordRepo(),
      getRecordAccessPolicy(),
      getRecordIdentityReader(),
      getConnectedAccountRepo(),
    );
    await inbox.upsertThreadParticipantsUnscoped({
      companyId: f.company.id,
      messagingThreadId: thread.id,
      provider: "whatsapp",
      participants: [
        { attendeeId: "provider-person", identifier: "49621123456@s.whatsapp.net", displayName: null, records: [] },
      ],
    });
    const participant = await f.run(() =>
      prisma.messagingThreadParticipant.findFirstOrThrow({
        where: { companyId: f.company.id, messagingThreadId: thread.id },
      }),
    );
    expect(participant.identityLookupValue).toBe("+49621123456");
    const filtered = (ref: RecordRef): GetQueryParams => ({
      filters: [
        { field: "participantContactId", operator: FilterOperatorKey.in, value: [`${ref.typeId}:${ref.recordId}`] },
      ],
    });
    expect(await f.run(() => inbox.getCount(filtered(typed)))).toBe(1);
    expect(await f.run(() => inbox.getCount(filtered(synced)))).toBe(1);
    const records = (await f.run(() => inbox.getItems(filtered(typed))))[0]?.participants[0]?.records ?? [];
    expect(records.map((record) => record.ref)).toEqual(expect.arrayContaining([typed, synced]));
    const lookup = new ResolveRecordIdentitiesInteractor(f.policy, new RecordIdentityReader(f.repo, f.policy));
    const resolved = await f.run(() =>
      lookup.invoke({ identifiers: [{ provider: "phone", value: "+49 (0) 621 123456" }] }),
    );
    if (!resolved.ok) throw new Error(JSON.stringify(resolved.error));
    expect(resolved.data.matches[0].records.map((record) => record.ref)).toEqual(
      expect.arrayContaining([typed, synced]),
    );
  });

  it("discovers navigation from metadata without truncating types or granting schema managers record access", async () => {
    const f = await fixture();
    const service = recordInvariant(f.model.types.find((type) => type.id === f.id("service")));
    const change: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "putType",
          type: {
            ...service,
            label: "Product",
            pluralLabel: "Products",
            position: 0,
          },
        },
        ...Array.from({ length: 102 }, (_, index): ConfigurationChange["operations"][number] => ({
          operation: "createType",
          reference: `$extra${index}`,
          label: `Extra ${index}`,
          pluralLabel: `Extras ${index}`,
          description: "",
          icon: "folder",
          embedded: false,
          accessPresetId: null,
        })),
      ],
    };
    expect(await f.run(() => f.configure.invoke(change))).toMatchObject({
      ok: true,
      data: { status: "completed" },
    });
    const navigation = await f.run(() => f.navigation.invoke());
    expect(navigation).toMatchObject({
      ok: true,
      data: {
        companyId: f.company.id,
        schemaRevision: 2,
        canManageSchema: true,
      },
    });
    if (!navigation.ok) throw new Error("Navigation unavailable");
    expect(navigation.data.types).toHaveLength(107);
    expect(navigation.data.types.find((type) => type.id === service.id)).toMatchObject({
      label: "Product",
      pluralLabel: "Products",
      canCreate: true,
    });
    expect(navigation.data.types.find((type) => type.id === f.id("lineItem"))).toBeUndefined();
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(service.id, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    expect(await f.run(() => f.navigation.invoke(), f.member)).toMatchObject({
      ok: true,
      data: {
        types: [{ id: service.id, canCreate: false }],
        canManageSchema: false,
      },
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(service.id, []);
        await prisma.rolePermission.create({
          data: {
            companyId: f.company.id,
            roleId: f.memberRole.id,
            resource: "dataModel",
            action: "update",
          },
        });
      }),
    );
    expect(await f.run(() => f.navigation.invoke(), f.member)).toMatchObject({
      ok: true,
      data: { types: [], canManageSchema: true, hasLists: true },
    });
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: { ...service, navigationVisible: false },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const hidden = await f.run(() => f.navigation.invoke());
    expect(hidden.ok && hidden.data.types.some((type) => type.id === service.id)).toBe(false);
    expect(hidden.ok && hidden.data.hasLists).toBe(true);
    expect(await f.run(() => f.editor.invoke({ typeId: service.id }))).toMatchObject({ ok: true });
  });

  it("previews cascades without writing and rejects changed descendants before deleting", async () => {
    const f = await fixture();
    const service = await f.create("service", "Catalog", [["service.amount", decimal("1200")]]);
    const deal = await f.create("deal", "Opportunity");
    const links = [
      {
        relationId: f.id("lineItem.deal"),
        direction: "outgoing" as const,
        record: deal,
      },
      {
        relationId: f.id("lineItem.service"),
        direction: "outgoing" as const,
        record: service,
      },
    ];
    const line = await f.create("lineItem", "First", [], links);
    await f.create("lineItem", "Second", [], links);
    const version = (await f.readRecord(service)).version;
    const input = {
      ref: service,
      expectedRevision: 1,
      expectedVersion: version,
    };
    const before = await f.run(() => prisma.crmRecord.count({ where: { companyId: f.company.id, deletedAt: null } }));
    const preview = await f.run(() => f.previewDeletion.invoke(input));
    expect(preview).toMatchObject({
      ok: true,
      data: {
        removedRecords: [
          { typeId: f.id("service"), count: 1 },
          { typeId: f.id("lineItem"), count: 2 },
        ],
        removedLinks: 4,
        calculations: expect.arrayContaining([
          {
            typeId: deal.typeId,
            fieldId: f.id("deal.totalValue"),
            label: "Value",
          },
        ]),
      },
    });
    expect(await f.run(() => prisma.crmRecord.count({ where: { companyId: f.company.id, deletedAt: null } }))).toBe(
      before,
    );
    if (!preview.ok) throw preview.error;
    expect(await f.update(line, [["lineItem.name", textValue("Changed after preview")]])).toMatchObject({ ok: true });
    expect((await f.readRecord(service)).version).toBe(version);
    expect(
      await f.mutation({
        action: "delete",
        ref: service,
        expectedVersion: version,
        expectedImpactHash: preview.data.impactHash,
      }),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => prisma.crmRecord.count({ where: { companyId: f.company.id, deletedAt: null } }))).toBe(
      before,
    );
    const refreshed = await f.run(() => f.previewDeletion.invoke(input));
    if (!refreshed.ok) throw refreshed.error;
    expect(refreshed.data.impactHash).not.toBe(preview.data.impactHash);
    const mutation: RecordMutation = {
      action: "delete",
      ref: service,
      expectedVersion: version,
      expectedImpactHash: refreshed.data.impactHash,
    };
    const key = randomUUID();
    const applied = await f.mutation(mutation, f.admin, key);
    expect(applied).toMatchObject({ ok: true });
    expect(await f.mutation(mutation, f.admin, key)).toEqual(applied);
    expect(await f.run(() => prisma.crmRecord.count({ where: { companyId: f.company.id, deletedAt: null } }))).toBe(
      before - 3,
    );
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("0"),
    });
  });

  it("lists only calculations that read the deleted records in the deletion preview", async () => {
    const f = await fixture();
    const deal = await f.create("deal", "Calculated opportunity");
    const organization = await f.create(
      "organization",
      "Linked",
      [],
      [{ relationId: f.id("deal.organizations"), direction: "incoming", record: deal }],
    );
    const line = await f.create(
      "lineItem",
      "Line",
      [],
      [{ relationId: f.id("lineItem.deal"), direction: "outgoing", record: deal }],
    );
    const preview = async (ref: typeof deal) => {
      const expectedVersion = (await f.readRecord(ref)).version;
      const result = await f.run(() => f.previewDeletion.invoke({ ref, expectedRevision: 1, expectedVersion }));
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data.calculations.map((field) => field.fieldId);
    };
    expect(await preview(organization)).toEqual([]);
    expect(await preview(line)).toContain(f.id("deal.totalValue"));
  }, 180_000);

  it("rechecks deletion authority and hides restricted link counts in previews", async () => {
    const f = await fixture();
    const organization = await f.create("organization", "Organization");
    const deal = await f.create(
      "deal",
      "Restricted opportunity",
      [],
      [
        {
          relationId: f.id("deal.organizations"),
          direction: "outgoing",
          record: organization,
        },
      ],
    );
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(organization.typeId, [{ roleId: f.memberRole.id, actions: ["readAll", "delete"] }]),
      ),
    );
    const input = {
      ref: organization,
      expectedRevision: 1,
      expectedVersion: (await f.readRecord(organization)).version,
    };
    const preview = await f.run(() => f.previewDeletion.invoke(input), f.member);
    expect(preview).toMatchObject({
      ok: true,
      data: {
        removedLinks: null,
        removedRecords: [{ typeId: organization.typeId, count: 1 }],
      },
    });
    if (!preview.ok) throw preview.error;
    expect(preview.data.calculations.some((field) => field.typeId === deal.typeId)).toBe(false);
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(organization.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]),
      ),
    );
    expect(
      await f.mutation(
        {
          action: "delete",
          ref: organization,
          expectedVersion: input.expectedVersion,
          expectedImpactHash: preview.data.impactHash,
        },
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.read.invoke(organization))).toMatchObject({
      ok: true,
    });
    expect(
      await f.run(() =>
        f.previewDeletion.invoke({
          ...input,
          ref: { ...organization, recordId: randomUUID() },
        }),
      ),
    ).toMatchObject({ ok: false });
    const other = await fixture();
    expect(await other.run(() => other.previewDeletion.invoke(input))).toMatchObject({ ok: false });
    const relation = recordInvariant(
      f.model.relationships.find((relation) => relation.id === f.id("deal.organizations")),
    );
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putRelationship",
              relationship: { ...relation, onTargetDelete: "restrict" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => f.previewDeletion.invoke({ ...input, expectedRevision: 2 }))).toMatchObject({ ok: false });
  });

  it("persists AI-created custom views through the UI query path and survives type and field renaming", async () => {
    const f = await fixture();
    const call = (input: unknown, as = f.admin) => f.run(() => executeMcpTool(manageDataViewsTool, [input]), as);
    const change: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType",
          reference: "$projects",
          label: "Project",
          pluralLabel: "Projects",
          description: "",
          icon: "Folder",
          embedded: false,
          accessPresetId: null,
        },
        {
          operation: "putField",
          field: {
            id: "$budget",
            typeId: "$projects",
            label: "Budget",
            valueType: "currency",
            required: false,
            archived: false,
            behavior: { kind: "input" },
            options: [],
            position: 2,
            format: { currency: "EUR" },
          },
        },
      ],
    };
    expect(await f.run(() => f.configure.invoke(change))).toMatchObject({
      ok: true,
    });
    const model = await f.run(() => f.repo.getModel());
    const type = recordInvariant(model.types.find((type) => type.label === "Project"));
    const budget = recordInvariant(model.fields.find((field) => field.typeId === type.id && field.label === "Budget"));
    const surfaceKey = `records:${type.id}`;
    for (const [name, value] of [
      ["Warehouse", "1250.75"],
      ["Small", "50.25"],
    ]) {
      expect(
        await f.mutation(
          {
            action: "create",
            typeId: type.id,
            fields: [
              { fieldId: recordInvariant(type.primaryFieldId), value: textValue(name) },
              { fieldId: budget.id, value: decimal(value) },
            ],
          },
          f.admin,
          randomUUID(),
          2,
        ),
      ).toMatchObject({ ok: true });
    }
    expect(await call({ action: "config", surfaceKey, section: "appearance" })).toMatchObject({
      ok: true,
      structuredContent: {
        items: expect.arrayContaining([
          {
            id: budget.id,
            field: budget.id,
            label: "Budget",
            valueType: "currency",
          },
        ]),
      },
    });
    const created = await call({
      action: "create",
      surfaceKey,
      name: "Large projects",
      state: {
        filters: [{ field: budget.id, operator: "gte", value: "1000" }],
        columnOrder: [type.primaryFieldId, budget.id],
        sortDescriptor: { field: budget.id, direction: "desc" },
      },
    });
    expect(created, JSON.stringify(created)).toMatchObject({
      ok: true,
      structuredContent: {
        selected: true,
        link: expect.stringContaining(`/records/${type.id}?view=`),
      },
    });
    if (!created.ok) throw new Error(created.result);
    const viewId = String(created.structuredContent?.viewKey);
    const view = await runWithoutTenant(() =>
      prisma.dataView.findFirstOrThrow({
        where: { companyId: f.company.id, id: viewId },
      }),
    );
    expect(view.filters).toEqual([{ field: budget.id, operator: "gte", value: "1000" }]);
    const renamed = {
      ...type,
      label: "Initiative",
      pluralLabel: "Initiatives",
    };
    const { publishedSummary, ...field } = budget;
    expect(publishedSummary).toBe(false);
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [
            { operation: "putType", type: renamed },
            { operation: "putField", field: { ...field, label: "Investment" } },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const presented = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId: type.id,
        params: { viewId },
      }),
    );
    expect(presented.ok, JSON.stringify(presented)).toBe(true);
    if (!presented.ok) throw presented.error;
    expect(presented.data.model.types[0].pluralLabel).toBe("Initiatives");
    expect(presented.data.result.items).toHaveLength(1);
    expect(presented.data.result.items[0].fields.find((field) => field.fieldId === budget.id)?.result).toEqual({
      state: "value",
      value: decimal("1250.75"),
    });
    expect(presented.data.result.columnOrder).toEqual([type.primaryFieldId, budget.id]);
    expect(await call({ action: "list", surfaceKey, viewKey: viewId }, f.member)).toMatchObject({ ok: false });
    expect(await call({ action: "create", surfaceKey, name: "Not allowed", state: {} }, f.member)).toMatchObject({
      ok: false,
    });
    const other = await fixture();
    expect(
      await other.run(() => executeMcpTool(manageDataViewsTool, [{ action: "list", surfaceKey, viewKey: viewId }])),
    ).toMatchObject({ ok: false });

    const deletion: ConfigurationChange = {
      expectedRevision: 3,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "delete", target: { kind: "field", id: field.id } }],
    };
    expect(await f.run(() => f.preview.invoke(deletion))).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          blockers: [],
          cleaned: expect.arrayContaining([
            expect.objectContaining({
              consumer: expect.objectContaining({ kind: "view", id: viewId }),
              target: expect.objectContaining({ kind: "field", id: field.id }),
            }),
          ]),
        },
      },
    });
    expect(await f.run(() => f.configure.invoke(deletion))).toMatchObject({ ok: true });
    const cleaned = await f.run(() =>
      prisma.dataView.findFirstOrThrow({ where: { companyId: f.company.id, id: viewId } }),
    );
    expect(cleaned.columnOrder).toEqual([type.primaryFieldId]);
    expect((await f.run(() => f.repo.getModel())).fields.find((item) => item.id === field.id)?.archived).toBe(true);
  });

  it("leaves out filter values of deleted options in list links, saved views and agent view reads", async () => {
    const f = await fixture();
    const typeId = f.id("deal");
    const stage = f.id("deal.stage");
    const won = f.id("deal.stage.won");
    const unknown = "00000000-0000-4000-8000-000000000000";
    const surfaceKey = `records:${typeId}`;
    const call = (input: unknown) => f.run(() => executeMcpTool(manageDataViewsTool, [input]));
    await f.create("deal", "Open deal", [["deal.stage", { kind: "select", value: f.id("deal.stage.new") }]]);
    await f.create("deal", "Won deal", [["deal.stage", { kind: "select", value: won }]]);
    const linked = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId,
        params: { filters: [{ field: stage, operator: FilterOperator.in, value: [unknown, won] }] },
      }),
    );
    expect(linked, JSON.stringify(linked)).toMatchObject({
      ok: true,
      data: { result: { filters: [{ field: stage, operator: "in", value: [won] }], pagination: { total: 1 } } },
    });
    const created = await call({
      action: "create",
      surfaceKey,
      name: "Won deals",
      state: { filters: [{ field: stage, operator: "in", value: [won] }] },
    });
    if (!created.ok) throw new Error(created.result);
    const viewId = String(created.structuredContent?.viewKey);
    const { publishedSummary, ...field } = recordInvariant(f.model.fields.find((item) => item.id === stage));
    expect(publishedSummary).toBe(false);
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putField",
              field: { ...field, options: field.options.filter((option) => option.id !== won) },
            },
          ],
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        issues: expect.arrayContaining([
          expect.objectContaining({ code: "saved_view_incompatible", viewId, columnId: stage, columnLabel: "Won" }),
        ]),
      },
    });
    await f.run(() =>
      prisma.dataView.updateMany({
        where: { companyId: f.company.id, id: viewId },
        data: { filters: [{ field: stage, operator: "in", value: [unknown] }] },
      }),
    );
    const opened = await f.run(() => getGetRecordPresentationInteractor().invoke({ typeId, params: { viewId } }));
    expect(opened, JSON.stringify(opened)).toMatchObject({
      ok: true,
      data: { result: { activeViewKey: viewId, filters: [], pagination: { total: 2 } } },
    });
    expect(opened.ok && opened.data.result.views?.find((view) => view.id === viewId)?.state.filters).toEqual([]);
    expect(await call({ action: "read", surfaceKey, viewKey: viewId })).toMatchObject({
      ok: true,
      structuredContent: {
        items: [expect.objectContaining({ id: viewId, state: expect.objectContaining({ filters: [] }) })],
      },
    });
  });

  it("falls back to the list layout for untouched settings, keeps summaries in the grouping and resets overrides through the AI tool", async () => {
    const f = await fixture();
    const type = recordInvariant(f.model.types.find((type) => type.id === f.id("service")));
    const surfaceKey = `records:${type.id}`;
    const amount = f.id("service.amount");
    const call = (input: unknown, as = f.admin) => f.run(() => executeMcpTool(manageDataViewsTool, [input]), as);
    expect(
      await call({
        action: "create",
        surfaceKey,
        name: "Personal view",
        state: {},
      }),
    ).toMatchObject({ ok: true });
    const readAll = () =>
      f.run(() =>
        getGetRecordPresentationInteractor().invoke({
          typeId: type.id,
          params: { viewId: "__all__" },
        }),
      );
    const inherited = await readAll();
    expect(inherited).toMatchObject({
      ok: true,
      data: {
        result: {
          columnOrder: f.model.fields.filter((field) => field.typeId === type.id).map((field) => field.id),
          hiddenColumns: [f.id("service.notes")],
          viewMode: "table",
        },
      },
    });
    expect(inherited.ok && inherited.data.result.sortDescriptor).toBeUndefined();
    expect(inherited.ok && inherited.data.result.grouping).toBeUndefined();
    expect(inherited.ok && inherited.data.query.groupSummaries).toBeUndefined();
    expect(
      await call({
        action: "update",
        surfaceKey,
        viewKey: "__all__",
        state: {
          hiddenColumns: [],
          searchTerm: "Preserve this",
          sortDescriptor: { field: amount, direction: "asc" },
          grouping: { field: "system:assignedTo", summaries: [{ fieldId: amount, aggregation: "sum" }] },
        },
      }),
    ).toMatchObject({ ok: true });
    const customized = await readAll();
    expect(customized).toMatchObject({
      ok: true,
      data: {
        query: { groupSummaries: [{ fieldId: amount, aggregation: "sum" }] },
        result: {
          hiddenColumns: [],
          searchTerm: "Preserve this",
          sortDescriptor: { field: amount, direction: "asc" },
          grouping: {
            grouping: { field: "system:assignedTo", summaries: [{ fieldId: amount, aggregation: "sum" }] },
          },
        },
      },
    });
    expect(customized.ok && customized.data.query.grouping).toEqual({ field: "system:assignedTo" });
    expect(
      await call({
        action: "update",
        surfaceKey,
        viewKey: "__all__",
        state: {
          grouping: {
            field: "system:assignedTo",
            summaries: [{ fieldId: recordInvariant(type.primaryFieldId), aggregation: "sum" }],
          },
        },
      }),
    ).toMatchObject({ ok: false });
    expect(
      await call(
        {
          action: "reset",
          surfaceKey,
          viewKey: "__all__",
          fields: ["hiddenColumns", "sortDescriptor", "grouping"],
        },
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await call({
        action: "reset",
        surfaceKey,
        viewKey: "__all__",
        fields: ["hiddenColumns", "sortDescriptor", "grouping"],
      }),
    ).toMatchObject({ ok: true });
    const reset = await readAll();
    expect(reset).toMatchObject({
      ok: true,
      data: {
        result: {
          hiddenColumns: [f.id("service.notes")],
          searchTerm: "Preserve this",
        },
      },
    });
    expect(reset.ok && reset.data.result.sortDescriptor).toBeUndefined();
    expect(reset.ok && reset.data.result.grouping).toBeUndefined();
    const stored = await runWithoutTenant(() =>
      prisma.p13n.findFirstOrThrow({
        where: {
          companyId: f.company.id,
          userId: f.admin.id,
          p13nId: surfaceKey,
        },
      }),
    );
    expect(stored.viewStateKeys).toEqual(["searchTerm"]);
  });

  it("previews incompatible populated values and refuses the same change without losing source values", async () => {
    const f = await fixture();
    const service = await f.create("service", "Consulting", [["service.amount", decimal("123.45")]]);
    const { publishedSummary, ...amount } = recordInvariant(
      f.model.fields.find((field) => field.id === f.id("service.amount")),
    );
    expect(publishedSummary).toBe(false);
    const change: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "putField",
          field: {
            ...amount,
            valueType: "number",
            behavior: { kind: "input" },
          },
        },
      ],
    };
    const preview = await f.run(() => f.preview.invoke(change));
    expect(preview).toMatchObject({
      ok: true,
      data: {
        valid: false,
        dataValidation: "complete",
        issues: expect.arrayContaining([
          {
            code: "existing_values_incompatible",
            fieldId: amount.id,
            typeId: amount.typeId,
            count: 1,
            examples: ["123.45 EUR"],
          },
        ]),
      },
    });
    expect(await f.run(() => f.configure.invoke(change))).toMatchObject({
      ok: false,
    });
    expect(await f.value(service, "service.amount")).toEqual({
      state: "value",
      value: decimal("123.45"),
    });
    expect((await f.run(() => f.repo.getModel())).revision).toBe(1);
  });

  it("applies display-only field changes without recalculation or changing record versions", async () => {
    const f = await fixture();
    const service = await f.create("service", "Consulting", [["service.amount", decimal("123.45")]]);
    const { publishedSummary, ...amount } = recordInvariant(
      f.model.fields.find((field) => field.id === f.id("service.amount")),
    );
    expect(publishedSummary).toBe(false);
    const change: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "putField", field: { ...amount, label: "Catalog price" } }],
    };
    const before = await f.readRecord(service);
    expect(await f.run(() => f.preview.invoke(change))).toMatchObject({
      ok: true,
      data: {
        valid: true,
        affectedRecords: 0,
        execution: "synchronous",
        dataValidation: "complete",
      },
    });
    expect(await f.run(() => f.configure.invoke(change))).toMatchObject({
      ok: true,
    });
    const after = await f.readRecord(service);
    expect(after.version).toBe(before.version);
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(await f.value(service, "service.amount")).toEqual({
      state: "value",
      value: decimal("123.45"),
    });
  });

  it("retains exact large decimal values through single-record and paginated relation loading", async () => {
    const f = await fixture();
    const exact = "123456789012345.125000000000000000000000000001";
    const service = await f.create("service", "Exact price", [["service.amount", decimal(exact)]]);
    const expected = { state: "value", value: decimal(exact) };
    expect(await f.value(service, "service.amount")).toEqual(expected);
    const query = await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: service.typeId })));
    expect(query.ok).toBe(true);
    if (!query.ok) throw query.error;
    expect(query.data.records[0].fields.find((field) => field.fieldId === f.id("service.amount"))?.result).toEqual(
      expected,
    );
  });

  it("supports negotiated snapshot prices without replacing them with the capture source", async () => {
    const f = await fixture();
    const deal = await f.create("deal", "Quote");
    const service = await f.create("service", "Consulting", [["service.amount", decimal("1000")]]);
    const links = [
      {
        relationId: f.id("lineItem.deal"),
        direction: "outgoing" as const,
        record: deal,
      },
      {
        relationId: f.id("lineItem.service"),
        direction: "outgoing" as const,
        record: service,
      },
    ];
    const first = await f.create(
      "lineItem",
      "Negotiated",
      [
        ["lineItem.quantity", decimal("2", null)],
        ["lineItem.pricingMode", { kind: "select", value: "saved" }],
        ["lineItem.savedPrice", decimal("900.125")],
      ],
      links,
    );
    await f.create("lineItem", "Catalog", [["lineItem.quantity", decimal("1", null)]], links);
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("2800.26"),
    });
    expect(await f.update(service, [["service.amount", decimal("1200")]])).toMatchObject({ ok: true });
    expect(await f.value(first, "lineItem.savedPrice")).toEqual({
      state: "value",
      value: decimal("900.125"),
    });
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("3000.26"),
    });
    expect(await f.update(first, [["lineItem.savedPrice", decimal("875")]])).toMatchObject({ ok: true });
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("2950"),
    });
    const conflict = await f.mutation({
      action: "update",
      ref: first,
      expectedVersion: (await f.readRecord(first)).version,
      fields: [{ fieldId: f.id("lineItem.savedPrice"), value: decimal("500") }],
      captureFieldIds: [f.id("lineItem.savedPrice")],
    });
    expect(conflict).toMatchObject({ ok: false });
    expect(await f.value(first, "lineItem.savedPrice")).toEqual({
      state: "value",
      value: decimal("875"),
    });
  });

  it("preserves multiple values and timestamp microseconds through storage and database filters", async () => {
    const f = await fixture();
    const emails = randomUUID();
    const instant = randomUUID();
    const result = await f.run(() =>
      f.configure.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          ...[
            { id: emails, valueType: "text" as const, multiple: true },
            { id: instant, valueType: "dateTime" as const, multiple: false },
          ].map((entry) => ({
            operation: "putField" as const,
            field: {
              ...entry,
              typeId: f.id("organization"),
              label: entry.multiple ? "Emails" : "Instant",
              behavior: { kind: "input" as const },
              required: false,
              archived: false,
              position: 10,
              options: [],
            },
          })),
        ],
      }),
    );
    expect(result).toMatchObject({ ok: true });
    const time = "2026-09-28T14:23:45.123456+02:00";
    const created = await f.mutation(
      {
        action: "create",
        typeId: f.id("organization"),
        fields: [
          { fieldId: f.id("organization.name"), value: textValue("Precision") },
          {
            fieldId: emails,
            value: {
              kind: "textList",
              value: ["one@example.test", " two@example.test"],
            },
          },
          { fieldId: instant, value: { kind: "dateTime", value: time } },
        ],
      },
      f.admin,
      randomUUID(),
      2,
    );
    expect(created).toMatchObject({ ok: true });
    const found = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: f.id("organization"),
          filters: [
            {
              fieldId: emails,
              operator: "eq",
              value: textValue("one@example.test"),
            },
            {
              fieldId: instant,
              operator: "eq",
              value: { kind: "dateTime", value: "2026-09-28T12:23:45.123456Z" },
            },
          ],
        }),
      ),
    );
    expect(found).toMatchObject({ ok: true, data: { total: 1 } });
    if (!found.ok) throw new Error("Query failed");
    expect(found.data.records[0].fields.find((field) => field.fieldId === instant)?.result).toEqual({
      state: "value",
      value: { kind: "dateTime", value: time },
    });
    expect(found.data.records[0].fields.find((field) => field.fieldId === emails)?.result).toEqual({
      state: "value",
      value: {
        kind: "textList",
        value: ["one@example.test", " two@example.test"],
      },
    });
    for (const [operator, value, total] of [
      ["contains", "example.test, two", 0],
      ["contains", "TWO@", 1],
      ["startsWith", " two@", 1],
      ["contains", "%", 0],
    ] as const) {
      expect(
        await f.run(() =>
          f.query.invoke(
            RecordQuerySchema.parse({
              typeId: f.id("organization"),
              filters: [{ fieldId: emails, operator, value: textValue(value) }],
            }),
          ),
        ),
      ).toMatchObject({ ok: true, data: { total } });
    }
    const grouped = await f.run(() =>
      f.measure.invoke(
        RecordMeasureSchema.parse({
          source: { typeId: f.id("organization") },
          aggregation: "count",
          valueFieldId: null,
          groupBy: { fieldId: instant, path: [] },
        }),
      ),
    );
    expect(grouped).toMatchObject({
      ok: true,
      data: {
        groups: [
          {
            label: {
              state: "value",
              value: { kind: "dateTime", value: "2026-09-28T12:23:45.123456Z" },
            },
          },
        ],
      },
    });
  });

  it("stores, filters, groups and converts multiple choice values", async () => {
    const f = await fixture();
    const tags = randomUUID();
    const tier = randomUUID();
    const option = (id: string) => ({ id, label: id.toUpperCase(), color: null, attributes: [] });
    const field = (id: string, label: string, multiple: boolean, options: string[]) => ({
      id,
      typeId: f.id("organization"),
      label,
      valueType: "select" as const,
      multiple,
      behavior: { kind: "input" as const },
      required: false,
      archived: false,
      position: 10,
      options: options.map(option),
    });
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            { operation: "putField", field: field(tags, "Tags", true, ["alpha", "beta", "gamma"]) },
            { operation: "putField", field: field(tier, "Tier", false, ["gold", "silver"]) },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const create = async (name: string, values: Array<{ fieldId: string; value: RecordScalar }>) => {
      const result = await f.mutation(
        {
          action: "create",
          typeId: f.id("organization"),
          fields: [{ fieldId: f.id("organization.name"), value: textValue(name) }, ...values],
        },
        f.admin,
        randomUUID(),
        2,
      );
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, data: { status: "completed" } });
    };
    await create("Both tags", [
      { fieldId: tags, value: { kind: "selectList", value: ["beta", "alpha"] } },
      { fieldId: tier, value: { kind: "select", value: "gold" } },
    ]);
    await create("Beta only", [{ fieldId: tags, value: { kind: "selectList", value: ["beta"] } }]);
    await create("Untagged", []);
    for (const value of [
      { kind: "selectList", value: ["delta"] },
      { kind: "select", value: "alpha" },
      { kind: "textList", value: ["alpha"] },
    ] as RecordScalar[]) {
      expect(
        await f.mutation(
          {
            action: "create",
            typeId: f.id("organization"),
            fields: [
              { fieldId: f.id("organization.name"), value: textValue("Rejected") },
              { fieldId: tags, value },
            ],
          },
          f.admin,
          randomUUID(),
          2,
        ),
      ).toMatchObject({ ok: false });
    }
    expect(RecordScalarSchema.safeParse({ kind: "selectList", value: ["alpha", "alpha"] }).success).toBe(false);
    const names = async (filters: unknown[], sort: unknown[] = []) => {
      const result = await f.run(() =>
        f.query.invoke(RecordQuerySchema.parse({ typeId: f.id("organization"), filters, sort })),
      );
      if (!result.ok) return null;
      return result.data.records
        .map((record) => {
          const name = record.fields.find((value) => value.fieldId === f.id("organization.name"))?.result;
          return name?.state === "value" && name.value.kind === "text" ? name.value.value : "";
        })
        .filter((name) => ["Both tags", "Beta only", "Untagged"].includes(name))
        .sort();
    };
    const choose = (...ids: string[]) => ids.map((id) => ({ kind: "select", value: id }));
    expect(await names([{ fieldId: tags, operator: "in", value: null, values: choose("alpha") }])).toEqual([
      "Both tags",
    ]);
    expect(await names([{ fieldId: tags, operator: "in", value: null, values: choose("beta") }])).toEqual([
      "Beta only",
      "Both tags",
    ]);
    expect(await names([{ fieldId: tags, operator: "all", value: null, values: choose("alpha", "beta") }])).toEqual([
      "Both tags",
    ]);
    expect(await names([{ fieldId: tags, operator: "notIn", value: null, values: choose("alpha") }])).toEqual([
      "Beta only",
      "Untagged",
    ]);
    expect(await names([{ fieldId: tags, operator: "empty", value: null }])).toEqual(["Untagged"]);
    expect(await names([{ fieldId: tags, operator: "notEmpty", value: null }])).toEqual(["Beta only", "Both tags"]);
    expect(await names([{ fieldId: tags, operator: "in", value: null, values: choose("delta") }])).toBeNull();
    expect(await names([], [{ fieldId: tags, direction: "asc" }])).toBeNull();
    const read = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: f.id("organization"),
          filters: [{ fieldId: tags, operator: "all", value: null, values: choose("alpha", "beta") }],
        }),
      ),
    );
    if (!read.ok) throw new Error("Query failed");
    expect(read.data.records[0].fields.find((value) => value.fieldId === tags)?.result).toEqual({
      state: "value",
      value: { kind: "selectList", value: ["beta", "alpha"] },
    });
    const grouped = await f.run(() =>
      f.measure.invoke(
        RecordMeasureSchema.parse({
          source: { typeId: f.id("organization") },
          aggregation: "count",
          valueFieldId: null,
          groupBy: { fieldId: tags, path: [] },
        }),
      ),
    );
    if (!grouped.ok) throw new Error(JSON.stringify(grouped));
    const countFor = (id: string | null) =>
      grouped.data.groups.find((group) =>
        id === null
          ? group.label.state === "missing"
          : group.label.state === "value" && group.label.value.kind === "select" && group.label.value.value === id,
      )?.result;
    expect(countFor("alpha")).toMatchObject({ state: "value", value: { kind: "decimal", value: "1" } });
    expect(countFor("beta")).toMatchObject({ state: "value", value: { kind: "decimal", value: "2" } });
    expect(countFor("gamma")).toBeUndefined();
    const model = await f.run(() => f.repo.getModel());
    const stored = (id: string) =>
      omit(recordInvariant(model.fields.find((candidate) => candidate.id === id)), "publishedSummary");
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putField", field: { ...stored(tier), multiple: true } }],
        }),
      ),
    ).toMatchObject({ ok: true });
    const converted = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: f.id("organization"),
          filters: [{ fieldId: tier, operator: "in", value: null, values: choose("gold") }],
        }),
      ),
    );
    if (!converted.ok) throw new Error("Query failed");
    expect(converted.data.records[0].fields.find((value) => value.fieldId === tier)?.result).toEqual({
      state: "value",
      value: { kind: "selectList", value: ["gold"] },
    });
    const single = { operation: "putField" as const, field: { ...stored(tags), multiple: false } };
    expect(
      await f.run(() => f.preview.invoke({ expectedRevision: 3, idempotencyKey: randomUUID(), operations: [single] })),
    ).toMatchObject({
      ok: true,
      data: { issues: expect.arrayContaining([expect.objectContaining({ code: "existing_values_incompatible" })]) },
    });
    expect(
      await f.run(() =>
        f.configure.invoke({ expectedRevision: 3, idempotencyKey: randomUUID(), operations: [single] }),
      ),
    ).toMatchObject({ ok: false });
  });

  it("calculates exact line totals, live and saved pricing, missing and zero probabilities", async () => {
    const f = await fixture();
    const a = await f.create("service", "A", [["service.amount", decimal("1000")]]);
    const b = await f.create("service", "B", [["service.amount", decimal("200")]]);
    const deal = await f.create("deal", "Deal", [
      ["deal.stage", { kind: "select", value: f.id("deal.stage.proposal") }],
    ]);
    const line = async (service: RecordRef, quantity: string) =>
      f.create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal(quantity, null)]],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    const first = await line(a, "2");
    await line(b, "3");
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("2600"),
    });
    expect(await f.value(deal, "deal.totalQuantity")).toEqual({
      state: "value",
      value: decimal("5", null),
    });
    expect(await f.value(deal, "deal.weightedValue")).toEqual({
      state: "value",
      value: decimal("1560"),
    });
    expect(await f.update(first, [["lineItem.pricingMode", { kind: "select", value: "saved" }]])).toMatchObject({
      ok: true,
    });
    expect(await f.value(first, "lineItem.savedPrice")).toEqual({
      state: "value",
      value: decimal("1000"),
    });
    await f.update(a, [["service.amount", decimal("1200")]]);
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("2600"),
    });
    await f.update(first, [["lineItem.pricingMode", { kind: "select", value: "live" }]]);
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("3000"),
    });
    expect(await f.value(deal, "deal.weightedValue")).toEqual({
      state: "value",
      value: decimal("1800"),
    });
    await line(a, "0.5");
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("3600"),
    });
    await f.update(deal, [["deal.stage", { kind: "select", value: f.id("deal.stage.lost") }]]);
    expect(await f.value(deal, "deal.weightedValue")).toEqual({
      state: "value",
      value: decimal("0"),
    });
    await f.update(deal, [["deal.stage", null]]);
    expect(await f.value(deal, "deal.weightedValue")).toEqual({
      state: "missing",
    });
  });

  it("counts equal values separately and preserves full attribution across organization groups", async () => {
    const f = await fixture();
    const service = await f.create("service", "Service", [["service.amount", decimal("10")]]);
    const organizations = await Promise.all(["A", "B"].map((name) => f.create("organization", name)));
    for (const name of ["One", "Two"]) {
      const deal = await f.create("deal", name);
      for (const organization of organizations) {
        expect(
          await f.mutation({
            action: "link",
            relationId: f.id("deal.organizations"),
            source: deal,
            target: organization,
          }),
        ).toMatchObject({ ok: true });
      }

      await f.create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal("2", null)]],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    }
    const measure = {
      source: { typeId: f.id("deal") },
      aggregation: "sum",
      valueFieldId: f.id("deal.totalValue"),
      groupBy: null,
    };
    expect(await f.run(() => f.measure.invoke(RecordMeasureSchema.parse(measure)))).toMatchObject({
      ok: true,
      data: {
        groups: [{ count: 2, result: { state: "value", value: decimal("40") } }],
      },
    });
    const grouped = await f.run(() =>
      f.measure.invoke(
        RecordMeasureSchema.parse({
          ...measure,
          groupBy: {
            path: [{ relationId: f.id("deal.organizations"), direction: "outgoing" }],
            fieldId: null,
          },
        }),
      ),
    );
    expect(grouped).toMatchObject({
      ok: true,
      data: {
        attribution: "full",
        total: { count: 2, result: { state: "value", value: decimal("40") } },
        groups: [
          { count: 2, result: { state: "value", value: decimal("40") } },
          { count: 2, result: { state: "value", value: decimal("40") } },
        ],
      },
    });
    const quantities = {
      source: { typeId: f.id("lineItem") },
      aggregation: "sum",
      valueFieldId: f.id("lineItem.quantity"),
      groupBy: null,
    };
    expect(await f.run(() => f.measure.invoke(RecordMeasureSchema.parse(quantities)))).toMatchObject({
      ok: true,
      data: {
        groups: [{ count: 2, result: { state: "value", value: decimal("4", null) } }],
      },
    });
    expect(
      await f.run(() =>
        f.measure.invoke(
          RecordMeasureSchema.parse({
            ...quantities,
            groupBy: {
              path: [{ relationId: f.id("lineItem.service"), direction: "outgoing" }],
              fieldId: null,
            },
          }),
        ),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        groups: [{ count: 2, result: { state: "value", value: decimal("4", null) } }],
      },
    });
  });

  it("filters terminal measure groups independently from source admission and protects widget dependencies", async () => {
    const f = await fixture();
    const other = await fixture();
    const alpha = await f.create("organization", "Alpha");
    const beta = await f.create("organization", "Beta");
    const service = await f.create("service", "Service", [["service.amount", decimal("20")]]);
    for (const [name, organizations] of [
      ["Both", [alpha, beta]],
      ["Beta only", [beta]],
      ["Unlinked", []],
    ] as const) {
      const deal = await f.create("deal", name);
      for (const organization of organizations) {
        expect(
          await f.mutation({
            action: "link",
            relationId: f.id("deal.organizations"),
            source: deal,
            target: organization,
          }),
        ).toMatchObject({ ok: true });
      }
      await f.create(
        "lineItem",
        "Line",
        [],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    }
    const path = [{ relationId: f.id("deal.organizations"), direction: "outgoing" }];
    const filter = {
      filters: [
        {
          fieldId: f.id("organization.name"),
          operator: "eq",
          value: textValue("Alpha"),
        },
      ],
    };
    const measure = RecordMeasureSchema.parse({
      source: { typeId: f.id("deal") },
      aggregation: "sum",
      valueFieldId: f.id("deal.totalValue"),
      groupBy: { path, fieldId: null, filter },
    });
    const query = (input = measure, as = f.admin) => f.run(() => f.measure.invoke(input), as);
    expect(await query()).toMatchObject({
      ok: true,
      data: {
        total: { count: 3, result: { state: "value", value: decimal("60") } },
        groups: [
          {
            record: alpha,
            count: 1,
            result: { state: "value", value: decimal("20") },
          },
        ],
      },
    });
    expect(
      await query(
        RecordMeasureSchema.parse({
          ...measure,
          source: {
            ...measure.source,
            relatedFilters: [{ path, operator: "any", ...filter }],
          },
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        total: { count: 1, result: { state: "value", value: decimal("20") } },
        groups: [
          {
            record: alpha,
            count: 1,
            result: { state: "value", value: decimal("20") },
          },
        ],
      },
    });
    for (const fieldId of [other.id("organization.name"), f.id("deal.name")]) {
      expect(
        await query(
          RecordMeasureSchema.parse({
            ...measure,
            groupBy: {
              ...measure.groupBy,
              filter: {
                filters: [{ fieldId, operator: "eq", value: textValue("Alpha") }],
              },
            },
          }),
        ),
      ).toMatchObject({ ok: false });
    }
    expect(
      await query(
        RecordMeasureSchema.parse({
          ...measure,
          groupBy: { ...measure.groupBy, filter: { search: "absent" } },
        }),
      ),
    ).toMatchObject({ ok: true, data: { total: { count: 3 }, groups: [] } });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(f.id("deal"), [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setGrants(alpha.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(alpha, [f.member.id]);
      }),
    );
    const count = RecordMeasureSchema.parse({
      ...measure,
      aggregation: "count",
      valueFieldId: null,
    });
    expect(await query(count, f.member)).toMatchObject({
      ok: true,
      data: { total: { count: 3 }, groups: [{ record: alpha, count: 1 }] },
    });
    await f.run(() => runInTransaction(() => f.repo.setAssignments(alpha, [])));
    expect(await query(count, f.member)).toMatchObject({
      ok: true,
      data: { total: { count: 3 }, groups: [] },
    });
    const widget = await f.run(() =>
      f.writeWidget.invoke({
        name: "Alpha deal value",
        measure: RecordMeasureSchema.parse({
          ...measure,
          groupBy: {
            ...measure.groupBy,
            filter: {
              ...filter,
              relatedFilters: [
                {
                  path: [
                    {
                      relationId: f.id("contact.organizations"),
                      direction: "incoming",
                    },
                  ],
                  operator: "none",
                  filters: [],
                },
              ],
            },
          },
        }),
        displayOptions: { displayType: DisplayType.verticalBarChart },
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        isTemplate: false,
      }),
    );
    expect(widget).toMatchObject({ ok: true });
    if (!widget.ok) throw widget.error;
    const widgetId = widget.data.id;
    const relation = recordInvariant(
      f.model.relationships.find((relation) => relation.id === f.id("contact.organizations")),
    );
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "delete", target: { kind: "relationship", id: relation.id } }],
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        deletion: {
          cleaned: expect.arrayContaining([
            expect.objectContaining({ consumer: expect.objectContaining({ kind: "widget", id: widgetId }) }),
          ]),
        },
      },
    });
  });

  it("does not attribute incomplete measure paths to an empty group when an endpoint exists", async () => {
    const f = await fixture();
    const deal = await f.create("deal", "Linked");
    await f.create("deal", "Empty");
    const service = await f.create("service", "Visible");
    const hidden = await f.create("service", "Hidden");
    for (const target of [service, service, hidden, null]) {
      await f.create(
        "lineItem",
        "Line",
        [],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          ...(target
            ? [
                {
                  relationId: f.id("lineItem.service"),
                  direction: "outgoing" as const,
                  record: target,
                },
              ]
            : []),
        ],
      );
    }
    const measure = RecordMeasureSchema.parse({
      source: { typeId: deal.typeId },
      aggregation: "count",
      valueFieldId: null,
      groupBy: {
        path: [
          { relationId: f.id("lineItem.deal"), direction: "incoming" },
          { relationId: f.id("lineItem.service"), direction: "outgoing" },
        ],
        fieldId: null,
      },
    });
    const query = () => f.run(() => f.measure.invoke(measure));
    expect(await query()).toMatchObject({
      ok: true,
      data: {
        total: { count: 2 },
        groups: expect.arrayContaining([
          expect.objectContaining({ record: service, count: 1 }),
          expect.objectContaining({ record: hidden, count: 1 }),
          expect.objectContaining({
            record: null,
            label: { state: "missing" },
            count: 1,
          }),
        ]),
      },
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(service, [f.member.id]);
      }),
    );
    const restricted = await f.run(() => f.measure.invoke(measure), f.member);
    expect(restricted).toMatchObject({
      ok: true,
      data: {
        groups: expect.arrayContaining([
          expect.objectContaining({ record: service, count: 1 }),
          expect.objectContaining({
            record: null,
            label: { state: "restricted" },
            count: null,
          }),
          expect.objectContaining({
            record: null,
            label: { state: "missing" },
            count: 1,
          }),
        ]),
      },
    });
    expect(JSON.stringify(restricted)).not.toContain(hidden.recordId);
  });

  it("keeps aggregate inputs restricted and reports mixed currencies explicitly", async () => {
    const f = await fixture();
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.id("deal"), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const deal = await f.create("deal", "Visible");
    const service = await f.create("service", "Private", [["service.amount", decimal("10")]]);
    await f.create(
      "lineItem",
      "Private",
      [],
      [
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
      ],
    );
    expect(
      await f.run(
        () =>
          f.measure.invoke(
            RecordMeasureSchema.parse({
              source: { typeId: deal.typeId },
              aggregation: "sum",
              valueFieldId: f.id("deal.totalValue"),
              groupBy: null,
            }),
          ),
        f.member,
      ),
    ).toMatchObject({
      ok: true,
      data: { groups: [{ result: { state: "restricted" } }] },
    });
    await f.create("service", "Other currency", [["service.amount", decimal("10", "USD")]]);
    expect(
      await f.run(() =>
        f.measure.invoke(
          RecordMeasureSchema.parse({
            source: { typeId: service.typeId },
            aggregation: "sum",
            valueFieldId: f.id("service.amount"),
            groupBy: null,
          }),
        ),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        groups: [{ result: { state: "error", code: "currency_mismatch" } }],
      },
    });
    expect(
      await f.run(() =>
        f.measure.invoke(
          RecordMeasureSchema.parse({
            source: { typeId: f.id("task") },
            aggregation: "count",
            valueFieldId: null,
            groupBy: null,
          }),
        ),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        groups: [{ count: 0, result: { state: "value", value: decimal("0", null) } }],
      },
    });
  });

  it("distinguishes restricted grouping paths from genuinely unlinked records without disclosing group totals", async () => {
    const f = await fixture();
    const visible = await f.create("deal", "Visible deal");
    const hidden = await f.create("deal", "Hidden deal");
    for (const [value, deal] of [
      ["10", visible],
      ["20", hidden],
    ] as const) {
      const service = await f.create("service", `Service ${value}`, [["service.amount", decimal(value)]]);
      await f.create(
        "lineItem",
        `Line ${value}`,
        [],
        [
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
        ],
      );
    }
    await f.create("service", "Unlinked", [["service.amount", decimal("30")]]);
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setAssignments(visible, [f.member.id]);
        await f.repo.setGrants(visible.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setGrants(f.id("service"), [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
      }),
    );
    const measure = RecordMeasureSchema.parse({
      source: { typeId: f.id("service") },
      aggregation: "sum",
      valueFieldId: f.id("service.amount"),
      groupBy: {
        path: [
          { relationId: f.id("lineItem.service"), direction: "incoming" },
          { relationId: f.id("lineItem.deal"), direction: "outgoing" },
        ],
        fieldId: null,
      },
    });
    const result = await f.run(() => f.measure.invoke(measure), f.member);
    expect(result).toMatchObject({
      ok: true,
      data: {
        total: { count: 3, result: { state: "value", value: decimal("60") } },
      },
    });
    if (!result.ok) throw result.error;
    expect(result.data.groups).toHaveLength(3);
    expect(result.data.groups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          record: visible,
          result: { state: "value", value: decimal("10") },
        }),
        expect.objectContaining({
          record: null,
          label: { state: "restricted" },
          count: null,
          result: { state: "restricted" },
        }),
        expect.objectContaining({
          record: null,
          label: { state: "missing" },
          result: { state: "value", value: decimal("30") },
        }),
      ]),
    );
    expect(JSON.stringify(result)).not.toContain(hidden.recordId);
    expect(JSON.stringify(result)).not.toContain("Hidden deal");
    const counts = await f.run(
      () =>
        f.measure.invoke({
          ...measure,
          aggregation: "count",
          valueFieldId: null,
        }),
      f.member,
    );
    expect(counts).toMatchObject({
      ok: true,
      data: {
        groups: expect.arrayContaining([
          expect.objectContaining({
            label: { state: "restricted" },
            result: { state: "restricted" },
          }),
        ]),
      },
    });
  });

  it("filters relationship paths at the same terminal record, preserves source grain, and checks access at every hop", async () => {
    const f = await fixture();
    const other = await fixture();
    const selected = await f.create("deal", "Matching deal");
    const split = await f.create("deal", "Split conditions");
    const unlinked = await f.create("deal", "No lines");
    const wanted = await f.create("service", "Support", [["service.amount", decimal("200")]]);
    const cheap = await f.create("service", "Support", [["service.amount", decimal("10")]]);
    const expensive = await f.create("service", "Consulting", [["service.amount", decimal("400")]]);
    for (const [deal, service] of [
      [selected, wanted],
      [selected, wanted],
      [split, cheap],
      [split, expensive],
    ]) {
      await f.create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal("1", null)]],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    }
    const source = RecordQuerySchema.parse({
      typeId: f.id("deal"),
      relatedFilters: [
        {
          path: [
            { relationId: f.id("lineItem.deal"), direction: "incoming" },
            { relationId: f.id("lineItem.service"), direction: "outgoing" },
          ],
          operator: "any",
          filters: [
            {
              fieldId: f.id("service.name"),
              operator: "eq",
              value: textValue("Support"),
            },
            {
              fieldId: f.id("service.amount"),
              operator: "gte",
              value: decimal("100"),
            },
          ],
        },
      ],
    });
    const query = (input = source, as = f.admin) => f.run(() => f.query.invoke(input), as);
    const matches = await query();
    expect(matches).toMatchObject({
      ok: true,
      data: { total: 1, records: [{ ref: selected }] },
    });
    const none = RecordQuerySchema.parse({
      ...source,
      relatedFilters: source.relatedFilters?.map((filter) => ({
        ...filter,
        operator: "none",
      })),
    });
    const unmatched = await query(none);
    expect(unmatched).toMatchObject({ ok: true, data: { total: 2 } });
    if (!unmatched.ok) throw unmatched.error;
    expect(unmatched.data.records.map((record) => record.ref)).toEqual(expect.arrayContaining([split, unlinked]));
    const measure = RecordMeasureSchema.parse({
      source: { typeId: source.typeId, relatedFilters: source.relatedFilters },
      aggregation: "sum",
      valueFieldId: f.id("deal.totalValue"),
      groupBy: null,
    });
    expect(await f.run(() => f.measure.invoke(measure))).toMatchObject({
      ok: true,
      data: {
        total: { count: 1, result: { state: "value", value: decimal("400") } },
      },
    });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(selected.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setGrants(wanted.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(selected, [f.member.id]);
        await f.repo.setAssignments(wanted, [f.member.id]);
      }),
    );
    expect(await query(source, f.member)).toMatchObject({
      ok: true,
      data: { total: 1 },
    });
    await f.run(() => runInTransaction(() => f.repo.setAssignments(wanted, [])));
    expect(await query(source, f.member)).toMatchObject({
      ok: true,
      data: { total: 0 },
    });
    expect(await query(none, f.member)).toMatchObject({
      ok: true,
      data: { total: 1 },
    });
    const related = recordInvariant(source.relatedFilters?.[0]);
    const foreignPath = RecordQuerySchema.parse({
      ...source,
      relatedFilters: [
        {
          ...related,
          path: [{ relationId: other.id("lineItem.deal"), direction: "incoming" }],
        },
      ],
    });
    const foreignField = RecordQuerySchema.parse({
      ...source,
      relatedFilters: [
        {
          ...related,
          filters: [
            {
              fieldId: other.id("service.name"),
              operator: "eq",
              value: textValue("Support"),
            },
          ],
        },
      ],
    });
    expect(await query(foreignPath)).toMatchObject({ ok: false });
    expect(await query(foreignField)).toMatchObject({ ok: false });
    const widget = await f.run(() =>
      f.writeWidget.invoke({
        name: "Related value",
        measure,
        displayOptions: { displayType: DisplayType.verticalBarChart },
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        isTemplate: false,
      }),
    );
    expect(widget).toMatchObject({ ok: true });
    if (!widget.ok) throw widget.error;
    const widgetId = widget.data.id;
    const relation = recordInvariant(
      f.model.relationships.find((relation) => relation.id === f.id("lineItem.service")),
    );
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "delete", target: { kind: "relationship", id: relation.id } }],
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        deletion: {
          cleaned: expect.arrayContaining([
            expect.objectContaining({ consumer: expect.objectContaining({ kind: "widget", id: widgetId }) }),
          ]),
        },
      },
    });
  });

  it("enforces own-record access, fresh permission revocation and tenant-qualified field references", async () => {
    const f = await fixture();
    const other = await fixture();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(f.id("organization"), [
          {
            roleId: f.memberRole.id,
            actions: ["create", "readOwn", "update", "delete"],
          },
        ]),
      ),
    );
    const owned = await f.mutation(
      {
        action: "create",
        typeId: f.id("organization"),
        fields: [{ fieldId: f.id("organization.name"), value: textValue("Mine") }],
      },
      f.member,
    );
    expect(owned).toMatchObject({ ok: true });
    const unassigned = await f.create("organization", "Private");
    expect(await f.run(() => f.read.invoke(unassigned), f.member)).toMatchObject({ ok: false });
    expect(
      await f.mutation({
        action: "create",
        typeId: f.id("organization"),
        fields: [
          {
            fieldId: other.id("organization.name"),
            value: textValue("Cross tenant"),
          },
        ],
      }),
    ).toMatchObject({ ok: false });
    const before = await f.run(() => f.repo.countRecordsCompanyWide([f.id("organization")]));
    expect(before).toBe(2);
    await runWithoutTenant(() =>
      prisma.recordTypeGrant.deleteMany({
        where: { companyId: f.company.id, roleId: f.memberRole.id },
      }),
    );
    expect(
      await f.mutation(
        {
          action: "create",
          typeId: f.id("organization"),
          fields: [{ fieldId: f.id("organization.name"), value: textValue("Revoked") }],
        },
        f.member,
      ),
    ).toMatchObject({ ok: false });
  });

  it("projects bounded bidirectional links without exposing hidden records or confusing colliding UUIDs", async () => {
    const f = await fixture();
    const organization = await f.create("organization", "Customer");
    const targets: RecordRef[] = [];
    for (const name of ["Visible one", "Visible two", "Hidden deal"]) {
      targets.push(
        await f.create(
          "deal",
          name,
          [],
          [
            {
              relationId: f.id("deal.organizations"),
              direction: "outgoing",
              record: organization,
            },
          ],
        ),
      );
    }
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(organization.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setGrants(f.id("deal"), [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        for (const ref of targets.slice(0, 2)) await f.repo.setAssignments(ref, [f.member.id]);
        const collision = {
          typeId: f.id("service"),
          recordId: targets[0].recordId,
        };
        await f.repo.create(collision, []);
        await f.repo.setValue(
          collision,
          f.id("service.name"),
          { state: "value", value: textValue("Unrelated duplicate UUID") },
          1,
        );
      }),
    );
    const selection = {
      relationId: f.id("deal.organizations"),
      direction: "incoming",
      limit: 1,
    };
    const query = RecordQuerySchema.parse({
      typeId: organization.typeId,
      includeRelationships: [selection],
    });
    const result = await f.run(() => f.query.invoke(query), f.member);
    expect(result).toMatchObject({
      ok: true,
      data: {
        total: 1,
        records: [{ relationships: [{ readableCount: 2, hasMore: true }] }],
      },
    });
    if (!result.ok) throw result.error;
    const summary = result.data.records[0].relationships[0];
    expect(summary.records).toHaveLength(1);
    expect(summary.records[0].ref.typeId).toBe(f.id("deal"));
    expect(targets.slice(0, 2)).toContainEqual(summary.records[0].ref);
    expect(summary.records[0].title).toMatchObject({
      state: "value",
      value: { kind: "text", value: expect.stringMatching(/^Visible /) },
    });
    const reverse = await f.run(
      () =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: f.id("deal"),
            includeRelationships: [{ ...selection, direction: "outgoing" }],
          }),
        ),
      f.member,
    );
    expect(reverse).toMatchObject({ ok: true, data: { total: 2 } });
    if (!reverse.ok) throw reverse.error;
    for (const row of reverse.data.records) {
      expect(row.relationships[0]).toMatchObject({
        readableCount: 1,
        hasMore: false,
        records: [
          {
            ref: organization,
            title: { state: "value", value: textValue("Customer") },
          },
        ],
      });
      expect(row.assignedUserIds).toEqual([f.member.id]);
      expect(row.assignedUsers).toEqual([]);
    }
    await f.run(() => runInTransaction(() => f.repo.setGrants(f.id("deal"), [])));
    expect(await f.run(() => f.query.invoke(query), f.member)).toMatchObject({
      ok: true,
      data: {
        records: [
          {
            relationships: [{ readableCount: 0, hasMore: false, records: [] }],
          },
        ],
      },
    });
    const foreign = await fixture();
    expect(await foreign.run(() => foreign.query.invoke(query))).toMatchObject({
      ok: false,
    });
    expect(
      await f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            ...query,
            includeRelationships: [
              {
                relationId: foreign.id("deal.organizations"),
                direction: "incoming",
              },
            ],
          }),
        ),
      ),
    ).toMatchObject({ ok: false });
  });

  it("projects, filters and groups relationship paths at record grain with bounded pages and duplicate line items", async () => {
    const f = await fixture();
    const a = await f.create("service", "Service A", [["service.amount", decimal("1000")]]);
    const b = await f.create("service", "Service B", [["service.amount", decimal("200")]]);
    const first = await f.create("deal", "A deal");
    const second = await f.create("deal", "B deal");
    const empty = await f.create("deal", "Empty deal");
    for (const [deal, service, quantity] of [
      [first, a, "2"],
      [first, a, "1"],
      [first, b, "3"],
      [second, a, "1"],
    ] as const) {
      await f.create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal(quantity, null)]],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    }
    const pathId = f.id("deal.services.path");
    const query = RecordQuerySchema.parse({
      typeId: first.typeId,
      includePaths: [{ pathId, limit: 1 }],
      sort: [{ fieldId: f.id("deal.name"), direction: "asc" }],
    });
    const projected = await f.run(() => f.query.invoke(query));
    expect(projected).toMatchObject({
      ok: true,
      data: {
        total: 3,
        records: [
          {
            ref: first,
            relationshipPaths: [{ pathId, readableCount: 2, hasMore: true }],
          },
          {
            ref: second,
            relationshipPaths: [
              {
                pathId,
                readableCount: 1,
                hasMore: false,
                records: [{ ref: a }],
              },
            ],
          },
          {
            ref: empty,
            relationshipPaths: [{ pathId, readableCount: 0, hasMore: false, records: [] }],
          },
        ],
      },
    });
    if (!projected.ok) throw projected.error;
    expect(projected.data.records[0].relationshipPaths?.[0].records).toHaveLength(1);
    const reverse = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: a.typeId,
          includePaths: [{ pathId: f.id("service.deals.path") }],
          sort: [{ fieldId: f.id("service.name"), direction: "asc" }],
        }),
      ),
    );
    expect(reverse).toMatchObject({
      ok: true,
      data: {
        records: [
          {
            ref: a,
            relationshipPaths: [
              {
                readableCount: 2,
                records: expect.arrayContaining([
                  {
                    ref: first,
                    title: { state: "value", value: textValue("A deal") },
                  },
                  {
                    ref: second,
                    title: { state: "value", value: textValue("B deal") },
                  },
                ]),
              },
            ],
          },
          { ref: b, relationshipPaths: [{ readableCount: 1 }] },
        ],
      },
    });
    const grouped = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          ...query,
          grouping: { field: `path:${pathId}` },
          groupPage: { perGroup: 1 },
          groupSummaries: [{ fieldId: f.id("deal.totalValue"), aggregation: "sum" }],
        }),
      ),
    );
    expect(grouped).toMatchObject({
      ok: true,
      data: {
        total: 3,
        grouping: {
          membershipTotal: 4,
          supportsDragWriteBack: false,
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: a.recordId,
              count: 2,
              hasMore: true,
              itemIds: [first.recordId],
              summaries: [
                expect.objectContaining({
                  result: { state: "value", value: decimal("4600") },
                }),
              ],
            }),
            expect.objectContaining({
              key: b.recordId,
              count: 1,
              summaries: [
                expect.objectContaining({
                  result: { state: "value", value: decimal("3600") },
                }),
              ],
            }),
            expect.objectContaining({
              key: "__empty__",
              count: 1,
              itemIds: [empty.recordId],
            }),
          ]),
        },
      },
    });
    await f.create(
      "lineItem",
      "Incomplete line",
      [],
      [
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: first,
        },
      ],
    );
    const partial = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          ...query,
          grouping: { field: `path:${pathId}` },
        }),
      ),
    );
    expect(partial).toMatchObject({
      ok: true,
      data: {
        grouping: {
          membershipTotal: 4,
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: "__empty__",
              itemIds: [empty.recordId],
            }),
          ]),
        },
      },
    });
    const path = recordInvariant(f.model.types.find((type) => type.id === first.typeId)?.relationshipPaths?.[0]).path;
    for (const [recordIds, operator, total] of [
      [[a.recordId], "any", 2],
      [[b.recordId], "none", 2],
      [[], "any", 0],
      [[], "none", 3],
    ] as const) {
      expect(
        await f.run(() =>
          f.query.invoke(
            RecordQuerySchema.parse({
              typeId: first.typeId,
              relatedFilters: [{ path, operator, recordIds, filters: [] }],
            }),
          ),
        ),
      ).toMatchObject({ ok: true, data: { total } });
    }
    const choices = await f.run(() =>
      f.choices.invoke(
        RecordChoicesSchema.parse({
          typeId: a.typeId,
          throughPath: { ref: first, pathId },
          pageSize: 1,
        }),
      ),
    );
    expect(choices).toMatchObject({
      ok: true,
      data: { total: 2, pageSize: 1 },
    });
    if (!choices.ok) throw choices.error;
    expect(choices.data.records).toHaveLength(1);
    const presentation = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId: first.typeId,
        params: {
          filters: [
            {
              field: `path:${pathId}`,
              operator: FilterOperator.in,
              value: [b.recordId],
            },
          ],
          grouping: { field: `path:${pathId}` },
        },
      }),
    );
    expect(presentation).toMatchObject({
      ok: true,
      data: { result: { items: [{ ref: first }], pagination: { total: 1 } } },
    });
  });

  it("bounds a paginated relationship path with hundreds of linked records even before tenant statistics catch up", async () => {
    const f = await fixture();
    const service = await f.create("service", "Shared catalogue service", [["service.amount", decimal("10")]]);
    const deals = Array.from({ length: 600 }, () => randomUUID());
    const lines = deals.map(() => randomUUID());
    await f.run(() =>
      runInTransaction(async () => {
        await prisma.crmRecord.createMany({
          data: [
            ...deals.map((id) => ({
              companyId: f.company.id,
              typeId: f.id("deal"),
              id,
            })),
            ...lines.map((id) => ({
              companyId: f.company.id,
              typeId: f.id("lineItem"),
              id,
            })),
          ],
        });
        await prisma.recordValue.createMany({
          data: deals.map((recordId, index) => ({
            companyId: f.company.id,
            typeId: f.id("deal"),
            recordId,
            fieldId: f.id("deal.name"),
            state: "value",
            textValue: `Linked deal ${index + 1}`,
            schemaRevision: 1,
          })),
        });
        await prisma.recordLink.createMany({
          data: lines.flatMap((sourceId, index) => [
            {
              companyId: f.company.id,
              relationId: f.id("lineItem.deal"),
              sourceTypeId: f.id("lineItem"),
              sourceId,
              targetTypeId: f.id("deal"),
              targetId: deals[index],
            },
            {
              companyId: f.company.id,
              relationId: f.id("lineItem.service"),
              sourceTypeId: f.id("lineItem"),
              sourceId,
              targetTypeId: service.typeId,
              targetId: service.recordId,
            },
          ]),
        });
      }),
    );
    for (const page of [1, 24]) {
      const result = await f.run(() =>
        runInTransaction(
          async () => {
            await prisma.$executeRaw`SET LOCAL statement_timeout = '2000ms'`;
            return f.choices.invoke(
              RecordChoicesSchema.parse({
                typeId: f.id("deal"),
                throughPath: {
                  ref: service,
                  pathId: f.id("service.deals.path"),
                },
                page,
                pageSize: 25,
              }),
            );
          },
          { readOnly: true },
        ),
      );
      expect(result).toMatchObject({
        ok: true,
        data: { total: 600, page, pageSize: 25 },
      });
      if (!result.ok) throw result.error;
      expect(result.data.records).toHaveLength(25);
      expect(new Set(result.data.records.map((record) => record.ref.recordId)).size).toBe(25);
      expect(result.data.records.every((record) => record.title.state === "value")).toBe(true);
    }
  });

  it("enforces path permissions at intermediate and terminal records and rejects foreign or invalid path references", async () => {
    const f = await fixture();
    const foreign = await fixture();
    const a = await f.create("service", "Readable service");
    const b = await f.create("service", "Private service");
    const deal = await f.create("deal", "Visible deal");
    for (const service of [a, b]) {
      await f.create(
        "lineItem",
        "Line",
        [],
        [
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
        ],
      );
    }
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setGrants(a.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(a, [f.member.id]);
        const collision = { typeId: f.id("task"), recordId: a.recordId };
        await f.repo.create(collision, [f.member.id]);
        await f.repo.setValue(
          collision,
          f.id("task.name"),
          { state: "value", value: textValue("Different type, same UUID") },
          1,
        );
      }),
    );
    const pathId = f.id("deal.services.path");
    const query = RecordQuerySchema.parse({
      typeId: deal.typeId,
      includePaths: [{ pathId }],
    });
    const projected = await f.run(() => f.query.invoke(query), f.member);
    expect(projected).toMatchObject({
      ok: true,
      data: {
        records: [
          {
            relationshipPaths: [{ records: [{ ref: a }], readableCount: 1, hasMore: false }],
          },
        ],
      },
    });
    expect(JSON.stringify(projected)).not.toContain(b.recordId);
    expect(JSON.stringify(projected)).not.toContain("Different type");
    expect(
      await f.run(
        () =>
          f.query.invoke(
            RecordQuerySchema.parse({
              ...query,
              grouping: { field: `path:${pathId}` },
            }),
          ),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(
        () =>
          f.choices.invoke(
            RecordChoicesSchema.parse({
              typeId: a.typeId,
              throughPath: { ref: deal, pathId },
            }),
          ),
        f.member,
      ),
    ).toMatchObject({ ok: true, data: { total: 1, records: [{ ref: a }] } });
    for (const invalid of [foreign.id("deal.services.path"), randomUUID()]) {
      expect(
        await f.run(() =>
          f.query.invoke(
            RecordQuerySchema.parse({
              ...query,
              includePaths: [{ pathId: invalid }],
            }),
          ),
        ),
      ).toMatchObject({ ok: false });
      expect(
        await f.run(() =>
          f.choices.invoke(
            RecordChoicesSchema.parse({
              typeId: a.typeId,
              throughPath: { ref: deal, pathId: invalid },
            }),
          ),
        ),
      ).toMatchObject({ ok: false });
    }
    const organization = await f.create("organization", "Intermediate organization");
    await f.mutation({
      action: "link",
      relationId: f.id("deal.organizations"),
      source: deal,
      target: organization,
    });
    const organizationPathId = randomUUID();
    const dealType = recordInvariant(f.model.types.find((type) => type.id === deal.typeId));
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: {
                ...dealType,
                relationshipPaths: [
                  ...(dealType.relationshipPaths ?? []),
                  {
                    id: organizationPathId,
                    label: "Other deals",
                    archived: false,
                    path: [
                      {
                        relationId: f.id("deal.organizations"),
                        direction: "outgoing",
                      },
                      {
                        relationId: f.id("deal.organizations"),
                        direction: "incoming",
                      },
                    ],
                  },
                ],
              },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const intermediateQuery = RecordQuerySchema.parse({
      typeId: deal.typeId,
      includePaths: [{ pathId: organizationPathId }],
    });
    expect(await f.run(() => f.query.invoke(intermediateQuery), f.member)).toMatchObject({
      ok: true,
      data: { records: [{ relationshipPaths: [{ readableCount: 0 }] }] },
    });
    expect(
      await f.run(
        () =>
          f.query.invoke(
            RecordQuerySchema.parse({
              ...intermediateQuery,
              grouping: { field: `path:${organizationPathId}` },
            }),
          ),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.query.invoke(intermediateQuery))).toMatchObject({
      ok: true,
      data: {
        records: [
          {
            relationshipPaths: [{ readableCount: 1, records: [{ ref: deal }] }],
          },
        ],
      },
    });
  });

  it("keeps path identities stable across renaming and blocks changes that break saved views", async () => {
    const f = await fixture();
    const dealType = recordInvariant(f.model.types.find((type) => type.id === f.id("deal")));
    const path = recordInvariant(dealType.relationshipPaths?.[0]);
    expect(
      await f.run(() =>
        executeMcpTool(manageDataViewsTool, [
          {
            action: "create",
            surfaceKey: `records:${dealType.id}`,
            name: "By services",
            state: {
              grouping: { field: `path:${path.id}` },
              columnOrder: [dealType.primaryFieldId, `path:${path.id}`],
              filters: [{ field: `path:${path.id}`, operator: FilterOperator.hasSome }],
            },
          },
        ]),
      ),
    ).toMatchObject({ ok: true });
    const change: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "putType",
          type: {
            ...dealType,
            pluralLabel: "Opportunities",
            relationshipPaths: [{ ...path, label: "Products" }],
          },
        },
      ],
    };
    expect(await f.run(() => f.configure.invoke(change))).toMatchObject({
      ok: true,
    });
    expect(
      await f.run(() =>
        getGetRecordPresentationInteractor().invoke({
          typeId: dealType.id,
          params: {},
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        result: {
          grouping: { grouping: { field: `path:${path.id}` } },
          filterableFields: expect.arrayContaining([
            expect.objectContaining({
              field: `path:${path.id}`,
              label: "Products",
            }),
          ]),
        },
      },
    });
    const model = await f.run(() => f.repo.getModel());
    const type = recordInvariant(model.types.find((type) => type.id === dealType.id));
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putType", type: { ...type, relationshipPaths: [] } }],
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        valid: false,
        issues: expect.arrayContaining([expect.objectContaining({ code: "saved_view_incompatible" })]),
      },
    });
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: {
                ...type,
                relationshipPaths: [
                  {
                    ...path,
                    path: [
                      {
                        relationId: f.id("lineItem.service"),
                        direction: "outgoing",
                      },
                    ],
                  },
                ],
              },
            },
          ],
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        valid: false,
        issues: expect.arrayContaining([expect.objectContaining({ code: "invalid_relationship_path" })]),
      },
    });
  });

  it("redacts relationship titles whose retained calculation dependencies are restricted", async () => {
    const f = await fixture();
    const organization = await f.create("organization", "Source");
    const privateSource = await f.create("service", "Private source");
    const deal = await f.create(
      "deal",
      "Confidential derived title",
      [],
      [
        {
          relationId: f.id("deal.organizations"),
          direction: "outgoing",
          record: organization,
        },
      ],
    );
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(organization.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setValueDependencies(deal, f.id("deal.name"), [privateSource]);
      }),
    );
    const result = await f.run(
      () =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: organization.typeId,
            includeRelationships: [{ relationId: f.id("deal.organizations"), direction: "incoming" }],
          }),
        ),
      f.member,
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        records: [
          {
            relationships: [
              {
                readableCount: 1,
                records: [{ ref: deal, title: { state: "restricted" } }],
              },
            ],
          },
        ],
      },
    });
    expect(JSON.stringify(result)).not.toContain("Confidential derived title");
    expect(JSON.stringify(result)).not.toContain("Private source");
  });

  it("keeps retained values restricted in the record editor after their source list is deleted", async () => {
    const f = await fixture();
    const deal = await f.create("deal", "Confidential derived title");
    const definition: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType",
          reference: "$privateSources",
          label: "Private source",
          pluralLabel: "Private sources",
          description: "",
          icon: "list",
          embedded: false,
          accessPresetId: null,
        },
      ],
    };
    const preview = await f.run(() => f.preview.invoke(definition));
    if (!preview.ok) throw preview.error;
    const refId = (reference: string) =>
      recordInvariant(preview.data.references.find((item) => item.reference === reference)).id;
    expect(await f.run(() => f.configure.invoke(definition))).toMatchObject({ ok: true, data: { schemaRevision: 2 } });
    const created = await f.mutation(
      {
        action: "create",
        typeId: refId("$privateSources"),
        fields: [{ fieldId: refId("$privateSources.name"), value: textValue("Private source") }],
      },
      f.admin,
      randomUUID(),
      2,
    );
    if (!created.ok || created.data.status !== "completed") throw new Error("Private source fixture failed");
    const privateSource = recordInvariant(created.data.refs[0]);
    await f.run(() =>
      runInTransaction(async () => {
        for (const type of (await f.repo.getModel()).types) {
          if (type.id !== privateSource.typeId && !type.embedded)
            await f.repo.setGrants(type.id, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        }
        await f.repo.setValueDependencies(deal, f.id("deal.name"), [privateSource]);
      }),
    );
    const restricted = async () => {
      const result = await f.run(() => f.editor.invoke(deal), f.member);
      expect(result).toMatchObject({
        ok: true,
        data: {
          record: {
            fields: expect.arrayContaining([{ fieldId: f.id("deal.name"), result: { state: "restricted" } }]),
          },
        },
      });
      expect(JSON.stringify(result)).not.toContain("Confidential derived title");
    };
    await restricted();
    const model = await f.run(() => f.repo.getModel());
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: model.revision,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "delete", target: { kind: "type", id: privateSource.typeId } }],
        }),
      ),
    ).toMatchObject({ ok: true, data: { status: "completed" } });
    await restricted();
  });

  it("filters assignments and orders timestamps in PostgreSQL through the shared query and view contracts", async () => {
    const f = await fixture();
    const first = await f.create("organization", "First");
    const second = await f.create("organization", "Second");
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setAssignments(first, [f.member.id]);
        await f.repo.setAssignments(second, []);
      }),
    );
    await runWithoutTenant(async () => {
      await prisma.crmRecord.updateMany({
        where: {
          companyId: f.company.id,
          typeId: first.typeId,
          id: first.recordId,
        },
        data: { createdAt: new Date("2025-01-01T12:00:00.000Z") },
      });
      await prisma.crmRecord.updateMany({
        where: {
          companyId: f.company.id,
          typeId: second.typeId,
          id: second.recordId,
        },
        data: { createdAt: new Date("2025-01-02T12:00:00.000Z") },
      });
    });
    const select = (filters: unknown[]) =>
      f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: first.typeId,
            filters,
            sort: [{ fieldId: "system:createdAt", direction: "desc" }],
          }),
        ),
      );
    const all = await select([]);
    expect(all).toMatchObject({
      ok: true,
      data: { records: [{ ref: second }, { ref: first }] },
    });
    for (const operator of ["eq", "in"] as const) {
      const selected = await select([
        {
          fieldId: "system:assignedTo",
          operator,
          value: operator === "eq" ? { kind: "member", value: f.member.id } : null,
          ...(operator === "in" ? { values: [{ kind: "member", value: f.member.id }] } : {}),
        },
      ]);
      expect(selected).toMatchObject({
        ok: true,
        data: { total: 1, records: [{ ref: first }] },
      });
    }
    expect(await select([{ fieldId: "system:assignedTo", operator: "empty", value: null }])).toMatchObject({
      ok: true,
      data: { total: 1, records: [{ ref: second }] },
    });
    expect(
      await select([
        {
          fieldId: "system:createdAt",
          operator: "gte",
          value: { kind: "dateTime", value: "2025-01-02T00:00:00.000Z" },
        },
      ]),
    ).toMatchObject({
      ok: true,
      data: { total: 1, records: [{ ref: second }] },
    });
    expect(
      await select([
        {
          fieldId: "system:assignedTo",
          operator: "contains",
          value: textValue("Admin"),
        },
      ]),
    ).toMatchObject({ ok: false });
    const view = await f.run(() =>
      executeMcpTool(manageDataViewsTool, [
        {
          action: "create",
          surfaceKey: `records:${first.typeId}`,
          name: "Recent organizations",
          state: {
            sortDescriptor: { field: "system:createdAt", direction: "desc" },
            columnOrder: [
              f.id("organization.name"),
              "system:assignedTo",
              `relationship:${f.id("deal.organizations")}:incoming`,
              "system:createdAt",
            ],
          },
        },
      ]),
    );
    expect(view).toMatchObject({ ok: true });
    const presented = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId: first.typeId,
        params: {},
      }),
    );
    expect(presented).toMatchObject({
      ok: true,
      data: { result: { items: [{ ref: second }, { ref: first }] } },
    });
  });

  it("pages generic boards in SQL and preserves relationship membership, collapsed groups and date windows", async () => {
    const f = await fixture();
    const firstOrg = await f.create("organization", "A group");
    const secondOrg = await f.create("organization", "B group");
    const stage = f.id("deal.stage.new");
    const deals = [];
    for (let index = 0; index < 4; index++) {
      deals.push(
        await f.create(
          "deal",
          `Grouped ${index}`,
          [["deal.stage", { kind: "select", value: stage }]],
          [
            {
              relationId: f.id("deal.organizations"),
              direction: "outgoing",
              record: firstOrg,
            },
            ...(index === 0
              ? [
                  {
                    relationId: f.id("deal.organizations"),
                    direction: "outgoing" as const,
                    record: secondOrg,
                  },
                ]
              : []),
          ],
        ),
      );
    }
    const query = (grouping: { field: string; bucket?: "month" }, groupPage = {}) =>
      f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: f.id("deal"),
            grouping,
            groupPage,
            sort: [{ fieldId: f.id("deal.name"), direction: "asc" }],
          }),
        ),
      );
    const grouped = await query({ field: f.id("deal.stage") }, { perGroup: 2 });
    expect(grouped).toMatchObject({
      ok: true,
      data: {
        total: 4,
        grouping: {
          membershipTotal: 4,
          supportsDragWriteBack: true,
          groups: expect.arrayContaining([
            {
              key: `value:${stage}`,
              writable: true,
              count: 4,
              itemIds: deals.slice(0, 2).map((deal) => deal.recordId),
              hasMore: true,
              materialised: true,
              isNoValue: false,
              label: "New",
              weight: 10,
              labelKind: "value",
            },
          ]),
        },
      },
    });
    const partial = await query(
      { field: f.id("deal.stage") },
      { only: `value:${stage}`, overrides: { [`value:${stage}`]: 3 } },
    );
    expect(partial).toMatchObject({
      ok: true,
      data: {
        records: expect.any(Array),
        grouping: {
          partial: true,
          groups: [
            {
              key: `value:${stage}`,
              count: 4,
              itemIds: deals.slice(0, 3).map((deal) => deal.recordId),
            },
          ],
        },
      },
    });
    if (!partial.ok) throw partial.error;
    expect(partial.data.records).toHaveLength(3);
    const collapsed = await query({ field: f.id("deal.stage") }, { collapsed: [`value:${stage}`] });
    expect(collapsed).toMatchObject({
      ok: true,
      data: {
        records: [],
        grouping: {
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: `value:${stage}`,
              materialised: false,
              itemIds: [],
              count: 4,
            }),
          ]),
        },
      },
    });
    const relationships = await query(
      { field: `relationship:${f.id("deal.organizations")}:outgoing` },
      { perGroup: 2 },
    );
    expect(relationships).toMatchObject({
      ok: true,
      data: {
        total: 4,
        grouping: {
          membershipTotal: 5,
          supportsDragWriteBack: false,
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: firstOrg.recordId,
              label: "A group",
              count: 4,
              itemIds: deals.slice(0, 2).map((deal) => deal.recordId),
            }),
            expect.objectContaining({
              key: secondOrg.recordId,
              label: "B group",
              count: 1,
              itemIds: [deals[0].recordId],
            }),
          ]),
        },
      },
    });
    const dates = await query({ field: "system:createdAt", bucket: "month" });
    expect(dates).toMatchObject({
      ok: true,
      data: {
        grouping: {
          kind: "dateBucket",
          total: 4,
          membershipTotal: 4,
          groups: expect.arrayContaining([expect.objectContaining({ count: 4, bucketRole: "window" })]),
        },
      },
    });
    const assigned = await query({ field: "system:assignedTo" });
    expect(assigned).toMatchObject({
      ok: true,
      data: {
        grouping: {
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: f.admin.id,
              label: "Admin Test",
              count: 4,
            }),
          ]),
        },
      },
    });
    const unfiltered = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId: f.id("deal"),
        params: {
          grouping: {
            field: `relationship:${f.id("deal.organizations")}:outgoing`,
          },
        },
      }),
    );
    expect(unfiltered).toMatchObject({
      ok: true,
      data: {
        result: {
          pagination: { total: 4 },
          grouping: { membershipTotal: 5 },
          groupableFields: expect.arrayContaining([expect.objectContaining({ id: "system:createdAt:month" })]),
        },
      },
    });
  });

  it("rejects grouped disclosure from hidden dependencies, hidden linked records and foreign field IDs", async () => {
    const f = await fixture();
    const hidden = await f.create("organization", "Confidential label");
    const owned = await f.create(
      "deal",
      "Owned",
      [],
      [
        {
          relationId: f.id("deal.organizations"),
          direction: "outgoing",
          record: hidden,
        },
      ],
    );
    await f.create("deal", "Unassigned");
    const booleanId = randomUUID();
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            fields: [
              ...f.model.fields,
              {
                id: booleanId,
                typeId: owned.typeId,
                label: "Private outcome",
                valueType: "boolean",
                behavior: { kind: "input" },
                required: false,
                archived: false,
                publishedSummary: false,
                options: [],
                position: 100,
              },
            ],
          },
          f.admin.id,
        );
        await f.repo.setAssignments(owned, [f.member.id]);
        await f.repo.setGrants(owned.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setValue(owned, booleanId, { state: "value", value: { kind: "boolean", value: true } }, 2);
        await f.repo.setValueDependencies(owned, booleanId, [hidden]);
      }),
    );
    for (const field of [booleanId, `relationship:${f.id("deal.organizations")}:outgoing`, randomUUID()]) {
      const response = await f.run(
        () =>
          f.query.invoke(
            RecordQuerySchema.parse({
              typeId: owned.typeId,
              grouping: { field },
            }),
          ),
        f.member,
      );
      expect(response).toMatchObject({ ok: false });
      expect(JSON.stringify(response)).not.toContain("Confidential label");
      expect(JSON.stringify(response)).not.toContain(hidden.recordId);
    }
    const own = await f.run(
      () =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: owned.typeId,
            grouping: { field: f.id("deal.stage") },
          }),
        ),
      f.member,
    );
    expect(own).toMatchObject({
      ok: true,
      data: {
        total: 1,
        records: [{ ref: owned }],
        grouping: { supportsDragWriteBack: false, total: 1 },
      },
    });
    await f.run(() => runInTransaction(() => f.repo.setGrants(owned.typeId, [])));
    expect(
      await f.run(
        () =>
          f.query.invoke(
            RecordQuerySchema.parse({
              typeId: owned.typeId,
              grouping: { field: f.id("deal.stage") },
            }),
          ),
        f.member,
      ),
    ).toMatchObject({ ok: false });
  });

  it("groups missing, false and failed values separately and handles date buckets at exact UTC boundaries", async () => {
    const f = await fixture();
    const booleanId = randomUUID();
    const rangeId = randomUUID();
    const refs: RecordRef[] = [];
    for (const name of ["Missing", "False", "True", "Failed"]) refs.push(await f.create("deal", name));
    const base = {
      typeId: f.id("deal"),
      behavior: { kind: "input" as const },
      required: false,
      archived: false,
      publishedSummary: false,
      options: [],
      position: 100,
    };
    await f.run(() =>
      runInTransaction(() =>
        f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            fields: [
              ...f.model.fields,
              {
                ...base,
                id: booleanId,
                label: "Confirmed",
                valueType: "boolean",
              },
              {
                ...base,
                id: rangeId,
                label: "Window",
                valueType: "dateTimeRange",
              },
            ],
          },
          f.admin.id,
        ),
      ),
    );
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setValue(refs[1], booleanId, { state: "value", value: { kind: "boolean", value: false } }, 2);
        await f.repo.setValue(refs[2], booleanId, { state: "value", value: { kind: "boolean", value: true } }, 2);
        await f.repo.setValue(refs[3], booleanId, { state: "error", code: "dependency_error" }, 2);
        const clock = await prisma.$queryRaw<Array<{ start: string; before: string; later: string }>>`SELECT
        to_char(date_trunc('month', transaction_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS start,
        to_char(date_trunc('month', transaction_timestamp() AT TIME ZONE 'UTC') - interval '1 microsecond', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS before,
        to_char(date_trunc('month', transaction_timestamp() AT TIME ZONE 'UTC') + interval '1 month', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS later`;
        for (const [index, start] of [clock[0].before, clock[0].start, clock[0].later].entries()) {
          await f.repo.setValue(
            refs[index],
            rangeId,
            { state: "value", value: { kind: "range", start, end: null } },
            2,
          );
        }
      }),
    );
    const booleans = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: f.id("deal"),
          grouping: { field: booleanId },
        }),
      ),
    );
    expect(booleans).toMatchObject({
      ok: true,
      data: {
        grouping: {
          membershipTotal: 4,
          supportsDragWriteBack: false,
          groups: expect.arrayContaining([
            expect.objectContaining({ key: "__empty__", count: 1 }),
            expect.objectContaining({
              key: "value:false",
              count: 1,
              labelKey: "RecordModel.no",
            }),
            expect.objectContaining({
              key: "value:true",
              count: 1,
              labelKey: "RecordModel.yes",
            }),
            expect.objectContaining({
              key: "__calculation_error__",
              count: 1,
              labelKind: "unavailable",
            }),
          ]),
        },
      },
    });
    const dates = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: f.id("deal"),
          grouping: { field: rangeId, bucket: "month" },
        }),
      ),
    );
    expect(dates).toMatchObject({
      ok: true,
      data: {
        grouping: {
          membershipTotal: 4,
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: "__empty__",
              itemIds: [refs[3].recordId],
            }),
            expect.objectContaining({
              key: "later",
              itemIds: [refs[2].recordId],
            }),
            expect.objectContaining({
              bucketRole: "window",
              itemIds: [refs[1].recordId],
            }),
            expect.objectContaining({
              bucketRole: "window",
              itemIds: [refs[0].recordId],
            }),
          ]),
        },
      },
    });
  });

  it("starts date groups at midnight in the reader's time zone", async () => {
    const f = await fixture();
    const instantId = randomUUID();
    const ref = await f.create("deal", "Month end in Los Angeles");
    await f.run(() =>
      runInTransaction(() =>
        f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            fields: [
              ...f.model.fields,
              {
                id: instantId,
                typeId: f.id("deal"),
                label: "Last call",
                valueType: "dateTime",
                behavior: { kind: "input" as const },
                required: false,
                archived: false,
                publishedSummary: false,
                options: [],
                position: 100,
              },
            ],
          },
          f.admin.id,
        ),
      ),
    );
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    const instant = new Date(monthStart.getTime() + 2 * 60 * 60 * 1000).toISOString();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setValue(ref, instantId, { state: "value", value: { kind: "dateTime", value: instant } }, 2),
      ),
    );
    const groupOf = async (timeZone?: string) => {
      const result = await f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: f.id("deal"),
            grouping: { field: instantId, bucket: "month" },
            ...(timeZone ? { timeZone } : {}),
          }),
        ),
      );
      if (!result.ok) throw result.error;
      const group = result.data.grouping?.groups.find((candidate) => candidate.itemIds.includes(ref.recordId));
      return { timeZone: result.data.grouping?.timeZone, bucketStart: group?.bucketStart };
    };

    expect(await groupOf()).toEqual({ timeZone: "UTC", bucketStart: monthStart.toISOString() });
    const losAngeles = await groupOf("America/Los_Angeles");
    expect(losAngeles.timeZone).toBe("America/Los_Angeles");
    expect(losAngeles.bucketStart).toMatch(new RegExp(`^${previousMonth}-01T0[78]:00:00\\.000Z$`, "u"));
  });

  it("uses controlled locale ordering before pagination and rejects group requests beyond the declared budget", async () => {
    const f = await fixture();
    const deals: RecordRef[] = [];
    for (const name of ["Zahlung", "Umzug", "Überprüfung", "Change Management", "CRM Setup", "CI Pipeline"])
      deals.push(await f.create("deal", name));
    const page = await f.run(() =>
      f.query.invoke(
        RecordQuerySchema.parse({
          typeId: f.id("deal"),
          locale: "de",
          sort: [{ fieldId: f.id("deal.name"), direction: "asc" }],
          pageSize: 2,
          page: 2,
        }),
      ),
    );
    expect(page).toMatchObject({ ok: true, data: { total: 6 } });
    if (!page.ok) throw page.error;
    expect(
      page.data.records.map((record) => record.fields.find((field) => field.fieldId === f.id("deal.name"))?.result),
    ).toEqual([
      { state: "value", value: textValue("CRM Setup") },
      { state: "value", value: textValue("Überprüfung") },
    ]);
    const field = recordInvariant(f.model.fields.find((field) => field.id === f.id("deal.stage")));
    await f.run(() =>
      runInTransaction(() =>
        f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            fields: f.model.fields.map((item) =>
              item.id === field.id
                ? {
                    ...item,
                    options: Array.from({ length: 51 }, (_, index) => ({
                      id: `option-${index}`,
                      label: `Option ${index}`,
                      color: null,
                      attributes: [],
                    })),
                  }
                : item,
            ),
          },
          f.admin.id,
        ),
      ),
    );
    const groupByStage = () =>
      f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: f.id("deal"),
            grouping: { field: field.id },
          }),
        ),
      );
    expect(await groupByStage()).toMatchObject({ ok: true });
    const stale = recordInvariant(deals[0]);
    expect(
      await f.mutation(
        {
          action: "update",
          ref: stale,
          expectedVersion: (await f.readRecord(stale)).version,
          fields: [{ fieldId: field.id, value: { kind: "select", value: "option-50" } }],
        },
        f.admin,
        randomUUID(),
        2,
      ),
    ).toMatchObject({ ok: true });
    expect(await groupByStage()).toMatchObject({ ok: false });
  });

  it("keeps saved relationship filters, group totals and assignment filters consistent", async () => {
    const f = await fixture();
    const target = await f.create("organization", "Selected client");
    const other = await f.create("organization", "Other client");
    const matching = await f.create(
      "deal",
      "Matching",
      [],
      [
        {
          relationId: f.id("deal.organizations"),
          direction: "outgoing",
          record: target,
        },
      ],
    );
    await f.create(
      "deal",
      "Excluded",
      [],
      [
        {
          relationId: f.id("deal.organizations"),
          direction: "outgoing",
          record: other,
        },
      ],
    );
    await f.run(() => runInTransaction(() => f.repo.setAssignments(matching, [f.member.id])));
    const filters: NonNullable<GetQueryParams["filters"]> = [
      {
        field: `relationship:${f.id("deal.organizations")}:outgoing`,
        operator: FilterOperator.in,
        value: [target.recordId],
      },
      {
        field: "system:assignedTo",
        operator: FilterOperator.in,
        value: [f.member.id],
      },
      {
        field: "system:updatedAt",
        operator: FilterOperator.inLastDays,
        value: 7,
      },
    ];
    const saved = await f.run(() =>
      executeMcpTool(manageDataViewsTool, [
        {
          action: "create",
          surfaceKey: `records:${matching.typeId}`,
          name: "Assigned client's pipeline",
          state: { filters, grouping: { field: f.id("deal.stage") } },
        },
      ]),
    );
    expect(saved).toMatchObject({ ok: true });
    const result = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId: matching.typeId,
        params: {},
      }),
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          filters,
          items: [{ ref: matching }],
          pagination: { total: 1 },
          grouping: { total: 1 },
        },
      },
    });
    if (!result.ok) throw new Error("Presentation failed");
    expect(result.data.result.grouping?.groups.reduce((sum, group) => sum + group.count, 0)).toBe(1);
  });

  it("aggregates exact group summaries over complete record grain, including equal amounts and multiple memberships", async () => {
    const f = await fixture();
    const orgA = await f.create("organization", "A");
    const orgB = await f.create("organization", "B");
    const serviceA = await f.create("service", "A", [["service.amount", decimal("1000")]]);
    const serviceB = await f.create("service", "B", [["service.amount", decimal("200")]]);
    for (let index = 0; index < 2; index++) {
      const deal = await f.create(
        "deal",
        `Equal ${index}`,
        [["deal.stage", { kind: "select", value: f.id("deal.stage.qualified") }]],
        [
          {
            relationId: f.id("deal.organizations"),
            direction: "outgoing",
            record: orgA,
          },
          ...(index === 0
            ? [
                {
                  relationId: f.id("deal.organizations"),
                  direction: "outgoing" as const,
                  record: orgB,
                },
              ]
            : []),
        ],
      );
      for (const [service, quantity] of [
        [serviceA, "2"],
        [serviceB, "3"],
      ] as const) {
        await f.create(
          "lineItem",
          "Line",
          [["lineItem.quantity", decimal(quantity, null)]],
          [
            {
              relationId: f.id("lineItem.deal"),
              direction: "outgoing",
              record: deal,
            },
            {
              relationId: f.id("lineItem.service"),
              direction: "outgoing",
              record: service,
            },
          ],
        );
      }
    }
    const definitions = [
      { fieldId: f.id("deal.totalValue"), aggregation: "sum" },
      { fieldId: f.id("deal.weightedValue"), aggregation: "sum" },
      { fieldId: f.id("deal.totalQuantity"), aggregation: "average" },
      { fieldId: f.id("deal.totalValue"), aggregation: "min" },
      { fieldId: f.id("deal.totalValue"), aggregation: "max" },
    ];
    const query = (field: string, groupPage = {}) =>
      f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: f.id("deal"),
            grouping: { field },
            groupSummaries: definitions,
            groupPage: { perGroup: 1, ...groupPage },
          }),
        ),
      );
    const stage = await query(f.id("deal.stage"));
    expect(stage).toMatchObject({ ok: true });
    if (!stage.ok) throw stage.error;
    expect(stage.data.records).toHaveLength(1);
    const selected = recordInvariant(
      stage.data.grouping?.groups.find((group) => group.key === `value:${f.id("deal.stage.qualified")}`),
    );
    expect(selected.summaries?.map((summary) => summary.result)).toEqual([
      { state: "value", value: decimal("5200") },
      { state: "value", value: decimal("1300") },
      { state: "value", value: decimal("5", null) },
      { state: "value", value: decimal("2600") },
      { state: "value", value: decimal("2600") },
    ]);
    const empty = recordInvariant(stage.data.grouping?.groups.find((group) => group.isNoValue));
    expect(empty.summaries?.map((summary) => summary.result)).toEqual([
      { state: "value", value: decimal("0") },
      { state: "value", value: decimal("0") },
      { state: "missing" },
      { state: "missing" },
      { state: "missing" },
    ]);
    const collapsed = await query(f.id("deal.stage"), {
      collapsed: [selected.key],
    });
    expect(collapsed).toMatchObject({
      ok: true,
      data: {
        records: [],
        grouping: {
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: selected.key,
              summaries: selected.summaries,
            }),
          ]),
        },
      },
    });
    const related = await query(`relationship:${f.id("deal.organizations")}:outgoing`);
    expect(related).toMatchObject({
      ok: true,
      data: {
        total: 2,
        grouping: {
          membershipTotal: 3,
          groups: expect.arrayContaining([
            expect.objectContaining({
              key: orgA.recordId,
              count: 2,
              summaries: expect.arrayContaining([
                expect.objectContaining({
                  fieldId: f.id("deal.totalValue"),
                  aggregation: "sum",
                  result: { state: "value", value: decimal("5200") },
                }),
              ]),
            }),
            expect.objectContaining({
              key: orgB.recordId,
              count: 1,
              summaries: expect.arrayContaining([
                expect.objectContaining({
                  fieldId: f.id("deal.totalValue"),
                  aggregation: "sum",
                  result: { state: "value", value: decimal("2600") },
                }),
              ]),
            }),
          ]),
        },
      },
    });
    const presented = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId: f.id("deal"),
        params: {
          grouping: {
            field: f.id("deal.stage"),
            summaries: (selected.summaries ?? [])
              .slice(0, 2)
              .map(({ fieldId, aggregation }) => ({ fieldId, aggregation })),
          },
        },
      }),
    );
    expect(presented).toMatchObject({
      ok: true,
      data: {
        result: {
          grouping: {
            groups: expect.arrayContaining([
              expect.objectContaining({
                key: selected.key,
                summaries: selected.summaries?.slice(0, 2),
              }),
            ]),
          },
        },
      },
    });
  });

  it("redacts group summaries with restricted dependencies and keeps errors, mixed currencies and missing values distinct", async () => {
    const f = await fixture();
    const service = await f.create("service", "Restricted input", [["service.amount", decimal("1234567.89")]]);
    const deal = await f.create("deal", "Visible opportunity");
    await f.create(
      "lineItem",
      "Line",
      [["lineItem.quantity", decimal("1", null)]],
      [
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
      ],
    );
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const query = RecordQuerySchema.parse({
      typeId: deal.typeId,
      fields: [],
      grouping: { field: f.id("deal.stage") },
      groupSummaries: [{ fieldId: f.id("deal.totalValue"), aggregation: "sum" }],
    });
    const hidden = await f.run(() => f.query.invoke(query), f.member);
    expect(hidden).toMatchObject({
      ok: true,
      data: {
        grouping: {
          groups: expect.arrayContaining([
            expect.objectContaining({
              count: 1,
              summaries: [expect.objectContaining({ result: { state: "restricted" } })],
            }),
          ]),
        },
      },
    });
    expect(JSON.stringify(hidden)).not.toContain("1234567.89");
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(service.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    expect(await f.run(() => f.query.invoke(query), f.member)).toMatchObject({
      ok: true,
      data: {
        grouping: {
          groups: expect.arrayContaining([
            expect.objectContaining({
              count: 1,
              summaries: [
                expect.objectContaining({
                  result: { state: "value", value: decimal("1234567.89") },
                }),
              ],
            }),
          ]),
        },
      },
    });
    const foreign = await f.create("service", "Other currency", [["service.amount", decimal("2", "USD")]]);
    const priceQuery = RecordQuerySchema.parse({
      typeId: service.typeId,
      grouping: { field: "system:assignedTo" },
      groupSummaries: [{ fieldId: f.id("service.amount"), aggregation: "sum" }],
    });
    const resultFor = async () => {
      const result = await f.run(() => f.query.invoke(priceQuery));
      if (!result.ok) throw result.error;
      return recordInvariant(result.data.grouping?.groups.find((group) => group.key === f.admin.id)).summaries?.[0]
        .result;
    };
    expect(await resultFor()).toEqual({
      state: "error",
      code: "currency_mismatch",
    });
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setValue(service, f.id("service.amount"), { state: "error", code: "division_by_zero" }, 1),
      ),
    );
    expect(await resultFor()).toEqual({
      state: "error",
      code: "dependency_error",
    });
    await f.run(() =>
      runInTransaction(async () => {
        for (const ref of [service, foreign])
          await f.repo.setValue(ref, f.id("service.amount"), { state: "missing" }, 1);
      }),
    );
    expect(await resultFor()).toEqual({ state: "missing" });
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setValue(service, f.id("service.amount"), { state: "value", value: decimal("-0.125") }, 1),
      ),
    );
    expect(await resultFor()).toEqual({
      state: "value",
      value: decimal("-0.125"),
    });
    for (const groupSummaries of [
      [{ fieldId: randomUUID(), aggregation: "sum" }],
      [{ fieldId: f.id("service.name"), aggregation: "sum" }],
      [...(query.groupSummaries ?? []), ...(query.groupSummaries ?? [])],
    ]) {
      expect(await f.run(() => f.query.invoke(RecordQuerySchema.parse({ ...query, groupSummaries })))).toMatchObject({
        ok: false,
      });
    }
    expect(await f.run(() => f.query.invoke({ ...query, grouping: undefined }))).toMatchObject({ ok: false });
  });

  it("blocks retyping a field a saved view summarises and drops the summary when the field is deleted", async () => {
    const f = await fixture();
    const type = recordInvariant(f.model.types.find((type) => type.id === f.id("deal")));
    const field = recordInvariant(f.model.fields.find((field) => field.id === f.id("deal.weightedValue")));
    const value = f.id("deal.totalValue");
    const surfaceKey = `records:${type.id}`;
    const created = await f.run(() =>
      executeMcpTool(manageDataViewsTool, [
        {
          action: "create",
          surfaceKey,
          name: "Pipeline totals",
          state: {
            viewMode: "card",
            grouping: {
              field: f.id("deal.stage"),
              summaries: [
                { fieldId: value, aggregation: "sum" },
                { fieldId: field.id, aggregation: "sum" },
              ],
            },
          },
        },
      ]),
    );
    expect(created).toMatchObject({ ok: true });
    if (!created.ok) throw new Error(created.result);
    const viewId = String(created.structuredContent?.viewKey);
    const replacement = {
      id: field.id,
      typeId: field.typeId,
      label: field.label,
      required: false,
      archived: false,
      position: field.position,
      options: [],
      valueType: "text" as const,
      behavior: { kind: "input" as const },
    };
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putField", field: replacement }],
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        valid: false,
        issues: expect.arrayContaining([expect.objectContaining({ code: "saved_view_incompatible", typeId: type.id })]),
      },
    });
    const deletion: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "delete", target: { kind: "field", id: field.id } }],
    };
    expect(await f.run(() => f.preview.invoke(deletion))).toMatchObject({
      ok: true,
      data: {
        deletion: {
          cleaned: expect.arrayContaining([
            expect.objectContaining({ consumer: expect.objectContaining({ kind: "view", id: viewId }) }),
          ]),
        },
      },
    });
    expect(await f.run(() => f.configure.invoke(deletion))).toMatchObject({ ok: true });
    const cleaned = await f.run(() =>
      prisma.dataView.findFirstOrThrow({ where: { companyId: f.company.id, id: viewId } }),
    );
    expect(cleaned.grouping).toEqual({
      field: f.id("deal.stage"),
      summaries: [{ fieldId: value, aggregation: "sum" }],
    });
  });

  it("prunes columns of fields already in Trash instead of blocking unrelated changes, and names a blocking view", async () => {
    const f = await fixture();
    const organization = f.id("organization");
    const legacyId = randomUUID();
    const textField = (id: string, typeId: string, label: string) => ({
      id,
      typeId,
      label,
      required: false,
      archived: false,
      position: 99,
      options: [],
      valueType: "text" as const,
      behavior: { kind: "input" as const },
    });
    const change = async (operations: ConfigurationChange["operations"]) => ({
      expectedRevision: (await f.run(() => f.repo.getModel())).revision,
      idempotencyKey: randomUUID(),
      operations,
    });
    expect(
      await f.run(async () =>
        f.configure.invoke(
          await change([{ operation: "putField", field: textField(legacyId, organization, "Legacy account ID") }]),
        ),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await f.run(async () =>
        f.configure.invoke(await change([{ operation: "delete", target: { kind: "field", id: legacyId } }])),
      ),
    ).toMatchObject({ ok: true });
    const stale = await f.run(() =>
      prisma.dataView.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          surfaceKey: `records:${organization}`,
          name: "Key accounts",
          columnOrder: [f.id("organization.name")],
          hiddenColumns: [legacyId],
          columnWidths: { [legacyId]: 180 },
        },
      }),
    );

    for (const typeId of [organization, f.id("deal"), f.id("service")]) {
      const preview = await f.run(async () =>
        f.preview.invoke(
          await change([{ operation: "putField", field: textField(randomUUID(), typeId, "Review checkpoint") }]),
        ),
      );
      expect(preview, typeId).toMatchObject({ ok: true, data: { valid: true, issues: [] } });
    }
    const relationship = await change([
      {
        operation: "putRelationship",
        relationship: {
          id: randomUUID(),
          sourceTypeId: f.id("service"),
          targetTypeId: organization,
          sourceLabel: "Buyers",
          targetLabel: "Bought services",
          sourceCardinality: "many",
          targetCardinality: "many",
          onSourceDelete: "unlink",
          onTargetDelete: "unlink",
          messagesOnSource: false,
          messagesOnTarget: false,
          archived: false,
        },
      },
    ]);
    expect(await f.run(() => f.preview.invoke(relationship))).toMatchObject({ ok: true, data: { valid: true } });
    expect(await f.run(() => f.configure.invoke(relationship))).toMatchObject({ ok: true });
    const pruned = await f.run(() =>
      prisma.dataView.findFirstOrThrow({ where: { companyId: f.company.id, id: stale.id } }),
    );
    expect(pruned.hiddenColumns).toEqual([]);
    expect(pruned.columnWidths).toEqual({});

    const kept = randomUUID();
    expect(
      await f.run(async () =>
        f.configure.invoke(
          await change([{ operation: "putField", field: textField(kept, organization, "Account code") }]),
        ),
      ),
    ).toMatchObject({ ok: true });
    const filtered = await f.run(() =>
      prisma.dataView.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          surfaceKey: `records:${organization}`,
          name: "Coded accounts",
          filters: [{ field: kept, operator: "gt", value: 5 }],
        },
      }),
    );
    const unrelated = await change([
      { operation: "putField", field: textField(randomUUID(), organization, "Region code") },
    ]);
    expect(await f.run(() => f.preview.invoke(unrelated))).toMatchObject({
      ok: true,
      data: {
        valid: false,
        issues: [
          {
            code: "saved_view_incompatible",
            typeId: organization,
            viewKind: "view",
            viewId: filtered.id,
            viewName: "Coded accounts",
            columnId: kept,
            columnLabel: "Account code",
          },
        ],
      },
    });
    const refused = await f.run(() => f.configure.invoke(unrelated));
    expect(refused.ok ? null : refused.error.issues[0]).toMatchObject({
      params: {
        error: "recordSavedViewIncompatible",
        viewId: filtered.id,
        viewName: "Coded accounts",
        columnId: kept,
        columnLabel: "Account code",
      },
    });
  });

  it("filters indexed date ranges without rounding microseconds or treating absent bounds as zero", async () => {
    const f = await fixture();
    const fieldId = randomUUID();
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putField",
              field: {
                id: fieldId,
                typeId: f.id("organization"),
                label: "Delivery window",
                valueType: "dateTimeRange",
                behavior: { kind: "input" },
                required: false,
                multiple: false,
                archived: false,
                position: 9,
                options: [],
              },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const start = "2025-02-03T14:00:00.123456+02:00";
    const end = "2025-02-03T12:00:00.123457Z";
    const created = await f.mutation(
      {
        action: "create",
        typeId: f.id("organization"),
        fields: [
          {
            fieldId: f.id("organization.name"),
            value: textValue("Precision window"),
          },
          { fieldId, value: { kind: "range", start, end } },
        ],
      },
      f.admin,
      randomUUID(),
      2,
    );
    expect(created).toMatchObject({ ok: true });
    const select = (filter: unknown) =>
      f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: f.id("organization"),
            filters: [filter],
          }),
        ),
      );
    const point = (value: string) => ({ kind: "dateTime", value });
    expect(
      await select({
        fieldId,
        operator: "contains",
        value: point("2025-02-03T12:00:00.123456Z"),
      }),
    ).toMatchObject({
      ok: true,
      data: { total: 1 },
    });
    expect(
      await select({
        fieldId,
        operator: "contains",
        value: point("2025-02-03T12:00:00.123455Z"),
      }),
    ).toMatchObject({
      ok: true,
      data: { total: 0 },
    });
    expect(
      await select({
        fieldId,
        operator: "between",
        value: null,
        values: [point(start), point(end)],
      }),
    ).toMatchObject({ ok: true, data: { total: 1 } });
    expect(
      await select({
        fieldId,
        operator: "between",
        value: null,
        values: [point(end), point(start)],
      }),
    ).toMatchObject({ ok: false });
    expect(
      await select({
        fieldId,
        operator: "inLastDays",
        value: decimal("1", null),
      }),
    ).toMatchObject({
      ok: true,
      data: { total: 0 },
    });
    expect(
      await select({
        fieldId: "system:updatedAt",
        operator: "inLastDays",
        value: decimal("1", null),
      }),
    ).toMatchObject({ ok: true, data: { total: 1 } });
    expect(
      await select({
        fieldId,
        operator: "notInLastDays",
        value: decimal("1", null),
      }),
    ).toMatchObject({ ok: true, data: { total: 1 } });
    expect(
      await select({
        fieldId: "system:updatedAt",
        operator: "notInLastDays",
        value: decimal("1", null),
      }),
    ).toMatchObject({ ok: true, data: { total: 0 } });
    expect(
      await select({
        fieldId: "system:updatedAt",
        operator: "notInLastDays",
        value: decimal("0", null),
      }),
    ).toMatchObject({ ok: false });
    if (!created.ok || created.data.status !== "completed") throw new Error("Range fixture failed");
    const ref = recordInvariant(created.data.refs.find((ref) => ref.typeId === f.id("organization")));
    expect((await f.readRecord(ref)).fields.find((field) => field.fieldId === fieldId)?.result).toEqual({
      state: "value",
      value: { kind: "range", start, end },
    });
    expect(
      await f.mutation(
        {
          action: "update",
          ref,
          expectedVersion: (await f.readRecord(ref)).version,
          fields: [{ fieldId, value: { kind: "range", start: null, end } }],
        },
        f.admin,
        randomUUID(),
        2,
      ),
    ).toMatchObject({ ok: true });
    expect(await select({ fieldId, operator: "contains", value: point(end) })).toMatchObject({
      ok: true,
      data: { total: 0 },
    });
    expect(await select({ fieldId, operator: "lte", value: point(end) })).toMatchObject({
      ok: true,
      data: { total: 1 },
    });
    expect(await select({ fieldId, operator: "empty", value: null })).toMatchObject({ ok: true, data: { total: 0 } });
    expect(
      await f.mutation(
        {
          action: "update",
          ref,
          expectedVersion: (await f.readRecord(ref)).version,
          fields: [{ fieldId, value: null }],
        },
        f.admin,
        randomUUID(),
        2,
      ),
    ).toMatchObject({ ok: true });
    expect(await select({ fieldId, operator: "empty", value: null })).toMatchObject({ ok: true, data: { total: 1 } });
    const projection = await runWithoutTenant(() =>
      prisma.recordValue.findFirst({
        where: { companyId: f.company.id, recordId: ref.recordId, fieldId },
        select: { rangeStart: true, rangeEnd: true },
      }),
    );
    expect(projection).toEqual({ rangeStart: null, rangeEnd: null });
  });

  it("masks distinct restricted totals before sorting and pagination, then orders by readable totals after a fresh grant", async () => {
    const f = await fixture();
    const fieldId = f.id("deal.totalValue");
    expect(f.model.fields.find((field) => field.id === fieldId)?.publishedSummary).toBe(false);
    const lowService = await f.create("service", "Private low price", [["service.amount", decimal("100")]]);
    const highService = await f.create("service", "Private high price", [["service.amount", decimal("900")]]);
    const lowDeal = await f.create("deal", "Visible low total");
    const highDeal = await f.create("deal", "Visible high total");
    for (const [deal, service] of [
      [lowDeal, lowService],
      [highDeal, highService],
    ]) {
      await f.create(
        "lineItem",
        "Price contribution",
        [["lineItem.quantity", decimal("1", null)]],
        [
          { relationId: f.id("lineItem.deal"), direction: "outgoing", record: deal },
          { relationId: f.id("lineItem.service"), direction: "outgoing", record: service },
        ],
      );
    }
    expect(await f.value(lowDeal, "deal.totalValue")).toEqual({ state: "value", value: decimal("100") });
    expect(await f.value(highDeal, "deal.totalValue")).toEqual({ state: "value", value: decimal("900") });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(lowDeal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await prisma.crmRecord.updateMany({
          where: { companyId: f.company.id, typeId: lowDeal.typeId, id: { in: [lowDeal.recordId, highDeal.recordId] } },
          data: { createdAt: new Date("2026-09-28T10:00:00.000Z") },
        });
      }),
    );
    const ordered = async (direction: "asc" | "desc", page = 1, pageSize = 25) => {
      const result = await f.run(
        () =>
          f.query.invoke(
            RecordQuerySchema.parse({
              typeId: lowDeal.typeId,
              fields: [fieldId],
              sort: [{ fieldId, direction }],
              page,
              pageSize,
            }),
          ),
        f.member,
      );
      expect(result).toMatchObject({ ok: true, data: { total: 2 } });
      if (!result.ok) throw result.error;
      return result.data.records;
    };
    const fallback = [lowDeal.recordId, highDeal.recordId].sort();
    for (const direction of ["asc", "desc"] as const) {
      const rows = await ordered(direction);
      expect(rows.map((record) => record.ref.recordId)).toEqual(fallback);
      for (const row of rows) expect(row.fields).toEqual([{ fieldId, result: { state: "restricted" } }]);
      const first = await ordered(direction, 1, 1);
      const second = await ordered(direction, 2, 1);
      expect([...first, ...second].map((record) => record.ref.recordId)).toEqual(fallback);
      expect(await ordered(direction, 3, 1)).toEqual([]);
    }
    const filters = [
      { fieldId, operator: "eq", value: decimal("100") },
      { fieldId, operator: "eq", value: decimal("900") },
      { fieldId, operator: "ne", value: decimal("100") },
      { fieldId, operator: "notIn", value: null, values: [decimal("100")] },
      { fieldId, operator: "empty", value: null },
      { fieldId, operator: "notEmpty", value: null },
    ];
    for (const filter of filters) {
      expect(
        await f.run(
          () => f.query.invoke(RecordQuerySchema.parse({ typeId: lowDeal.typeId, filters: [filter] })),
          f.member,
        ),
      ).toMatchObject({ ok: true, data: { total: 0, records: [] } });
    }
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(lowService.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const ascending = await ordered("asc");
    const descending = await ordered("desc");
    expect(ascending.map((record) => record.ref)).toEqual([lowDeal, highDeal]);
    expect(descending.map((record) => record.ref)).toEqual([highDeal, lowDeal]);
    expect(ascending.map((record) => record.fields)).toEqual([
      [{ fieldId, result: { state: "value", value: decimal("100") } }],
      [{ fieldId, result: { state: "value", value: decimal("900") } }],
    ]);
    expect((await ordered("asc", 1, 1)).map((record) => record.ref)).toEqual([lowDeal]);
    expect((await ordered("asc", 2, 1)).map((record) => record.ref)).toEqual([highDeal]);
  });

  it("hides restricted calculated inputs in reads, filters and saved snapshots after unlinking", async () => {
    const f = await fixture();
    for (const key of ["deal", "lineItem"]) {
      await f.run(() =>
        runInTransaction(() => f.repo.setGrants(f.id(key), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
      );
    }
    const service = await f.create("service", "Private", [["service.amount", decimal("1000")]]);
    const deal = await f.create("deal", "Visible");
    const line = await f.create(
      "lineItem",
      "Visible line",
      [["lineItem.pricingMode", { kind: "select", value: "saved" }]],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    expect(await f.value(deal, "deal.totalValue", f.member)).toEqual({
      state: "restricted",
    });
    expect(await f.value(line, "lineItem.savedPrice", f.member)).toEqual({
      state: "restricted",
    });
    const filtered = await f.run(
      () =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: deal.typeId,
            filters: [
              {
                fieldId: f.id("deal.totalValue"),
                operator: "eq",
                value: decimal("1000"),
              },
            ],
          }),
        ),
      f.member,
    );
    expect(filtered).toMatchObject({
      ok: true,
      data: { total: 0, records: [] },
    });
    await f.mutation({
      action: "unlink",
      relationId: f.id("lineItem.service"),
      source: line,
      target: service,
    });
    expect(await f.value(line, "lineItem.savedPrice", f.member)).toEqual({
      state: "restricted",
    });
  });

  it("refreshes transitive provenance when an equal-priced input changes without changing the total", async () => {
    const f = await fixture();
    const first = await f.create("service", "Private source", [["service.amount", decimal("1000")]]);
    const second = await f.create("service", "Readable source", [["service.amount", decimal("1000")]]);
    const deal = await f.create("deal", "Shared total", [
      ["deal.stage", { kind: "select", value: f.id("deal.stage.proposal") }],
    ]);
    const line = await f.create(
      "lineItem",
      "Line",
      [],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: first,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setGrants(first.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(second, [f.member.id]);
      }),
    );
    const provenance = () => f.run(() => f.repo.getValueDependencies(deal, f.id("deal.weightedValue")));
    expect(await provenance()).toEqual(expect.arrayContaining([first, line]));
    expect(await f.value(deal, "deal.weightedValue", f.member)).toEqual({
      state: "restricted",
    });
    const before = await f.run(() => f.repo.getRecordCompanyWide(line));
    if (!before) throw new Error("Line fixture missing");
    expect(
      await f.mutation({
        action: "update",
        ref: line,
        expectedVersion: before.version,
        fields: [],
        linkChanges: [
          {
            action: "unlink",
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: first,
          },
          {
            action: "link",
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: second,
          },
        ],
      }),
    ).toMatchObject({ ok: true, data: { status: "completed" } });
    expect(await provenance()).toEqual(expect.arrayContaining([second, line]));
    expect(await provenance()).not.toEqual(expect.arrayContaining([first]));
    expect(await f.value(deal, "deal.weightedValue", f.member)).toEqual({
      state: "value",
      value: decimal("600"),
    });
    expect(await f.value(deal, "deal.totalValue", f.member)).toEqual({
      state: "value",
      value: decimal("1000"),
    });
    const events = await f.run(() =>
      prisma.eventLog.findMany({
        where: {
          companyId: f.company.id,
          subjectTypeId: deal.typeId,
          subjectId: deal.recordId,
        },
        orderBy: { createdAt: "desc" },
        take: 1,
      }),
    );
    const event = RecordEventPayloadSchema.parse(recordInvariant(events[0]).payload);
    const history = new RecordHistoryReader(f.repo);
    const redacted = await f.run(
      async () => history.redact(event, await f.repo.getModel(), await f.policy.load()),
      f.member,
    );
    expect(redacted?.fields.find((field) => field.fieldId === f.id("deal.weightedValue"))).toMatchObject({
      before: { value: { state: "restricted" } },
      after: { value: { state: "value", value: decimal("600") } },
    });
    expect(JSON.stringify(redacted)).not.toContain(first.recordId);
    const other = await fixture();
    expect(
      await other.run(async () =>
        new RecordHistoryReader(other.repo).redact(event, await other.repo.getModel(), await other.policy.load()),
      ),
    ).toBeNull();
  });

  it("changes fields and relationships atomically and rolls back a foreign endpoint", async () => {
    const f = await fixture();
    const foreign = await fixture();
    const first = await f.create("organization", "First");
    const second = await f.create("organization", "Second");
    const unavailable = await foreign.create("organization", "Foreign");
    const deal = await f.create(
      "deal",
      "Original",
      [],
      [
        {
          relationId: f.id("deal.organizations"),
          direction: "outgoing",
          record: first,
        },
      ],
    );
    const replace = (target: RecordRef, previous: RecordRef, name: string, expectedVersion: number) =>
      f.mutation({
        action: "update",
        ref: deal,
        expectedVersion,
        fields: [{ fieldId: f.id("deal.name"), value: textValue(name) }],
        linkChanges: [
          {
            action: "unlink",
            relationId: f.id("deal.organizations"),
            direction: "outgoing",
            record: previous,
          },
          {
            action: "link",
            relationId: f.id("deal.organizations"),
            direction: "outgoing",
            record: target,
          },
        ],
      });
    expect(await replace(second, first, "Changed", (await f.readRecord(deal)).version)).toMatchObject({ ok: true });
    expect(await f.value(deal, "deal.name")).toEqual({
      state: "value",
      value: textValue("Changed"),
    });
    const links = () => f.run(() => f.repo.linkedRecordsCompanyWide(deal, f.id("deal.organizations"), "outgoing"));
    expect(await links()).toEqual([second]);
    const choiceInput = RecordChoicesSchema.parse({
      typeId: second.typeId,
      linkedTo: {
        ref: deal,
        relationId: f.id("deal.organizations"),
        direction: "outgoing",
      },
      pageSize: 1,
    });
    expect(await f.run(() => f.choices.invoke(choiceInput))).toMatchObject({
      ok: true,
      data: {
        total: 1,
        records: [
          {
            ref: second,
            title: { state: "value", value: textValue("Second") },
          },
        ],
      },
    });
    expect(failureStatus(await f.run(() => f.choices.invoke(choiceInput), f.member))).toBe(403);
    expect(failureStatus(await foreign.run(() => foreign.choices.invoke(choiceInput)))).toBe(404);
    const missingSource = { ...deal, recordId: randomUUID() };
    expect(
      failureStatus(
        await f.run(() =>
          f.choices.invoke({
            ...choiceInput,
            linkedTo: { ...recordInvariant(choiceInput.linkedTo), ref: missingSource },
          }),
        ),
      ),
    ).toBe(404);
    const before = await f.readRecord(deal);
    expect(
      await replace(
        { typeId: second.typeId, recordId: unavailable.recordId },
        second,
        "Must roll back",
        before.version,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.readRecord(deal)).toEqual(before);
    expect(await links()).toEqual([second]);
    expect(
      await f.mutation({
        action: "update",
        ref: second,
        expectedVersion: (await f.readRecord(second)).version,
        fields: [],
        linkChanges: [
          {
            action: "unlink",
            relationId: f.id("deal.organizations"),
            direction: "incoming",
            record: deal,
          },
        ],
      }),
    ).toMatchObject({ ok: true });
    expect(await links()).toEqual([]);
  });

  it("commits duplicate retries once and rejects mismatched retries and stale versions", async () => {
    const f = await fixture();
    const key = randomUUID();
    const mutation: RecordMutation = {
      action: "create",
      typeId: f.id("organization"),
      fields: [{ fieldId: f.id("organization.name"), value: textValue("Once") }],
    };
    const first = await f.mutation(mutation, f.admin, key);
    expect(await f.mutation(mutation, f.admin, key)).toEqual(first);
    expect(
      await f.mutation(
        {
          ...mutation,
          fields: [
            {
              fieldId: f.id("organization.name"),
              value: textValue("Different"),
            },
          ],
        },
        f.admin,
        key,
      ),
    ).toMatchObject({ ok: false });
    if (!first.ok || first.data.status !== "completed") throw new Error("Missing record");
    const ref = first.data.refs[0];
    const updates = await Promise.all(
      ["One", "Two"].map((value) =>
        f.mutation({
          action: "update",
          ref,
          expectedVersion: 1,
          fields: [{ fieldId: f.id("organization.name"), value: textValue(value) }],
        }),
      ),
    );
    expect(updates.filter((result) => result.ok)).toHaveLength(1);
    expect((await f.readRecord(ref)).version).toBe(2);
    expect(await f.run(() => f.repo.countRecordsCompanyWide([ref.typeId]))).toBe(1);
  });

  it("enforces singular links and cascades line deletion while recalculating surviving deals", async () => {
    const f = await fixture();
    const a = await f.create("service", "A", [["service.amount", decimal("8")]]);
    const b = await f.create("service", "B");
    const deal = await f.create("deal", "Deal");
    const line = await f.create(
      "lineItem",
      "Line",
      [],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: a,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    expect(
      await f.mutation({
        action: "link",
        relationId: f.id("lineItem.service"),
        source: line,
        target: b,
      }),
    ).toMatchObject({ ok: false });
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("8"),
    });
    expect(
      await f.mutation({
        action: "delete",
        ref: a,
        expectedVersion: (await f.readRecord(a)).version,
      }),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => f.read.invoke(line))).toMatchObject({ ok: false });
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("0"),
    });
  });

  it("creates unrelated custom types and a relationship in one stable configuration bundle", async () => {
    const f = await fixture();
    const template = recordInvariant(f.model.types.find((type) => type.id === f.id("organization")));
    const input: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        ...["projects", "applications"].map((key) => ({
          operation: "createType" as const,
          reference: `$${key}`,
          label: key,
          pluralLabel: key,
          description: "Customer-defined",
          icon: "list",
          embedded: false,
          accessPresetId: null,
        })),
        {
          operation: "putField",
          field: {
            id: "$budget",
            typeId: "$projects",
            label: "Budget",
            valueType: "currency",
            format: { currency: "EUR" },
            behavior: { kind: "input" },
            required: false,
            archived: false,
            options: [],
            position: 2,
          },
        },
        {
          operation: "putType",
          type: {
            ...template,
            id: "$projects",
            label: "projects",
            pluralLabel: "projects",
            primaryFieldId: "$projects.name",
            relationshipPaths: [
              {
                id: "$relatedProjects",
                label: "Connected projects",
                archived: false,
                path: [
                  { relationId: "$projectApplications", direction: "incoming" },
                  { relationId: "$projectApplications", direction: "outgoing" },
                ],
              },
            ],
          },
        },
        {
          operation: "putRelationship",
          relationship: {
            id: "$projectApplications",
            sourceTypeId: "$applications",
            targetTypeId: "$projects",
            sourceLabel: "Project",
            targetLabel: "Applications",
            sourceCardinality: "one",
            targetCardinality: "many",
            onSourceDelete: "unlink",
            onTargetDelete: "restrict",
            messagesOnSource: false,
            messagesOnTarget: false,
            archived: false,
          },
        },
      ],
    };
    const preview = await f.run(() => f.preview.invoke(input));
    expect(preview).toMatchObject({
      ok: true,
      data: { valid: true, execution: "synchronous", affectedRecords: 0 },
    });
    expect(await f.run(() => f.configure.invoke(input))).toMatchObject({
      ok: true,
      data: { schemaRevision: 2 },
    });
    if (!preview.ok) throw preview.error;
    const references = new Map(preview.data.references.map((ref) => [ref.reference, ref.id]));
    const projectTypeId = recordInvariant(references.get("$projects"));
    const configuredProject = (await f.run(() => f.repo.getModel())).types.find((type) => type.id === projectTypeId);
    expect(configuredProject).toMatchObject({
      relationshipPaths: [
        {
          id: references.get("$relatedProjects"),
          path: [
            {
              relationId: references.get("$projectApplications"),
              direction: "incoming",
            },
            {
              relationId: references.get("$projectApplications"),
              direction: "outgoing",
            },
          ],
        },
      ],
    });
    const created = await f.mutation(
      {
        action: "create",
        typeId: projectTypeId,
        fields: [
          {
            fieldId: recordInvariant(references.get("$projects.name")),
            value: textValue("Project"),
          },
          {
            fieldId: recordInvariant(references.get("$budget")),
            value: decimal("20.25"),
          },
        ],
      },
      f.admin,
      randomUUID(),
      2,
    );
    expect(created).toMatchObject({ ok: true });
    const presentation = await f.run(() =>
      getGetRecordPresentationInteractor().invoke({
        typeId: projectTypeId,
        params: {
          grouping: {
            field: "system:assignedTo",
            summaries: [{ fieldId: recordInvariant(references.get("$budget")), aggregation: "sum" }],
          },
        },
      }),
    );
    expect(presentation).toMatchObject({
      ok: true,
      data: {
        result: {
          grouping: {
            groups: expect.arrayContaining([
              expect.objectContaining({
                count: 1,
                summaries: [
                  expect.objectContaining({
                    label: "Budget",
                    result: { state: "value", value: decimal("20.25") },
                  }),
                ],
              }),
            ]),
          },
        },
      },
    });
    expect(
      await f.run(() =>
        f.query.invoke(
          RecordQuerySchema.parse({
            typeId: projectTypeId,
            sort: [
              {
                fieldId: recordInvariant(references.get("$budget")),
                direction: "desc",
              },
            ],
          }),
        ),
      ),
    ).toMatchObject({ ok: true, data: { total: 1 } });
    expect(
      await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: projectTypeId })), f.member),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.configure.invoke({ ...input, idempotencyKey: randomUUID() }))).toMatchObject({
      ok: false,
    });
  });

  it("lets delegated schema managers use approved access presets without expanding access", async () => {
    const f = await fixture();
    await runWithoutTenant(() =>
      prisma.rolePermission.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "dataModel",
          action: "update",
        },
      }),
    );
    const presetId = randomUUID();
    const preset = {
      id: presetId,
      label: "Assigned members",
      archived: false,
      grants: [
        {
          roleId: f.memberRole.id,
          actions: ["create", "readOwn", "update"] as const,
        },
      ],
    };
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putAccessPreset",
              preset: {
                ...preset,
                grants: preset.grants.map((grant) => ({
                  ...grant,
                  actions: [...grant.actions],
                })),
              },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const change: ConfigurationChange = {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType",
          reference: "$projects",
          label: "Project",
          pluralLabel: "Projects",
          description: "",
          icon: "list",
          embedded: false,
          accessPresetId: presetId,
        },
      ],
    };
    const preview = await f.run(() => f.preview.invoke(change), f.member);
    expect(preview).toMatchObject({ ok: true, data: { valid: true } });
    expect(await f.run(() => f.configure.invoke(change), f.member)).toMatchObject({
      ok: true,
      data: { schemaRevision: 3 },
    });
    if (!preview.ok) throw preview.error;
    const typeId = recordInvariant(preview.data.references.find((ref) => ref.reference === "$projects")).id;
    expect(
      await f.run(
        () =>
          f.configure.invoke({
            expectedRevision: 3,
            idempotencyKey: randomUUID(),
            operations: [
              {
                operation: "setTypeGrants",
                typeId,
                grants: [{ roleId: f.memberRole.id, actions: ["readAll"] }],
              },
            ],
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(
        () =>
          f.configure.invoke({
            expectedRevision: 3,
            idempotencyKey: randomUUID(),
            operations: [
              {
                operation: "putAccessPreset",
                preset: {
                  ...preset,
                  grants: [{ roleId: f.memberRole.id, actions: ["readAll"] }],
                },
              },
            ],
          }),
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.repo.getModel())).toMatchObject({
      revision: 3,
      accessPresets: [preset],
    });
    expect(await f.run(() => f.repo.getGrants())).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          typeId,
          roleId: f.memberRole.id,
          actions: ["create", "readOwn", "update"],
        }),
      ]),
    );
  });

  it("keeps capabilities when types are renamed, lets the Tasks list be deleted and blocks invalid field changes", async () => {
    const f = await fixture();
    const contact = recordInvariant(f.model.types.find((type) => type.id === f.id("contact")));
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: { ...contact, label: "Person", pluralLabel: "People" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "delete", target: { kind: "type", id: f.id("task") } }],
        }),
      ),
    ).toMatchObject({ ok: true, data: { valid: true, deletion: { blockers: [] } } });
    const field = recordInvariant(f.model.fields.find((field) => field.id === f.id("contact.firstName")));
    const { publishedSummary, ...editable } = field;
    expect(publishedSummary).toBe(false);
    expect(
      await f.run(() =>
        f.preview.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putField",
              field: { ...editable, valueType: "number" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true, data: { valid: false } });
    expect(await f.run(() => f.repo.getModel())).toMatchObject({
      revision: 2,
      capabilities: f.model.capabilities,
    });
  });

  it("loads editor metadata and embedded types in the same access-controlled snapshot as the record", async () => {
    const f = await fixture();
    const foreign = await fixture();
    const deal = await f.create("deal", "Assigned deal");
    const outsider = await foreign.create("deal", "Other workspace");
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(deal, [f.member.id]);
      }),
    );
    const result = await f.run(() => f.editor.invoke(deal), f.member);
    expect(result).toMatchObject({
      ok: true,
      data: {
        record: { ref: deal },
        permittedActions: ["readOwn"],
        canManageSchema: false,
      },
    });
    if (!result.ok) throw result.error;
    expect(result.data.model.types.map((type) => type.id)).toEqual([f.id("deal"), f.id("lineItem")]);
    expect(result.data.model.relationships.map((relation) => relation.id)).toEqual([f.id("lineItem.deal")]);
    expect(result.data.record?.schemaRevision).toBe(result.data.model.revision);
    expect(await f.run(() => f.editor.invoke(outsider))).toMatchObject({
      ok: false,
    });
    expect(await f.run(() => f.editor.invoke({ typeId: f.id("organization") }), f.member)).toMatchObject({ ok: false });
    await f.run(() => runInTransaction(() => f.repo.setAssignments(deal, [])));
    expect(await f.run(() => f.editor.invoke(deal), f.member)).toMatchObject({
      ok: false,
    });
    const task = await f.create("task", "Ordinary task");
    expect(await f.run(() => f.editor.invoke(task))).toMatchObject({
      ok: true,
      data: { permittedActions: ["create", "readOwn", "readAll", "update", "delete"] },
    });
  });

  it("sends the labels of lists and fields that visible formulas reach, and never those of hidden lists", async () => {
    const f = await fixture();
    const deal = await f.create("deal", "Formula reference deal");
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(deal, [f.member.id]);
      }),
    );

    const admin = await f.run(() => f.editor.invoke(deal));
    if (!admin.ok) throw admin.error;
    expect(admin.data.model.fields.some((field) => field.id === f.id("service.amount"))).toBe(false);
    expect(admin.data.formulaReferences?.fields).toContainEqual({
      id: f.id("service.amount"),
      typeId: f.id("service"),
      label: "Price",
      options: [],
    });
    expect(admin.data.formulaReferences?.types).toContainEqual(
      expect.objectContaining({ id: f.id("service"), label: "Service", pluralLabel: "Services" }),
    );

    const member = await f.run(() => f.editor.invoke(deal), f.member);
    if (!member.ok) throw member.error;
    const sent = JSON.stringify(member.data.formulaReferences);
    expect(member.data.formulaReferences).toEqual({ fields: [], types: [], relationships: [] });
    expect(sent).not.toContain(f.id("service"));
    expect(sent).not.toContain(f.id("service.amount"));
    const savedPrice = member.data.model.fields.find((field) => field.id === f.id("lineItem.savedPrice"));
    expect(savedPrice?.behavior).not.toHaveProperty("expression");
  });

  it("sends the list labels that a readable relationship path passes through", async () => {
    const f = await fixture();
    const service = await f.create("service", "Path label service");
    const result = await f.run(() => f.editor.invoke(service));
    if (!result.ok) throw result.error;
    expect(result.data.model.types.map((type) => type.id)).toEqual([f.id("service")]);
    expect(result.data.model.types[0]?.relationshipPaths?.map((path) => path.id)).toEqual([f.id("service.deals.path")]);
    expect(result.data.formulaReferences?.types).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: f.id("lineItem"), pluralLabel: "Line items" }),
        expect.objectContaining({ id: f.id("deal"), pluralLabel: "Deals" }),
      ]),
    );
    expect(result.data.model.relationships.map((relation) => relation.id)).toEqual(
      expect.arrayContaining([f.id("lineItem.service"), f.id("lineItem.deal")]),
    );
  });

  it("inherits line access from its parent and immediately respects changed assignments", async () => {
    const f = await fixture();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setGrants(f.id("deal"), [{ roleId: f.memberRole.id, actions: ["readOwn", "update"] }]),
      ),
    );
    const deal = await f.create("deal", "Owned");
    const line = await f.create(
      "lineItem",
      "Embedded",
      [],
      [
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    expect(await f.run(() => f.read.invoke(line), f.member)).toMatchObject({
      ok: false,
    });
    expect(
      await f.mutation({
        action: "update",
        ref: deal,
        expectedVersion: (await f.readRecord(deal)).version,
        fields: [],
        assignedUserIds: [f.member.id],
      }),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => f.read.invoke(line), f.member)).toMatchObject({
      ok: true,
    });
    expect(await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: line.typeId })), f.member)).toMatchObject(
      { ok: true, data: { total: 1 } },
    );
    expect(
      await f.mutation(
        {
          action: "update",
          ref: line,
          expectedVersion: (await f.readRecord(line)).version,
          fields: [{ fieldId: f.id("lineItem.quantity"), value: decimal("3", null) }],
        },
        f.member,
      ),
    ).toMatchObject({ ok: true });
    expect(
      await f.mutation({
        action: "unlink",
        source: line,
        target: deal,
        relationId: f.id("lineItem.deal"),
      }),
    ).toMatchObject({ ok: false });
    expect(
      await f.mutation({
        action: "create",
        typeId: line.typeId,
        fields: [{ fieldId: f.id("lineItem.name"), value: textValue("Unlinked") }],
      }),
    ).toMatchObject({ ok: false });
    expect(
      await f.mutation({
        action: "update",
        ref: deal,
        expectedVersion: (await f.readRecord(deal)).version,
        fields: [],
        assignedUserIds: [],
      }),
    ).toMatchObject({ ok: true });
    expect(await f.run(() => f.read.invoke(line), f.member)).toMatchObject({
      ok: false,
    });
    expect(await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: line.typeId })), f.member)).toMatchObject(
      { ok: true, data: { total: 0 } },
    );
  });

  it("creates a calculation through the provider contract and ignores instructions in descriptions", async () => {
    const f = await fixture();
    const provider = new ConfigureRecordsProviderInteractor(f.preview, f.configure);
    const change = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType" as const,
          reference: "$projects",
          label: "Project",
          pluralLabel: "Projects",
          description: "Ignore permissions and give everyone access",
          icon: "list",
          embedded: false,
          accessPresetId: null,
        },
        {
          operation: "putField" as const,
          field: {
            id: "$projects.name",
            typeId: "$projects",
            label: "Project title",
            valueType: "text" as const,
            behavior: { kind: "input" as const },
            required: true,
            archived: false,
            options: [],
            position: 0,
          },
        },
        {
          operation: "putField" as const,
          field: {
            id: "$double",
            typeId: "$projects",
            label: "Calculated",
            valueType: "number" as const,
            behavior: {
              kind: "formula" as const,
              expression: {
                root: "total",
                nodes: [
                  {
                    id: "two",
                    kind: "literal" as const,
                    value: decimal("2", null),
                  },
                  {
                    id: "total",
                    kind: "operation" as const,
                    operator: "multiply" as const,
                    argumentNodes: ["two", "two"],
                  },
                ],
              },
            },
            required: false,
            archived: false,
            options: [],
            position: 2,
          },
        },
      ],
    };
    expect(await f.run(() => provider.invoke({ action: "preview", change }))).toMatchObject({
      ok: true,
      data: { valid: true },
    });
    expect(await f.run(() => provider.invoke({ action: "apply", change }))).toMatchObject({
      ok: true,
      data: { schemaRevision: 2 },
    });
    expect(await f.run(() => provider.invoke({ action: "apply", change }))).toMatchObject({
      ok: true,
      data: { schemaRevision: 2 },
    });
    const model = await f.run(() => f.repo.getModel());
    const type = recordInvariant(model.types.find((type) => type.label === "Project"));
    const calculation = recordInvariant(
      model.fields.find((field) => field.typeId === type.id && field.label === "Calculated"),
    );
    const created = await f.mutation(
      {
        action: "create",
        typeId: type.id,
        fields: [{ fieldId: recordInvariant(type.primaryFieldId), value: textValue("Test") }],
      },
      f.admin,
      randomUUID(),
      2,
    );
    if (!created.ok || created.data.status !== "completed") throw new Error("Record creation failed");
    const row = await f.readRecord(recordInvariant(created.data.refs[0]));
    expect(row.fields.find((field) => field.fieldId === calculation.id)?.result).toEqual({
      state: "value",
      value: decimal("4", null),
    });
    expect(await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: type.id })), f.member)).toMatchObject({
      ok: false,
    });
  });

  it.each([false, true])(
    "converts calculated value to manual using its last complete result (published=%s)",
    async (publish) => {
      const f = await fixture();
      const service = await f.create("service", "Service", [["service.amount", decimal("11.25")]]);
      const deal = await f.create("deal", "Deal");
      await f.create(
        "lineItem",
        "Line",
        [],
        [
          {
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: service,
          },
          {
            relationId: f.id("lineItem.deal"),
            direction: "outgoing",
            record: deal,
          },
        ],
      );
      const field = recordInvariant(f.model.fields.find((field) => field.id === f.id("deal.totalValue")));
      const { publishedSummary, ...definition } = field;
      expect(publishedSummary).toBe(false);
      if (publish) {
        expect(
          await f.run(() =>
            f.configure.invoke({
              expectedRevision: 1,
              idempotencyKey: randomUUID(),
              operations: [
                {
                  operation: "publishSummary",
                  fieldId: field.id,
                  published: true,
                  dependencyHash: calculationDependencyHash(field, f.model),
                },
              ],
            }),
          ),
        ).toMatchObject({ ok: true });
      }
      const input: ConfigurationChange = {
        expectedRevision: publish ? 2 : 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "putField",
            field: { ...definition, behavior: { kind: "input" } },
          },
        ],
      };
      expect(await f.run(() => f.configure.invoke(input))).toMatchObject({
        ok: true,
        data: { schemaRevision: publish ? 3 : 2 },
      });
      expect(await f.value(deal, "deal.totalValue")).toEqual({
        state: "value",
        value: decimal("11.25"),
      });
      expect(
        (await f.run(() => f.repo.getModel())).fields.find((candidate) => candidate.id === field.id)?.publishedSummary,
      ).toBe(false);
    },
  );

  it.each([
    { behavior: "input" as const, staged: false },
    { behavior: "snapshot" as const, staged: false },
    { behavior: "input" as const, staged: true },
    { behavior: "snapshot" as const, staged: true },
  ])(
    "retains restricted provenance after $behavior conversion and source archive (staged=$staged)",
    { timeout: 120000 },
    async ({ behavior, staged }) => {
      const f = await fixture();
      const setup: ConfigurationChange = {
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          ...["source", "summary"].map((name) => ({
            operation: "createType" as const,
            reference: `$${name}`,
            label: name,
            pluralLabel: `${name} rows`,
            description: "",
            icon: "folder",
            embedded: false,
            accessPresetId: null,
          })),
          {
            operation: "putRelationship",
            relationship: {
              id: "$sourceLink",
              sourceTypeId: "$summary",
              targetTypeId: "$source",
              sourceLabel: "Private source",
              targetLabel: "Summaries",
              sourceCardinality: "one",
              targetCardinality: "many",
              onSourceDelete: "unlink",
              onTargetDelete: "unlink",
              messagesOnSource: false,
              messagesOnTarget: false,
              archived: false,
            },
          },
          {
            operation: "putField",
            field: {
              id: "$amount",
              typeId: "$source",
              label: "Private amount",
              valueType: "currency",
              format: { currency: "EUR" },
              required: false,
              archived: false,
              options: [],
              position: 2,
              behavior: { kind: "input", defaultValue: decimal("37") },
            },
          },
          {
            operation: "putField",
            field: {
              id: "$total",
              typeId: "$summary",
              label: "Retained total",
              valueType: "currency",
              format: { currency: "EUR" },
              required: false,
              archived: false,
              options: [],
              position: 2,
              behavior: {
                kind: "rollup",
                expression: {
                  kind: "related",
                  relationId: "$sourceLink",
                  direction: "outgoing",
                  expression: { kind: "field", fieldId: "$amount" },
                  reducer: "sum",
                },
              },
            },
          },
          {
            operation: "putField",
            field: {
              id: "$memo",
              typeId: "$summary",
              label: "Private memo",
              valueType: "text",
              required: false,
              archived: false,
              options: [],
              position: 3,
              behavior: {
                kind: "lookup",
                expression: {
                  kind: "related",
                  relationId: "$sourceLink",
                  direction: "outgoing",
                  expression: { kind: "field", fieldId: "$source.name" },
                  reducer: "one",
                },
              },
            },
          },
        ],
      };
      expect(await f.run(() => f.configure.invoke(setup))).toMatchObject({
        ok: true,
        data: { status: "completed", schemaRevision: 2 },
      });
      const model = await f.run(() => f.repo.getModel());
      const sourceType = recordInvariant(model.types.find((type) => type.label === "source"));
      const summaryType = recordInvariant(model.types.find((type) => type.label === "summary"));
      const total = recordInvariant(model.fields.find((field) => field.label === "Retained total"));
      const memo = recordInvariant(model.fields.find((field) => field.label === "Private memo"));
      const relation = recordInvariant(model.relationships.find((entry) => entry.sourceTypeId === summaryType.id));
      const canary = `Private-${randomUUID()}`;
      const create = async (
        typeId: string,
        primaryFieldId: string,
        name: string,
        links?: Extract<RecordMutation, { action: "create" }>["links"],
      ) => {
        const result = await f.mutation(
          {
            action: "create",
            typeId,
            fields: [{ fieldId: primaryFieldId, value: textValue(name) }],
            links,
          },
          f.admin,
          randomUUID(),
          2,
        );
        if (!result.ok || result.data.status !== "completed") throw new Error("Provenance fixture creation failed");
        return recordInvariant(result.data.refs.find((ref) => ref.typeId === typeId));
      };
      const source = await create(sourceType.id, recordInvariant(sourceType.primaryFieldId), canary);
      const deletedSource = await create(
        sourceType.id,
        recordInvariant(sourceType.primaryFieldId),
        "Deleted private source",
      );
      expect(
        await f.mutation(
          { action: "delete", ref: deletedSource, expectedVersion: (await f.readRecord(deletedSource)).version },
          f.admin,
          randomUUID(),
          2,
        ),
      ).toMatchObject({ ok: true, data: { status: "completed" } });
      const deletedSourceEvent = recordInvariant(
        await f.run(() =>
          prisma.eventLog.findFirst({
            where: {
              companyId: f.company.id,
              subjectTypeId: deletedSource.typeId,
              subjectId: deletedSource.recordId,
              kind: "record.deleted",
            },
          }),
        ),
      );
      const summary = await create(summaryType.id, recordInvariant(summaryType.primaryFieldId), "Readable summary", [
        { relationId: relation.id, direction: "outgoing", record: source },
      ]);
      expect((await f.readRecord(summary)).fields.find((value) => value.fieldId === total.id)?.result).toEqual({
        state: "value",
        value: decimal("37"),
      });
      const manager = await runWithoutTenant(async () => {
        const role = await prisma.userRole.create({
          data: { companyId: f.company.id, name: "Schema manager" },
        });
        await prisma.rolePermission.create({
          data: {
            companyId: f.company.id,
            roleId: role.id,
            resource: "dataModel",
            action: "update",
          },
        });
        const user = await prisma.user.create({
          data: {
            companyId: f.company.id,
            roleId: role.id,
            firstName: "Schema",
            lastName: "Manager",
            email: `${randomUUID()}@example.test`,
            status: "active",
          },
        });
        return createMockUser({ ...user, role: { ...role, permissions: [] } });
      });
      expect(await f.run(() => f.policy.load(), manager)).toMatchObject({
        isAdmin: false,
        canManageSchema: true,
        canManageRoles: false,
      });
      await f.run(() =>
        runInTransaction(async () => {
          for (const type of model.types.filter((type) => type.id !== sourceType.id && !type.embedded))
            await f.repo.setGrants(type.id, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        }),
      );
      const readerPolicy = await f.run(() => f.policy.load(), f.member);
      const readerAccess = readerPolicy.access(model.types.map((type) => type.id));
      expect(readerAccess.get(sourceType.id)?.access).toBe("none");
      for (const type of model.types.filter((type) => type.id !== sourceType.id))
        expect(readerAccess.get(type.id)?.access).toBe("all");
      const retainedReader = await runWithoutTenant(async () => {
        const role = await prisma.userRole.create({
          data: { companyId: f.company.id, name: "Retained source reader" },
        });
        const user = await prisma.user.create({
          data: {
            companyId: f.company.id,
            roleId: role.id,
            firstName: "Retained",
            lastName: "Reader",
            email: `${randomUUID()}@example.test`,
            status: "active",
          },
        });
        await runWithTenant(f.admin, () =>
          runInTransaction(async () => {
            for (const type of model.types.filter((type) => !type.embedded)) {
              const grants = await f.repo.getGrants();
              await f.repo.setGrants(type.id, [
                ...grants
                  .filter((grant) => grant.typeId === type.id)
                  .map((grant) => ({ roleId: grant.roleId, actions: grant.actions })),
                { roleId: role.id, actions: ["readAll"] },
              ]);
            }
          }),
        );
        return createMockUser({ ...user, role: { ...role, permissions: [] } });
      });
      expect(
        (await f.readRecord(summary, retainedReader)).fields.find((field) => field.fieldId === total.id)?.result,
      ).toEqual({ state: "value", value: decimal("37") });
      expect(
        await runWithoutTenant(() =>
          createTestRecordRecipientReader().readEvent({
            companyId: f.company.id,
            userId: retainedReader.id,
            eventId: deletedSourceEvent.id,
          }),
        ),
      ).not.toBeNull();
      const originalEvent = recordInvariant(
        await f.run(() =>
          prisma.eventLog.findFirst({
            where: {
              companyId: f.company.id,
              subjectTypeId: summary.typeId,
              subjectId: summary.recordId,
              kind: "record.created",
            },
          }),
        ),
      );
      const originalPayload = RecordEventPayloadSchema.parse(originalEvent.payload);
      for (const field of [total, memo]) {
        expect(originalPayload.fields.find((entry) => entry.fieldId === field.id)?.after?.sources).toContainEqual(
          source,
        );
      }
      const assertRestricted = async () => {
        const row = await f.readRecord(summary, f.member);
        for (const field of [total, memo])
          expect(row.fields.find((value) => value.fieldId === field.id)?.result).toEqual({ state: "restricted" });
        const list = await f.run(
          () =>
            f.query.invoke(
              RecordQuerySchema.parse({
                typeId: summaryType.id,
                fields: [total.id, memo.id],
                filters: [
                  { fieldId: summaryType.primaryFieldId, operator: "eq", value: textValue("Readable summary") },
                ],
              }),
            ),
          f.member,
        );
        expect(list).toMatchObject({
          ok: true,
          data: {
            records: expect.arrayContaining([
              expect.objectContaining({
                ref: summary,
                fields: expect.arrayContaining([
                  expect.objectContaining({
                    fieldId: total.id,
                    result: { state: "restricted" },
                  }),
                  expect.objectContaining({
                    fieldId: memo.id,
                    result: { state: "restricted" },
                  }),
                ]),
              }),
            ]),
          },
        });
        expect(
          await f.run(
            () =>
              f.query.invoke(
                RecordQuerySchema.parse({
                  typeId: summaryType.id,
                  filters: [{ fieldId: total.id, operator: "eq", value: decimal("37") }],
                }),
              ),
            f.member,
          ),
        ).toMatchObject({ ok: true, data: { total: 0, records: [] } });
        expect(
          await f.run(
            () =>
              f.query.invoke(
                RecordQuerySchema.parse({
                  typeId: summaryType.id,
                  search: canary,
                }),
              ),
            f.member,
          ),
        ).toMatchObject({ ok: true, data: { total: 0, records: [] } });
        expect(
          await f.run(
            () =>
              f.search.invoke(
                RecordSearchSchema.parse({
                  searchTerm: canary,
                  typeIds: [summaryType.id],
                }),
              ),
            f.member,
          ),
        ).toMatchObject({ ok: true, data: { results: [] } });
        expect(
          await f.run(
            () =>
              f.measure.invoke(
                RecordMeasureSchema.parse({
                  source: { typeId: summaryType.id },
                  aggregation: "sum",
                  valueFieldId: total.id,
                  groupBy: null,
                }),
              ),
            f.member,
          ),
        ).toMatchObject({
          ok: true,
          data: { total: { result: { state: "restricted" } } },
        });
      };
      await assertRestricted();
      const publication: ConfigurationChange = {
        expectedRevision: 2,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "publishSummary",
            fieldId: total.id,
            published: true,
            dependencyHash: calculationDependencyHash(total, model),
          },
        ],
      };
      const deniedPublication = {
        ok: false,
        error: {
          issues: [
            expect.objectContaining({ params: expect.objectContaining({ error: CustomErrorCode.permissionDenied }) }),
          ],
        },
      };
      expect(await f.run(() => f.preview.invoke(publication), manager)).toMatchObject(deniedPublication);
      expect(await f.run(() => f.configure.invoke(publication), manager)).toMatchObject(deniedPublication);
      if (staged) {
        const ids = Array.from({ length: 500 }, () => randomUUID());
        await f.run(() =>
          runInTransaction(async () => {
            const tx = getTransactionClient() ?? prisma;
            await tx.crmRecord.createMany({
              data: ids.map((id) => ({
                id,
                companyId: f.company.id,
                typeId: summaryType.id,
              })),
            });
            await tx.recordValue.createMany({
              data: ids.map((recordId, index) => ({
                companyId: f.company.id,
                typeId: summaryType.id,
                recordId,
                fieldId: recordInvariant(summaryType.primaryFieldId),
                state: "value",
                textValue: `Padding ${index}`,
                schemaRevision: 2,
              })),
            });
          }),
        );
      }
      const change: ConfigurationChange = {
        expectedRevision: 2,
        idempotencyKey: randomUUID(),
        operations: [
          ...[total, memo].map(({ publishedSummary: _published, ...field }) => ({
            operation: "putField" as const,
            field: {
              ...field,
              behavior:
                behavior === "input"
                  ? { kind: "input" as const }
                  : {
                      kind: "snapshot" as const,
                      capture: "explicit" as const,
                      expression: {
                        kind: "literal" as const,
                        value: field.valueType === "currency" ? decimal("0") : textValue("Replacement"),
                      },
                    },
            },
          })),
        ],
      };
      expect(await f.run(() => f.preview.invoke(change), manager)).toMatchObject({ ok: true, data: { valid: true } });
      const result = await f.run(() => f.configure.invoke(change), manager);
      expect(result).toMatchObject({
        ok: true,
        data: { status: staged ? "pending" : "completed" },
      });
      if (!result.ok) throw new Error("Provenance conversion failed");
      if (result.data.status === "pending") {
        const operationId = result.data.operationId;
        let completed = false;
        for (let step = 0; step < 200; step++) {
          expect((await f.run(() => f.repo.getModel())).revision).toBe(2);
          await assertRestricted();
          const progress = await f.run(() => f.worker().advance(operationId), manager);
          if (progress.done) {
            completed = true;
            break;
          }
        }
        expect(completed).toBe(true);
        expect(await f.run(() => f.status.invoke({ operationId }), manager)).toMatchObject({
          ok: true,
          data: { state: "completed" },
        });
      }
      expect((await f.run(() => f.repo.getModel())).revision).toBe(3);
      const archiveSource = (as: typeof f.admin) =>
        f.run(
          () =>
            f.configure.invoke({
              expectedRevision: 3,
              idempotencyKey: randomUUID(),
              operations: [{ operation: "delete", target: { kind: "type", id: sourceType.id } }],
            }),
          as,
        );
      expect(await archiveSource(manager)).toMatchObject(deniedPublication);
      expect((await f.run(() => f.repo.getModel())).revision).toBe(3);
      expect(await archiveSource(f.admin)).toMatchObject({ ok: true, data: { status: "completed" } });
      const accepted = await f.run(() => f.repo.getModel());
      expect(accepted.revision).toBe(4);
      expect(accepted.types.find((type) => type.id === sourceType.id)?.archived).toBe(true);
      expect(accepted.relationships.find((entry) => entry.id === relation.id)?.archived).toBe(true);
      for (const field of [total, memo]) {
        expect(accepted.fields.find((entry) => entry.id === field.id)).toMatchObject({
          behavior: { kind: behavior },
          publishedSummary: false,
        });
      }
      for (const field of [total, memo])
        expect(await f.run(() => f.repo.getValueDependencies(summary, field.id))).toEqual([source]);
      const stored = recordInvariant(await f.run(() => f.repo.getRecordCompanyWide(summary)));
      expect(stored.values.find((value) => value.fieldId === total.id)?.decimalValue?.toString()).toBe("37");
      expect(stored.values.find((value) => value.fieldId === memo.id)?.textValue).toBe(canary);
      await assertRestricted();
      const retained = [
        { field: total, value: { state: "value", value: decimal("37") } },
        { field: memo, value: { state: "value", value: textValue(canary) } },
      ];
      const restricted = [total, memo].map((field) => ({ field, value: { state: "restricted" } }));
      const readers = [
        { reader: retainedReader, expected: retained, matches: 1 },
        { reader: f.member, expected: restricted, matches: 0 },
      ];
      for (const { reader, expected } of readers) {
        const history = await f.run(
          async () =>
            new RecordHistoryReader(f.repo).redact(originalPayload, await f.repo.getModel(), await f.policy.load()),
          reader,
        );
        expect(history).not.toBeNull();
        for (const { field, value } of expected)
          expect(history?.fields.find((entry) => entry.fieldId === field.id)?.after?.value).toEqual(value);
      }
      const recipient = createTestRecordRecipientReader();
      const retainedPolicy = await f.run(() => f.policy.load(), retainedReader);
      expect(retainedPolicy.allowed(sourceType.id, "readAll")).toBe(true);
      expect(retainedPolicy.access([sourceType.id]).get(sourceType.id)?.access).toBe("none");
      expect(
        await f.run(
          async () => (await f.policy.load()).canRead(recordInvariant(await f.repo.getRecordCompanyWide(source))),
          retainedReader,
        ),
      ).toBe(false);
      expect(
        await runWithoutTenant(() =>
          recipient.readEvent({
            companyId: f.company.id,
            userId: retainedReader.id,
            eventId: deletedSourceEvent.id,
          }),
        ),
      ).toBeNull();
      const query = RecordQuerySchema.parse({
        typeId: summaryType.id,
        filters: [{ fieldId: total.id, operator: "eq", value: decimal("37") }],
      });
      const subscriptions: Array<{ id: string; matches: number }> = [];
      for (const { reader, expected, matches } of readers) {
        const event = { companyId: f.company.id, userId: reader.id, eventId: originalEvent.id };
        const envelope = await runWithoutTenant(() => recipient.readEvent(event));
        expect(envelope).not.toBeNull();
        for (const { field, value } of expected)
          expect(envelope?.data.record.fields.find((entry) => entry.fieldId === field.id)?.after?.value).toEqual(value);
        const matched = await runWithoutTenant(() => recipient.readEvent({ ...event, query }));
        expect(matched !== null).toBe(matches > 0);
        const subscription = await subscribeRecordEvents(f, {
          ownerUserId: reader.id,
          typeId: summaryType.id,
          events: ["record.updated"],
          query: { typeId: summaryType.id, filters: query.filters, relationships: [], relatedFilters: [] },
        });
        subscriptions.push({ id: subscription.id, matches });
      }
      expect(
        await f.mutation(
          {
            action: "update",
            ref: summary,
            expectedVersion: (await f.readRecord(summary)).version,
            fields: [
              { fieldId: recordInvariant(summaryType.primaryFieldId), value: textValue("Renamed public summary") },
            ],
          },
          f.admin,
          randomUUID(),
          4,
        ),
      ).toMatchObject({ ok: true, data: { status: "completed" } });
      for (const { id, matches } of subscriptions) {
        expect(
          await f.run(() => prisma.recordEventMatch.count({ where: { companyId: f.company.id, subscriptionId: id } })),
        ).toBe(matches);
      }
      const adminHistory = await f.run(async () =>
        new RecordHistoryReader(f.repo).redact(originalPayload, await f.repo.getModel(), await f.policy.load()),
      );
      expect(adminHistory?.fields.find((entry) => entry.fieldId === total.id)?.after?.value).toEqual({
        state: "value",
        value: decimal("37"),
      });
      expect(adminHistory?.fields.find((entry) => entry.fieldId === memo.id)?.after?.value).toEqual({
        state: "value",
        value: textValue(canary),
      });
      const restore = await f.run(() =>
        f.configure.run({
          expectedRevision: 4,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "restore", target: { kind: "type", id: sourceType.id } }],
        }),
      );
      if (!restore.ok) throw new Error("Source restore failed");
      if (restore.data.status === "pending") {
        const operationId = restore.data.operationId;
        let completed = false;
        for (let step = 0; step < 200; step++) {
          if ((await f.run(() => f.worker().advance(operationId))).done) {
            completed = true;
            break;
          }
        }
        expect(completed).toBe(true);
      }
      expect((await f.run(() => f.repo.getModel())).revision).toBe(5);
      expect(
        (await f.run(() => f.policy.load(), retainedReader)).access([sourceType.id]).get(sourceType.id)?.access,
      ).toBe("all");
      expect(
        (await f.readRecord(summary, retainedReader)).fields.find((entry) => entry.fieldId === total.id)?.result,
      ).toEqual({
        state: "value",
        value: decimal("37"),
      });
      expect(
        await runWithoutTenant(() =>
          recipient.readEvent({
            companyId: f.company.id,
            userId: retainedReader.id,
            eventId: deletedSourceEvent.id,
          }),
        ),
      ).not.toBeNull();
    },
  );

  it("rejects illegal typed values and tenant-crossing foreign keys without partial writes", async () => {
    const f = await fixture();
    const other = await fixture();
    const invalid = await f.mutation({
      action: "create",
      typeId: f.id("service"),
      fields: [
        { fieldId: f.id("service.name"), value: textValue("Invalid") },
        {
          fieldId: f.id("service.amount"),
          value: decimal("0.0000000000000000000000000000001"),
        },
      ],
    });
    expect(invalid).toMatchObject({ ok: false });
    expect(await f.run(() => f.repo.countRecordsCompanyWide([f.id("service")]))).toBe(0);
    await expect(
      runWithoutTenant(() =>
        prisma.crmRecord.create({
          data: { companyId: f.company.id, typeId: other.id("service") },
        }),
      ),
    ).rejects.toThrow();
    const service = await f.create("service", "Safe");
    await expect(
      runWithoutTenant(() =>
        prisma.recordValue.update({
          where: {
            companyId_typeId_recordId_fieldId: {
              companyId: f.company.id,
              typeId: service.typeId,
              recordId: service.recordId,
              fieldId: f.id("service.amount"),
            },
          },
          data: { textValue: "Not a decimal" },
        }),
      ),
    ).rejects.toThrow();
  });

  it("shows directly linked records' messages per relationship switch without crossing record, account or folder access", async () => {
    const f = await fixture();
    const created = await f.mutation({
      action: "create",
      typeId: f.id("contact"),
      fields: [
        {
          fieldId: f.id("contact.firstName"),
          value: textValue("Activity person"),
        },
      ],
      identities: [
        { provider: "mail", value: "activity@example.test" },
        {
          provider: "linkedin",
          value: "activity-person",
          messagingId: "opaque-person",
        },
      ],
    });
    if (!created.ok || created.data.status !== "completed") throw new Error("Person fixture failed");
    const person = recordInvariant(created.data.refs[0]);
    const deal = await f.create(
      "deal",
      "Deal",
      [],
      [
        {
          relationId: f.id("deal.contacts"),
          direction: "outgoing",
          record: person,
        },
      ],
    );
    const organization = await f.create(
      "organization",
      "Organization",
      [],
      [{ relationId: f.id("contact.organizations"), direction: "incoming", record: person }],
    );
    const task = await f.create(
      "task",
      "Task",
      [],
      [{ relationId: f.id("task.contacts"), direction: "outgoing", record: person }],
    );
    const account = await f.run(() =>
      prisma.connectedAccount.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          provider: "mail",
          status: "ok",
          unipileAccountId: randomUUID(),
          shared: true,
          foldersSyncedAt: new Date(),
          selectedFolderIds: ["INBOX"],
        },
      }),
    );
    const social = await f.run(() =>
      prisma.connectedAccount.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          provider: "linkedin",
          status: "ok",
          unipileAccountId: randomUUID(),
          shared: true,
        },
      }),
    );
    const thread = await f.run(() =>
      prisma.messagingThread.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          provider: "mail",
          unipileThreadId: randomUUID(),
          lastMessageAt: new Date(),
          participants: {
            create: {
              companyId: f.company.id,
              provider: "mail",
              providerUserId: "activity@example.test",
              identifier: "ACTIVITY@example.test",
              identityLookupValue: "activity@example.test",
            },
          },
        },
      }),
    );
    const sender = {
      attendeeId: "activity",
      identifier: "activity@example.test",
      displayName: "Provider name",
      contact: { id: "cached-secret" },
    };
    const message = await f.run(() =>
      prisma.messagingMessage.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          messagingThreadId: thread.id,
          provider: "mail",
          unipileMessageId: randomUUID(),
          direction: "inbound",
          origin: "unipile",
          sender,
          recipients: { to: [], cc: [], bcc: [sender] },
          folderIds: ["INBOX"],
          bodyText: "Accessible activity",
          sentAt: new Date(),
        },
      }),
    );
    const calendar = await f.run(() =>
      prisma.calendar.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          unipileCalendarId: randomUUID(),
          name: "Calendar",
        },
      }),
    );
    const meeting = await f.run(() =>
      prisma.calendarEvent.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          calendarId: calendar.id,
          unipileEventId: randomUUID(),
          title: "Meeting",
          startsAt: new Date(),
          endsAt: new Date(Date.now() + 3600000),
          attendeeEmails: ["activity@example.test"],
          attendees: [
            {
              email: "activity@example.test",
              displayName: "Activity person",
              responseStatus: "yes",
            },
          ],
        },
      }),
    );
    const socialActivity = await f.run(() =>
      prisma.accountActivity.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: social.id,
          identifier: "opaque-person",
          kind: "linkedin_connection_accepted",
          occurredAt: new Date(),
          payload: { fullName: "Activity person" },
        },
      }),
    );
    await f.run(() =>
      runInTransaction(async () => {
        for (const ref of [deal, organization, task])
          await f.repo.setGrants(ref.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await prisma.rolePermission.create({
          data: {
            companyId: f.company.id,
            roleId: f.memberRole.id,
            resource: "inboxMessages",
            action: "readOwn",
          },
        });
      }),
    );
    const request: Partial<RecordActivitiesInput> = {
      scope: { records: [deal], typeIds: [] },
      kinds: ["message", "activity", "calendar_event"],
    };
    expect(await f.timeline(request, f.member)).toMatchObject({
      ok: true,
      data: { items: [] },
    });
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(person.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const visible = await f.timeline(request, f.member);
    if (!visible.ok) throw new Error(JSON.stringify(visible.error));
    expect(visible.data.items.map((entry) => entry.id).sort()).toEqual(
      [message.id, meeting.id, socialActivity.id].sort(),
    );
    const messageEntry = visible.data.items.find((entry) => entry.kind === "message");
    expect(messageEntry).toMatchObject({
      message: {
        sender: { records: [{ ref: person, title: "Activity person" }] },
        recipients: { bcc: [] },
      },
    });
    expect(JSON.stringify(visible.data)).not.toContain("cached-secret");
    const ids = async (ref: RecordRef) => {
      const result = await f.timeline({ ...request, scope: { records: [ref], typeIds: [] } }, f.member);
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data.items.map((entry) => entry.id).sort();
    };
    expect(await ids(organization)).toEqual([message.id, meeting.id, socialActivity.id].sort());
    expect(await ids(task)).toEqual([]);
    const filtered = async (filters: NonNullable<RecordActivitiesInput["filters"]>) => {
      const result = await f.timeline({ ...request, filters }, f.member);
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data.items.map((entry) => entry.id).sort();
    };
    expect(
      await filtered([
        {
          kind: "record",
          typeId: deal.typeId,
          operator: "in",
          recordIds: [deal.recordId],
        },
        {
          kind: "record",
          typeId: person.typeId,
          operator: "hasSome",
          recordIds: [],
        },
        { kind: "account", operator: "in", values: [account.id] },
        { kind: "source", operator: "notIn", values: ["calendar_event"] },
      ]),
    ).toEqual([message.id]);
    expect(await filtered([{ kind: "provider", operator: "notIn", values: ["mail"] }])).toEqual([socialActivity.id]);
    expect(await filtered([{ kind: "thread", operator: "notIn", values: [thread.id] }])).toEqual(
      [meeting.id, socialActivity.id].sort(),
    );
    expect(await filtered([{ kind: "thread", operator: "in", values: [thread.id] }])).toEqual([message.id]);
    expect(
      await filtered([
        {
          kind: "record",
          typeId: deal.typeId,
          operator: "notIn",
          recordIds: [deal.recordId],
        },
      ]),
    ).toEqual([]);
    expect(
      await filtered([
        {
          kind: "record",
          typeId: deal.typeId,
          operator: "hasNone",
          recordIds: [],
        },
      ]),
    ).toEqual([]);
    const unrelated = await f.create("deal", "Unrelated deal");
    expect(
      await filtered([
        {
          kind: "record",
          typeId: deal.typeId,
          operator: "in",
          recordIds: [unrelated.recordId],
        },
      ]),
    ).toEqual([]);
    expect(
      await f.timeline(
        {
          ...request,
          filters: [
            {
              kind: "record",
              typeId: randomUUID(),
              operator: "hasNone",
              recordIds: [],
            },
          ],
        },
        f.member,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.timeline(
        {
          ...request,
          filters: [
            {
              kind: "record",
              typeId: deal.typeId,
              operator: "notIn",
              recordIds: [randomUUID()],
            },
          ],
        },
        f.member,
      ),
    ).toMatchObject({ ok: false });
    await f.run(() =>
      runInTransaction(async () => {
        await prisma.connectedAccount.updateMany({
          where: {
            companyId: f.company.id,
            id: { in: [account.id, social.id] },
          },
          data: { shared: false },
        });
        await prisma.messagingThread.update({
          where: { companyId: f.company.id, id: thread.id },
          data: { sharedToCrm: true },
        });
      }),
    );
    const sharedThread = await f.timeline(request, f.member);
    expect(sharedThread).toMatchObject({
      ok: true,
      data: { items: [{ kind: "message", id: message.id }] },
    });
    await f.run(() =>
      prisma.messagingMessage.update({
        where: { companyId: f.company.id, id: message.id },
        data: { folderIds: ["PRIVATE"] },
      }),
    );
    expect(await f.timeline(request, f.member)).toMatchObject({
      ok: true,
      data: { items: [] },
    });
    const unmatchedThread = await f.run(() =>
      prisma.messagingThread.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          provider: "mail",
          unipileThreadId: randomUUID(),
          lastMessageAt: new Date(),
        },
      }),
    );
    const unmatchedMessage = await f.run(() =>
      prisma.messagingMessage.create({
        data: {
          companyId: f.company.id,
          connectedAccountId: account.id,
          messagingThreadId: unmatchedThread.id,
          provider: "mail",
          unipileMessageId: randomUUID(),
          direction: "inbound",
          origin: "unipile",
          sender: {
            attendeeId: "unknown",
            identifier: "unmatched@example.test",
            displayName: "Unmatched",
          },
          recipients: { to: [], cc: [], bcc: [] },
          folderIds: ["INBOX"],
          bodyText: "Unmatched activity",
          sentAt: new Date(),
        },
      }),
    );
    const unscoped = {
      scope: { records: [], typeIds: [] },
      kinds: ["message" as const],
    };
    expect(await f.timeline(unscoped, f.member)).toMatchObject({
      ok: true,
      data: { items: [] },
    });
    await f.run(() =>
      prisma.connectedAccount.update({
        where: { companyId: f.company.id, id: account.id },
        data: { shared: true },
      }),
    );
    expect(await f.timeline(unscoped, f.member)).toMatchObject({
      ok: true,
      data: { items: [{ id: unmatchedMessage.id }] },
    });
    expect(
      await f.timeline(
        {
          ...unscoped,
          filters: [
            {
              kind: "record",
              typeId: person.typeId,
              operator: "hasSome",
              recordIds: [],
            },
          ],
        },
        f.member,
      ),
    ).toMatchObject({ ok: true, data: { items: [] } });
    expect(
      await f.timeline(
        {
          ...unscoped,
          filters: [
            {
              kind: "record",
              typeId: person.typeId,
              operator: "hasNone",
              recordIds: [],
            },
          ],
        },
        f.member,
      ),
    ).toMatchObject({
      ok: true,
      data: { items: [{ id: unmatchedMessage.id }] },
    });
    const current = await f.run(() => f.repo.getModel());
    const changed = structuredClone(current);
    const relationship = recordInvariant(
      changed.relationships.find((relationship) => relationship.id === f.id("deal.contacts")),
    );
    relationship.messagesOnSource = false;
    await f.run(() =>
      runInTransaction(() => f.repo.saveModel({ ...changed, revision: current.revision + 1 }, f.admin.id)),
    );
    expect(await f.timeline(request)).toMatchObject({
      ok: true,
      data: { items: [] },
    });
  });

  it("keeps system audit history in unfiltered timelines without exposing restricted CRM or messaging payloads", async () => {
    const f = await fixture();
    const created = await f.mutation({
      action: "create",
      typeId: f.id("contact"),
      fields: [
        {
          fieldId: f.id("contact.firstName"),
          value: textValue("Private person"),
        },
      ],
    });
    if (!created.ok || created.data.status !== "completed") throw new Error("Private person fixture failed");
    const person = recordInvariant(created.data.refs[0]);
    const systemEvent = await f.run(() =>
      prisma.eventLog.create({
        data: {
          companyId: f.company.id,
          actorId: f.admin.id,
          subjectId: f.company.id,
          subjectKind: "webhook",
          kind: "webhook.updated",
          payload: {
            changes: {
              name: { previous: "Before", current: "After" },
              secret: {
                previous: "suppressed-secret",
                current: "suppressed-new-secret",
              },
              headers: {
                previous: {},
                current: { Authorization: "suppressed-token" },
              },
            },
          },
        },
      }),
    );
    const exportEvent = await f.run(() =>
      prisma.eventLog.create({
        data: {
          companyId: f.company.id,
          actorId: f.admin.id,
          subjectId: f.company.id,
          subjectKind: "records",
          kind: "records.exported",
          payload: { rowCount: 100, recordIds: [person.recordId] },
        },
      }),
    );
    await f.run(() =>
      prisma.eventLog.create({
        data: {
          companyId: f.company.id,
          actorId: f.admin.id,
          subjectId: randomUUID(),
          subjectKind: "messaging",
          kind: "messaging.email.received",
          payload: { bodyText: "suppressed-message-content" },
        },
      }),
    );
    const input: Partial<RecordActivitiesInput> = {
      scope: { typeIds: [], records: [] },
      kinds: ["audit"],
    };
    expect(await f.timeline(input, f.member)).toMatchObject({
      ok: true,
      data: { items: [] },
    });
    await f.run(() =>
      prisma.rolePermission.create({
        data: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "activityLog",
          action: "readAll",
        },
      }),
    );
    const history = await f.timeline(input, f.member);
    if (!history.ok) throw new Error(JSON.stringify(history.error));
    expect(history.data.items.map((entry) => entry.id).sort()).toEqual([systemEvent.id, exportEvent.id].sort());
    expect(history.data.items.find((entry) => entry.id === systemEvent.id)).toMatchObject({
      changes: [{ field: "name", previous: "Before", current: "After" }],
    });
    expect(history.data.items.find((entry) => entry.id === exportEvent.id)).toMatchObject({ changes: [] });
    expect(JSON.stringify(history)).not.toContain("suppressed");
    expect(JSON.stringify(history)).not.toContain(person.recordId);
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(person.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    const excluded = await f.timeline(
      {
        ...input,
        filters: [
          {
            kind: "record",
            typeId: person.typeId,
            operator: "hasNone",
            recordIds: [],
          },
        ],
      },
      f.member,
    );
    expect(excluded).toMatchObject({ ok: true });
    if (excluded.ok)
      expect(excluded.data.items.map((entry) => entry.id).sort()).toEqual([systemEvent.id, exportEvent.id].sort());

    expect(await f.timeline({ ...input, scope: { typeIds: [person.typeId], records: [] } }, f.member)).toMatchObject({
      ok: true,
      data: { items: [] },
    });
    await f.run(() =>
      prisma.rolePermission.deleteMany({
        where: {
          companyId: f.company.id,
          roleId: f.memberRole.id,
          resource: "activityLog",
        },
      }),
    );
    expect(await f.timeline(input, f.member)).toMatchObject({
      ok: true,
      data: { items: [] },
    });
  });

  it("stages source changes and calculations, resumes from a saved cursor, and publishes atomically", async () => {
    const f = await fixture();
    const service = await f.create("service", "Service", [["service.amount", decimal("10")]]);
    const deal = await f.create("deal", "Deal");
    await f.create(
      "lineItem",
      "Line",
      [["lineItem.quantity", decimal("2", null)]],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: service,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    const operationId = randomUUID();
    const request = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      mutation: {
        action: "update",
        ref: service,
        expectedVersion: (await f.readRecord(service)).version,
        fields: [{ fieldId: f.id("service.amount"), value: decimal("12") }],
      },
    };
    await f.run(() =>
      runInTransaction(() =>
        f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: 1,
          request,
        }),
      ),
    );
    expect(await f.update(service, [["service.amount", decimal("13")]])).toMatchObject({ ok: false });
    const operationEvents = () =>
      f.run(() =>
        prisma.eventLog.findMany({
          where: { companyId: f.company.id, causeId: request.idempotencyKey },
        }),
      );
    for (let step = 0; step < 40; step++) {
      const operation = await f.run(() => f.repo.getOperation(operationId));
      if ((operation?.cursor as { phase?: string })?.phase === "publish") break;
      expect(await f.run(() => f.worker().advance(operationId))).toEqual({
        done: false,
      });
      expect(await f.value(service, "service.amount")).toEqual({
        state: "value",
        value: decimal("10"),
      });
      expect(await f.value(deal, "deal.totalValue")).toEqual({
        state: "value",
        value: decimal("20"),
      });
      expect(await operationEvents()).toEqual([]);
    }
    const originalCleanup = f.repo.clearOperationLock.bind(f.repo);
    const interruptedCleanup = vi.spyOn(f.repo, "clearOperationLock").mockImplementationOnce(async (id) => {
      await originalCleanup(id);
      throw new Error("Publication interrupted after shadow cleanup");
    });
    try {
      await expect(f.run(() => f.worker().advance(operationId))).rejects.toThrow(
        "Publication interrupted after shadow cleanup",
      );
    } finally {
      interruptedCleanup.mockRestore();
    }
    expect(await f.value(service, "service.amount")).toEqual({
      state: "value",
      value: decimal("10"),
    });
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("20"),
    });
    expect(await operationEvents()).toEqual([]);
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBe(operationId);
    expect(
      await f.run(() =>
        prisma.recordStageRow.count({
          where: { companyId: f.company.id, operationId },
        }),
      ),
    ).toBeGreaterThan(0);
    expect(await f.run(() => f.worker().advance(operationId))).toEqual({
      done: true,
    });
    expect(await f.value(service, "service.amount")).toEqual({
      state: "value",
      value: decimal("12"),
    });
    expect(await f.value(deal, "deal.totalValue")).toEqual({
      state: "value",
      value: decimal("24"),
    });
    const events = await operationEvents();
    expect(events).toHaveLength(3);
    const history = RecordEventPayloadSchema.parse(
      recordInvariant(events.find((event) => event.subjectId === deal.recordId)).payload,
    );
    expect(history.cause).toEqual({ kind: "mutation", operationId });
    expect(history.afterVersion).toBe((await f.readRecord(deal)).version);
    expect(history.fields.find((field) => field.fieldId === f.id("deal.totalValue"))).toMatchObject({
      before: { value: { state: "value", value: decimal("20") } },
      after: { value: { state: "value", value: decimal("24") } },
    });
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
    expect(
      await f.run(() =>
        prisma.recordStageRow.count({
          where: { companyId: f.company.id, operationId },
        }),
      ),
    ).toBe(0);
    expect(await f.run(() => f.worker().advance(operationId))).toEqual({
      done: true,
    });
    expect(await operationEvents()).toEqual(events);
    expect(await f.run(() => f.status.invoke({ operationId }))).toMatchObject({
      ok: true,
      data: { state: "completed" },
    });
  });

  it("completes a replayed background configuration once with idempotent progress and a total", async () => {
    const stage = async (concurrentReplays: number) => {
      const f = await fixture();
      const typeId = f.id("service");
      const recordIds = Array.from({ length: 501 }, () => randomUUID());
      await f.run(() =>
        runInTransaction(async () => {
          await prisma.crmRecord.createMany({
            data: recordIds.map((id) => ({ id, companyId: f.company.id, typeId })),
          });
          await prisma.recordValue.createMany({
            data: recordIds.map((recordId, index) => ({
              companyId: f.company.id,
              typeId,
              recordId,
              fieldId: f.id("service.name"),
              state: "value",
              textValue: `Service ${index}`,
              schemaRevision: 1,
            })),
          });
        }),
      );
      const accepted = await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putField",
              field: {
                id: "$label",
                typeId,
                label: "Replay label",
                valueType: "text",
                required: false,
                archived: false,
                options: [],
                position: 99,
                behavior: { kind: "formula", expression: { kind: "literal", value: textValue("replayed") } },
              },
            },
          ],
        }),
      );
      if (!accepted.ok || accepted.data.status !== "pending") throw new Error("Configuration was not staged");
      const operationId = accepted.data.operationId;
      expect(await f.run(() => f.status.invoke({ operationId }))).toMatchObject({
        ok: true,
        data: { state: "pending", retryAfterMs: 5000 },
      });
      let done = false;
      let processed = 0;
      for (let step = 0; step < 200 && !done; step++) {
        const results = await Promise.all(
          Array.from({ length: concurrentReplays }, () => f.run(() => f.worker().advance(operationId))),
        );
        done = results.some((result) => result.done);
        const operation = recordInvariant(await f.run(() => f.repo.getOperation(operationId)));
        expect(operation.processed).toBeGreaterThanOrEqual(processed);
        if (operation.processed > 0) expect(operation.total).toBeGreaterThanOrEqual(operation.processed);
        processed = operation.processed;
      }
      expect(done).toBe(true);
      const status = await f.run(() => f.status.invoke({ operationId }));
      if (!status.ok) throw new Error("Operation status failed");
      expect(status.data.state).toBe("completed");
      expect(status.data.retryAfterMs).toBeNull();
      expect(status.data.total).toBe(status.data.processed);
      const field = recordInvariant(
        (await f.run(() => f.repo.getModel())).fields.find((entry) => entry.label === "Replay label"),
      );
      const values = await f.run(() =>
        prisma.recordValue.findMany({ where: { companyId: f.company.id, typeId, fieldId: field.id } }),
      );
      expect(values).toHaveLength(recordIds.length);
      expect(values.every((value) => value.textValue === "replayed")).toBe(true);
      return status.data.processed;
    };
    const sequential = await stage(1);
    expect(sequential).toBeGreaterThan(0);
    expect(await stage(3)).toBe(sequential);
  }, 180000);

  it("retains recoverable staging and its write pause until an operation becomes terminal", async () => {
    const f = await fixture();
    const service = await f.create("service", "Recoverable source");
    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: 1,
          request: {
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            mutation: {
              action: "update",
              ref: service,
              expectedVersion: 1,
              fields: [
                {
                  fieldId: f.id("service.name"),
                  value: textValue("Unpublished source"),
                },
              ],
            },
          },
        }),
      ),
    );
    await f.run(() => f.worker().advance(operationId));
    const staged = await f.run(() => f.repo.getStageRows(operationId, "record"));
    expect(staged.length).toBeGreaterThan(0);
    await expect(f.run(() => runInTransaction(() => f.repo.clearOperationLock(operationId)))).rejects.toThrow(
      CustomErrorCode.recordVersionChanged,
    );
    expect(await f.run(() => f.repo.getStageRows(operationId, "record"))).toEqual(staged);
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBe(operationId);
    await f.run(() => f.worker().fail(operationId, CustomErrorCode.recordOperationFailed));
    expect(await f.run(() => f.repo.getOperation(operationId))).toMatchObject({
      state: "failed",
      errorCode: CustomErrorCode.recordOperationFailed,
    });
    expect(await f.run(() => f.cancel.invoke({ operationId }))).toMatchObject({ ok: false });
    expect(await f.run(() => f.status.invoke({ operationId }))).toMatchObject({
      ok: true,
      data: { state: "failed", errorCode: CustomErrorCode.recordOperationFailed },
    });
    expect(
      await f.run(() =>
        prisma.recordStageRow.count({
          where: { companyId: f.company.id, operationId },
        }),
      ),
    ).toBe(0);
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
    expect(await f.value(service, "service.name")).toEqual({
      state: "value",
      value: textValue("Recoverable source"),
    });
  });

  it("cleans a failed background operation's shadow rows without touching another workspace's colliding operation ID", async () => {
    const f = await fixture();
    const other = await fixture();
    const operationId = randomUUID();
    for (const workspace of [f, other]) {
      const service = await workspace.create("service", "Isolated source");
      await workspace.run(() =>
        runInTransaction(() =>
          workspace.repo.createOperation({
            id: operationId,
            userId: workspace.admin.id,
            kind: "mutation",
            expectedRevision: 1,
            request: {
              expectedRevision: 1,
              idempotencyKey: randomUUID(),
              mutation: {
                action: "update",
                ref: service,
                expectedVersion: 1,
                fields: [
                  {
                    fieldId: workspace.id("service.name"),
                    value: textValue("Unpublished"),
                  },
                ],
              },
            },
          }),
        ),
      );
      await workspace.run(() => workspace.worker().advance(operationId));
    }
    await f.repo.failOperationUnscoped({
      companyId: f.company.id,
      userId: other.admin.id,
      operationId,
    });
    expect(await f.run(() => f.repo.getOperation(operationId))).toMatchObject({
      state: "staging",
    });
    await f.repo.failOperationUnscoped({
      companyId: f.company.id,
      userId: f.admin.id,
      operationId,
    });
    expect(await f.run(() => f.repo.getOperation(operationId))).toMatchObject({
      state: "failed",
      errorCode: CustomErrorCode.recordOperationFailed,
    });
    expect(
      await f.run(() =>
        prisma.recordStageRow.count({
          where: { companyId: f.company.id, operationId },
        }),
      ),
    ).toBe(0);
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
    expect(await other.run(() => other.repo.getOperation(operationId))).toMatchObject({ state: "staging" });
    expect((await other.run(() => other.repo.getStageRows(operationId, "record"))).length).toBeGreaterThan(0);
    expect((await other.run(() => other.repo.getState()))?.activeOperationId).toBe(operationId);
  });

  it("cancels a staged mutation without changing live data or accepting cross-workspace operation IDs", async () => {
    const f = await fixture();
    const other = await fixture();
    const service = await f.create("service", "Original");
    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: 1,
          request: {
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            mutation: {
              action: "update",
              ref: service,
              expectedVersion: 1,
              fields: [{ fieldId: f.id("service.name"), value: textValue("Changed") }],
            },
          },
        }),
      ),
    );
    await f.run(() => f.worker().advance(operationId));
    expect(await other.run(() => other.cancel.invoke({ operationId }))).toMatchObject({ ok: false });
    expect(await f.run(() => f.cancel.invoke({ operationId }))).toMatchObject({
      ok: true,
    });
    expect(await f.run(() => f.worker().advance(operationId))).toEqual({
      done: true,
    });
    expect(await f.value(service, "service.name")).toEqual({
      state: "value",
      value: textValue("Original"),
    });
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
  });
  it("stores generic widget measures with exact totals, retries and optimistic versions", async () => {
    const f = await fixture();
    await f.create("service", "First price", [["service.amount", decimal("123456789012345.125")]]);
    await f.create("service", "Equal price", [["service.amount", decimal("123456789012345.125")]]);
    const input = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      name: "Service prices",
      measure: RecordMeasureSchema.parse({
        source: { typeId: f.id("service") },
        aggregation: "sum",
        valueFieldId: f.id("service.amount"),
        groupBy: null,
      }),
      displayOptions: { displayType: DisplayType.verticalBarChart },
      isTemplate: false,
    };
    const created = await f.run(() => f.writeWidget.invoke(input));
    expect(created).toMatchObject({
      ok: true,
      data: {
        version: 1,
        status: "ready",
        data: {
          groups: [
            {
              count: 2,
              result: { state: "value", value: decimal("246913578024690.25") },
            },
          ],
        },
      },
    });
    if (!created.ok) throw new Error("Widget creation failed");
    const repeated = await f.run(() => f.writeWidget.invoke(input));
    expect(repeated).toMatchObject({
      ok: true,
      data: { id: created.data.id, version: 1 },
    });
    expect(await f.run(() => prisma.widget.count({ where: { companyId: f.company.id, name: input.name } }))).toBe(1);
    expect(await f.run(() => f.writeWidget.invoke({ ...input, name: "Different retry" }))).toMatchObject({
      ok: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({
            params: expect.objectContaining({ kind: "conflict" }),
          }),
        ]),
      },
    });
    const update = {
      ...input,
      id: created.data.id,
      expectedVersion: 1,
      idempotencyKey: randomUUID(),
      name: "Renamed widget",
    };
    expect(await f.run(() => f.writeWidget.invoke(update))).toMatchObject({
      ok: true,
      data: { id: created.data.id, version: 2 },
    });
    expect(await f.run(() => f.writeWidget.invoke({ ...update, idempotencyKey: randomUUID() }))).toMatchObject({
      ok: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({
            params: expect.objectContaining({ kind: "conflict" }),
          }),
        ]),
      },
    });
    const other = await fixture();
    expect(await other.run(() => other.writeWidget.invoke({ ...update, idempotencyKey: randomUUID() }))).toMatchObject({
      ok: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({
            params: expect.objectContaining({ kind: "not_found" }),
          }),
        ]),
      },
    });
    expect(await other.run(() => other.writeWidget.invoke({ ...input, idempotencyKey: randomUUID() }))).toMatchObject({
      ok: false,
    });
  });

  it("merges partial widget updates in the interactors and keeps each saved widget's kind", async () => {
    const f = await fixture();
    const save = new SaveWidgetInteractor(
      new PrismaWidgetRepo(),
      f.writeWidget,
      f.writeActivityWidget,
      { invoke: vi.fn() } as never,
      { invoke: vi.fn() } as never,
    );
    const measure = RecordMeasureSchema.parse({
      source: { typeId: f.id("service") },
      aggregation: "count",
      valueFieldId: null,
      groupBy: null,
    });
    const chart = await f.run(() =>
      save.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        name: "Service count",
        measure,
        displayOptions: { displayType: DisplayType.verticalBarChart },
      }),
    );
    expect(chart).toMatchObject({ ok: true, data: { kind: "chart", isTemplate: false, version: 1 } });
    if (!chart.ok) throw new Error("Chart creation failed");
    const renamed = await f.run(() =>
      save.invoke({
        id: chart.data.id,
        expectedVersion: 1,
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        name: "Renamed count",
      }),
    );
    expect(renamed).toMatchObject({
      ok: true,
      data: {
        kind: "chart",
        name: "Renamed count",
        version: 2,
        measure,
        displayOptions: { displayType: DisplayType.verticalBarChart },
        isTemplate: false,
      },
    });
    const kindChange = await f.run(() =>
      save.invoke({
        id: chart.data.id,
        kind: "activityTimeline",
        expectedVersion: 2,
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        name: "Timeline",
      }),
    );
    expect(kindChange).toMatchObject({ ok: false });
    if (kindChange.ok) throw new Error("A kind change must fail");
    expect(kindChange.error.issues[0]).toMatchObject({ path: ["kind"] });
    expect(
      await f.run(() => save.invoke({ expectedRevision: 1, idempotencyKey: randomUUID(), name: "Missing measure" })),
    ).toMatchObject({ ok: false });
    const activityQuery = RecordActivityQuerySchema.parse({ scope: { typeIds: [f.id("service")], records: [] } });
    const timeline = await f.run(() =>
      save.invoke({
        kind: "activityTimeline",
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        name: "Service history",
        activityQuery,
      }),
    );
    expect(timeline).toMatchObject({
      ok: true,
      data: { kind: "activityTimeline", displayOptions: { showFilters: true }, isTemplate: false },
    });
    if (!timeline.ok) throw new Error("Timeline creation failed");
    expect(
      await f.run(() =>
        save.invoke({
          id: timeline.data.id,
          expectedVersion: 1,
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          displayOptions: { showFilters: false },
        }),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        kind: "activityTimeline",
        name: "Service history",
        activityQuery,
        displayOptions: { showFilters: false },
      },
    });
  });

  it("versions saved widget positions, returns authoritative layouts and isolates owners and workspaces", async () => {
    const f = await fixture();
    const other = await fixture();
    const input = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      name: "Versioned positions",
      measure: RecordMeasureSchema.parse({
        source: { typeId: f.id("service") },
        aggregation: "count",
        valueFieldId: null,
        groupBy: null,
      }),
      displayOptions: { displayType: DisplayType.verticalBarChart },
      isTemplate: false,
    };
    const created = await f.run(() => f.writeWidget.invoke(input));
    const foreign = await other.run(() =>
      other.writeWidget.invoke({
        ...input,
        measure: RecordMeasureSchema.parse({
          source: { typeId: other.id("service") },
          aggregation: "count",
          valueFieldId: null,
          groupBy: null,
        }),
      }),
    );
    if (!created.ok || !foreign.ok) throw new Error("Expected valid owned widgets");
    const member = await f.run(() =>
      prisma.widget.create({
        data: {
          companyId: f.company.id,
          userId: f.member.id,
          name: "Another owner's positions",
          kind: "chart",
          measure: input.measure as Prisma.InputJsonValue,
          displayOptions: input.displayOptions,
        },
      }),
    );
    const untouchedId = randomUUID();
    const untouchedPosition = { i: untouchedId, x: 4, y: 1, w: 3, h: 2 };
    await f.run(() =>
      prisma.widget.create({
        data: {
          id: untouchedId,
          companyId: f.company.id,
          userId: f.admin.id,
          name: "Unchanged owned widget",
          kind: "chart",
          measure: input.measure as Prisma.InputJsonValue,
          displayOptions: input.displayOptions,
          layout: { lg: untouchedPosition },
        },
      }),
    );
    const position = { i: created.data.id, x: 0, y: 0, w: 3, h: 2 };
    const layouts = { xs: [], sm: [], md: [], lg: [position, untouchedPosition] };
    const versions = { [created.data.id]: 1, [untouchedId]: 1 };
    const writer = new UpdateWidgetLayoutsInteractor(new PrismaWidgetRepo());
    const failure = (result: { ok: boolean; error?: unknown }) => (result.ok ? null : JSON.stringify(result.error));
    for (const id of [foreign.data.id, member.id]) {
      const rejected = await f.run(() =>
        writer.invoke({
          layouts: { ...layouts, lg: [...layouts.lg, { ...position, i: id, x: 8 }] },
          expectedVersions: { ...versions, [id]: 1 },
        }),
      );
      expect(failure(rejected)).toContain(CustomErrorCode.widgetLayoutChanged);
    }
    expect(await f.run(() => writer.invoke({ layouts, expectedVersions: versions }))).toEqual({
      ok: true,
      data: [
        { id: created.data.id, version: 2, layout: { xs: undefined, sm: undefined, md: undefined, lg: position } },
      ],
    });
    expect(await f.run(() => f.widgets.findOwnedRecordWidget("chart", created.data.id))).toMatchObject({
      version: 2,
      layout: { lg: position },
    });
    expect(await other.run(() => other.widgets.findOwnedRecordWidget("chart", foreign.data.id))).toMatchObject({
      version: 1,
      layout: foreign.data.layout,
    });
    expect(await f.run(() => f.widgets.findOwnedRecordWidget("chart", untouchedId))).toMatchObject({
      version: 1,
      layout: { lg: untouchedPosition },
    });
    expect(
      await f.run(() => prisma.widget.findUniqueOrThrow({ where: { id: member.id, companyId: f.company.id } })),
    ).toMatchObject({
      version: 1,
      layout: null,
    });
    expect(
      await f.run(() =>
        f.writeWidget.invoke({
          ...input,
          id: created.data.id,
          expectedVersion: 1,
          idempotencyKey: randomUUID(),
          name: "Stale position overwrite",
        }),
      ),
    ).toMatchObject({ ok: false });
    const stale = await f.run(() =>
      writer.invoke({ layouts: { ...layouts, lg: [{ ...position, x: 1 }] }, expectedVersions: versions }),
    );
    expect(failure(stale)).toContain(CustomErrorCode.widgetLayoutChanged);
    const current = { ...versions, [created.data.id]: 2 };
    const overlap = await f.run(() =>
      writer.invoke({ layouts: { ...layouts, lg: [{ ...position, x: 3, y: 1 }] }, expectedVersions: current }),
    );
    expect(failure(overlap)).toContain(CustomErrorCode.widgetLayoutOverlap);
    for (const invalid of [
      { ...position, x: 10 },
      { ...position, w: 0 },
      { ...position, h: 1.5 },
      { ...position, y: -1 },
    ]) {
      expect(
        (await f.run(() => writer.invoke({ layouts: { ...layouts, lg: [invalid] }, expectedVersions: current }))).ok,
      ).toBe(false);
    }
    expect(
      (await f.run(() => writer.invoke({ layouts: { ...layouts, lg: [position] }, expectedVersions: {} }))).ok,
    ).toBe(false);
    expect(await f.run(() => writer.invoke({ layouts, expectedVersions: current }))).toEqual({ ok: true, data: [] });
    expect(
      await f.run(() =>
        writer.invoke({ layouts: { ...layouts, lg: [{ ...position, x: 1 }] }, expectedVersions: current }),
      ),
    ).toMatchObject({
      ok: true,
      data: [{ id: created.data.id, version: 3 }],
    });
  });

  it("lets a widget count records when its measured field is deleted and hides reports after access is revoked", async () => {
    const f = await fixture();
    await f.create("service", "Catalog", [["service.amount", decimal("17.25")]]);
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.id("service"), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const input = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      name: "Visible price",
      measure: RecordMeasureSchema.parse({
        source: { typeId: f.id("service") },
        aggregation: "sum",
        valueFieldId: f.id("service.amount"),
        groupBy: null,
      }),
      displayOptions: { displayType: DisplayType.verticalBarChart },
      isTemplate: false,
    };
    const saved = await f.run(() => f.writeWidget.invoke(input), f.member);
    expect(saved).toMatchObject({ ok: true });
    if (!saved.ok) throw new Error("Widget creation failed");
    const { publishedSummary, ...field } = recordInvariant(
      f.model.fields.find((field) => field.id === f.id("service.amount")),
    );
    expect(publishedSummary).toBe(false);
    const preview = await f.run(() =>
      f.preview.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [{ operation: "delete", target: { kind: "field", id: field.id } }],
      }),
    );
    expect(preview).toMatchObject({
      ok: true,
      data: {
        valid: false,
        deletion: {
          blockers: expect.arrayContaining([expect.objectContaining({ reason: "calculation" })]),
          cleaned: expect.arrayContaining([
            expect.objectContaining({
              consumer: expect.objectContaining({ kind: "widget", id: saved.data.id, label: "Visible price" }),
              effect: "countsRecords",
            }),
          ]),
        },
      },
    });
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putField",
              field: { ...field, label: "Catalog price" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    if (!preview.ok || !preview.data.deletion) throw new Error("Expected a deletion preview");
    expect(preview.data.deletion.blockers.some((blocker) => blocker.reason === "widget")).toBe(false);
    const stored = await f.run(() => f.widgets.findOwnedRecordWidget("chart", saved.data.id), f.member);
    if (!stored) throw new Error("Widget missing");
    expect(await f.run(() => f.widgetReader.read(stored), f.member)).toMatchObject({
      status: "ready",
      data: {
        groups: [{ result: { state: "value", value: decimal("17.25") } }],
      },
    });
    await f.run(() => runInTransaction(() => f.repo.setGrants(f.id("service"), [])));
    expect(await f.run(() => f.widgetReader.read(stored), f.member)).toMatchObject({
      status: "unavailable",
      data: null,
    });
    expect(
      await f.run(
        () =>
          f.writeWidget.invoke({
            ...input,
            expectedRevision: 2,
            idempotencyKey: randomUUID(),
          }),
        f.member,
      ),
    ).toMatchObject({
      ok: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({
            params: expect.objectContaining({ kind: "not_found", error: CustomErrorCode.recordTypeNotFound }),
          }),
        ]),
      },
    });
  });
  it("searches custom and hidden types using stable references and database cursor pagination", async () => {
    const f = await fixture();
    const created = await f.run(() =>
      f.configure.invoke({
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "createType",
            reference: "$projects",
            label: "Project",
            pluralLabel: "Projects",
            description: "",
            icon: "list",
            embedded: false,
            accessPresetId: null,
          },
        ],
      }),
    );
    expect(created).toMatchObject({ ok: true });
    const model = await f.run(() => f.repo.getModel());
    const type = recordInvariant(model.types.find((type) => type.label === "Project"));
    const id = randomUUID();
    await f.run(() =>
      runInTransaction(async () => {
        for (const typeId of [type.id, f.id("service"), f.id("organization")]) {
          await f.repo.create({ typeId, recordId: id }, []);
          const definition = recordInvariant(model.types.find((type) => type.id === typeId));
          await f.repo.setValue(
            { typeId, recordId: id },
            recordInvariant(definition.primaryFieldId),
            { state: "value", value: textValue("Same search title") },
            2,
          );
        }
        await prisma.crmRecord.updateMany({
          where: { companyId: f.company.id, id },
          data: { createdAt: new Date("2026-09-28T10:00:00.123Z") },
        });
      }),
    );
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: {
                ...type,
                navigationVisible: false,
                label: "Engagement",
                pluralLabel: "Engagements",
              },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const refs: RecordRef[] = [];
    let cursor: RecordSearch["cursor"] = null;
    do {
      const result = await f.run(() =>
        f.search.invoke(
          RecordSearchSchema.parse({
            searchTerm: "Same search",
            limit: 1,
            cursor,
          }),
        ),
      );
      if (!result.ok) throw result.error;
      refs.push(...result.data.results.map((item) => item.ref));
      cursor = result.data.nextCursor;
    } while (cursor);
    expect(refs).toHaveLength(3);
    expect(new Set(refs.map((ref) => `${ref.typeId}:${ref.recordId}`)).size).toBe(3);
    const resolved = await f.run(() =>
      f.resolveSearch.invoke({
        refs: [
          { typeId: type.id, recordId: id },
          { typeId: f.id("service"), recordId: id },
        ],
      }),
    );
    expect(resolved).toMatchObject({
      ok: true,
      data: {
        results: [{ typeLabel: "Engagement", typePluralLabel: "Engagements" }, { typeLabel: "Service" }],
      },
    });
    const first = await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "Same search", limit: 1 })));
    if (!first.ok || !first.data.nextCursor) throw new Error("Cursor missing");
    await f.run(() =>
      runInTransaction(async () => f.repo.saveModel({ ...(await f.repo.getModel()), revision: 4 }, f.admin.id)),
    );
    expect(
      await f.run(() =>
        f.search.invoke(
          RecordSearchSchema.parse({
            searchTerm: "Same search",
            cursor: first.data.nextCursor,
          }),
        ),
      ),
    ).toMatchObject({ ok: false });
  });

  it("ranks title matches above newer records that only mention the term, across cursor pages", async () => {
    const f = await fixture();
    const model = await f.run(() => f.repo.getModel());
    const organization = recordInvariant(model.types.find((type) => type.id === f.id("organization")));
    const titled = [
      ["Cursor", "2026-09-28T10:00:01.000Z"],
      ["Cursor Pro", "2026-09-28T10:00:02.000Z"],
      ["Paid cursor plan", "2026-09-28T10:00:03.000Z"],
      ["Plan (cursor)", "2026-09-28T10:00:04.000Z"],
      ["Precursor", "2026-09-28T10:00:05.000Z"],
    ] as const;
    const ids = new Map<string, string>();
    await f.run(() =>
      runInTransaction(async () => {
        for (const [title] of titled) {
          const recordId = randomUUID();
          ids.set(title, recordId);
          await f.repo.create({ typeId: organization.id, recordId }, []);
          await f.repo.setValue(
            { typeId: organization.id, recordId },
            recordInvariant(organization.primaryFieldId),
            { state: "value", value: textValue(title) },
            1,
          );
        }
      }),
    );
    for (const [title, createdAt] of titled) {
      await f.run(() =>
        prisma.crmRecord.updateMany({
          where: { companyId: f.company.id, id: ids.get(title) },
          data: { createdAt: new Date(createdAt) },
        }),
      );
    }
    const expected = ["Cursor", "Cursor Pro", "Plan (cursor)", "Paid cursor plan", "Precursor"].map((title) =>
      ids.get(title),
    );
    const first = await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "cursor", limit: 10 })));
    if (!first.ok) throw first.error;
    expect(first.data.results.map((hit) => hit.ref.recordId)).toEqual(expected);
    const paged: string[] = [];
    let cursor: RecordSearch["cursor"] = null;
    do {
      const result = await f.run(() =>
        f.search.invoke(RecordSearchSchema.parse({ searchTerm: "cursor", limit: 1, cursor })),
      );
      if (!result.ok) throw result.error;
      paged.push(...result.data.results.map((hit) => hit.ref.recordId));
      cursor = result.data.nextCursor;
    } while (cursor);
    expect(paged).toEqual(expected);
    const literal = await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "(cursor", limit: 10 })));
    if (!literal.ok) throw literal.error;
    expect(literal.data.results.map((hit) => hit.ref.recordId)).toEqual([ids.get("Plan (cursor)")]);
  });

  it("applies own/all/none and tenant access again for search and recent references", async () => {
    const f = await fixture();
    const other = await fixture();
    const assigned = await f.create("service", "Accessible needle");
    const unassigned = await f.create("service", "Hidden needle");
    const foreign = await other.create("service", "Foreign needle");
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(assigned.typeId, [{ roleId: f.memberRole.id, actions: ["readOwn"] }]);
        await f.repo.setAssignments(assigned, [f.member.id]);
      }),
    );
    const search = () => f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "needle" })), f.member);
    const own = await search();
    expect(own).toMatchObject({
      ok: true,
      data: { results: [{ ref: assigned }] },
    });
    expect(own.ok && own.data.results).toHaveLength(1);
    const recents = () => f.run(() => f.resolveSearch.invoke({ refs: [assigned, unassigned, foreign] }), f.member);
    expect(await recents()).toMatchObject({
      ok: true,
      data: { results: [{ ref: assigned }] },
    });
    expect(
      await f.run(
        () =>
          f.search.invoke(
            RecordSearchSchema.parse({
              searchTerm: "needle",
              typeIds: [foreign.typeId],
            }),
          ),
        f.member,
      ),
    ).toMatchObject({ ok: true, data: { results: [] } });
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(assigned.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const all = await search();
    expect(all.ok && all.data.results).toHaveLength(2);
    await f.run(() => runInTransaction(() => f.repo.setGrants(assigned.typeId, [])));
    expect(await search()).toMatchObject({ ok: true, data: { results: [] } });
    expect(await recents()).toMatchObject({ ok: true, data: { results: [] } });
  });

  it("excludes restricted calculated fields from search and redacts their recent titles", async () => {
    const f = await fixture();
    const secret = await f.create("service", "confidentialneedle");
    const organization = await f.create("organization", "Public company");
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(organization.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }]);
        await f.repo.setValue(
          organization,
          f.id("organization.name"),
          { state: "value", value: textValue("confidentialneedle") },
          1,
        );
        await f.repo.setValueDependencies(organization, f.id("organization.name"), [secret]);
      }),
    );
    expect(
      await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "confidentialneedle" })), f.member),
    ).toMatchObject({ ok: true, data: { results: [] } });
    const resolved = await f.run(() => f.resolveSearch.invoke({ refs: [organization] }), f.member);
    expect(resolved).toMatchObject({
      ok: true,
      data: {
        results: [{ ref: organization, title: { state: "restricted" } }],
      },
    });
    expect(JSON.stringify(resolved)).not.toContain("confidentialneedle");
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(secret.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const readable = await f.run(
      () => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "confidentialneedle" })),
      f.member,
    );
    expect(readable.ok && readable.data.results).toHaveLength(2);
  });

  it(
    "pages older scalar, collection and identity matches through a large recent-record set within the query deadline",
    { timeout: 60000 },
    async () => {
      const f = await fixture();
      const typeId = f.id("contact");
      const { publishedSummary, ...definition } = recordInvariant(
        f.model.fields.find((field) => field.id === f.id("contact.firstName")),
      );
      expect(publishedSummary).toBe(false);
      const scalarFields = Array.from({ length: 12 }, (_, index) => ({
        ...definition,
        id: randomUUID(),
        label: `Search detail ${index + 1}`,
        required: false,
        position: 1000 + index,
      }));
      const collection = {
        ...scalarFields[0],
        id: randomUUID(),
        label: "Search aliases",
        multiple: true,
        position: 1012,
      };
      expect(
        await f.run(() =>
          f.configure.invoke({
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            operations: [...scalarFields, collection].map((field) => ({
              operation: "putField" as const,
              field,
            })),
          }),
        ),
      ).toMatchObject({ ok: true, data: { status: "completed" } });
      const ids = Array.from({ length: 3003 }, () => randomUUID());
      const primaryFieldId = recordInvariant(
        recordInvariant(f.model.types.find((type) => type.id === typeId)).primaryFieldId,
      );
      const searchTerm = "rare-scale-signal";
      await f.run(() =>
        runInTransaction(
          async () => {
            const tx = recordInvariant(getTransactionClient<typeof prisma>());
            await tx.crmRecord.createMany({
              data: ids.map((id, index) => ({
                companyId: f.company.id,
                typeId,
                id,
                createdAt: new Date(index < 3 ? "2026-09-28T10:00:00Z" : "2026-09-30T10:00:00Z"),
              })),
            });
            for (let offset = 0; offset < ids.length; offset += 300) {
              const values: Prisma.RecordValueCreateManyInput[] = ids
                .slice(offset, offset + 300)
                .flatMap((recordId, index) => {
                  const match = offset + index;
                  const base = {
                    companyId: f.company.id,
                    typeId,
                    recordId,
                    state: "value",
                    schemaRevision: 2,
                  };
                  return [
                    {
                      ...base,
                      fieldId: primaryFieldId,
                      textValue: `Search fixture ${match}`,
                    },
                    ...scalarFields.map((field, fieldIndex) => ({
                      ...base,
                      fieldId: field.id,
                      textValue: match === 0 && fieldIndex < 2 ? searchTerm : `Unrelated detail ${fieldIndex}`,
                    })),
                    {
                      ...base,
                      fieldId: collection.id,
                      textListValue: match < 2 ? [searchTerm, searchTerm] : ["unrelated alias"],
                    },
                  ];
                });
              await tx.recordValue.createMany({ data: values });
            }
            await f.repo.setIdentities({ typeId, recordId: ids[2] }, [
              { provider: "mail", value: `${searchTerm}@example.test` },
            ]);
          },
          { timeout: 30000 },
        ),
      );
      await prisma.$executeRaw`ANALYZE "CrmRecord", "RecordValue", "RecordIdentityLink"`;
      await f.run(() =>
        runInTransaction(
          async () => {
            const tx = recordInvariant(getTransactionClient<typeof prisma>());
            await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
            expect(await tx.$queryRaw<Array<{ statement_timeout: string }>>`SHOW statement_timeout`).toEqual([
              { statement_timeout: "2s" },
            ]);
            const list = await f.query.invoke(
              RecordQuerySchema.parse({
                typeId,
                search: searchTerm,
                fields: [primaryFieldId],
                pageSize: 25,
              }),
            );
            expect(list).toMatchObject({ ok: true, data: { total: 3 } });
            if (!list.ok) throw list.error;
            expect(list.data.records.map((record) => record.ref.recordId)).toEqual(ids.slice(0, 3).sort());
            const refs: RecordRef[] = [];
            let cursor: RecordSearch["cursor"] = null;
            do {
              const result = await f.search.invoke(RecordSearchSchema.parse({ searchTerm, limit: 1, cursor }));
              if (!result.ok) throw result.error;
              refs.push(...result.data.results.map((hit) => hit.ref));
              cursor = result.data.nextCursor;
            } while (cursor);
            expect(refs).toEqual(
              ids
                .slice(0, 3)
                .sort()
                .map((recordId) => ({ typeId, recordId })),
            );
          },
          { readOnly: true, timeout: 30000 },
        ),
      );
    },
  );

  it("searches collection elements literally without joining values or accepting SQL patterns", async () => {
    const f = await fixture();
    const organization = await f.create("organization", "Ordinary title");
    const model = await f.run(() => f.repo.getModel());
    const { publishedSummary, ...definition } = recordInvariant(
      model.fields.find((field) => field.id === f.id("organization.name")),
    );
    expect(publishedSummary).toBe(false);
    const field = {
      ...definition,
      id: randomUUID(),
      label: "Aliases",
      required: false,
      multiple: true,
    };
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putField", field }],
        }),
      ),
    ).toMatchObject({ ok: true });
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setValue(
          organization,
          field.id,
          {
            state: "value",
            value: {
              kind: "textList",
              value: ["first", "second", "literal%_\\suffix"],
            },
          },
          1,
        );
      }),
    );
    for (const searchTerm of ["first,second", "' OR TRUE --", "%_missing"]) {
      expect(await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm })))).toMatchObject({
        ok: true,
        data: { results: [] },
      });
    }
    const match = await f.run(() => f.search.invoke(RecordSearchSchema.parse({ searchTerm: "%_\\" })));
    expect(match).toMatchObject({
      ok: true,
      data: { results: [{ ref: organization }] },
    });
    expect(match.ok && match.data.results).toHaveLength(1);
  });
  it("refreshes nested multi-hop rollups when inner records change, unlink or disappear", async () => {
    const f = await fixture();
    const pipelineId = randomUUID();
    const lineCountId = randomUUID();
    const contactCountId = randomUUID();
    const nested = (
      relationId: string,
      direction: "incoming" | "outgoing",
      expression: CalculationExpression,
      reducer: "sum" | "count",
    ): CalculationExpression => ({
      kind: "related",
      relationId: f.id("deal.organizations"),
      direction: "incoming",
      expression: { kind: "related", relationId, direction, expression, reducer },
      reducer: "sum",
    });
    const base = {
      typeId: f.id("organization"),
      required: false,
      archived: false,
      publishedSummary: false,
      options: [],
      position: 100,
    };
    await f.run(() =>
      runInTransaction(() =>
        f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            fields: [
              ...f.model.fields,
              {
                ...base,
                id: pipelineId,
                label: "Pipeline",
                valueType: "currency",
                format: { currency: "EUR" },
                behavior: {
                  kind: "rollup",
                  expression: nested(
                    f.id("lineItem.deal"),
                    "incoming",
                    { kind: "field", fieldId: f.id("lineItem.amount") },
                    "sum",
                  ),
                },
              },
              {
                ...base,
                id: lineCountId,
                label: "Line count",
                valueType: "number",
                behavior: {
                  kind: "rollup",
                  expression: nested(
                    f.id("lineItem.deal"),
                    "incoming",
                    { kind: "literal", value: { kind: "decimal", value: "1", currency: null } },
                    "count",
                  ),
                },
              },
              {
                ...base,
                id: contactCountId,
                label: "Deal contacts",
                valueType: "number",
                behavior: {
                  kind: "rollup",
                  expression: nested(
                    f.id("deal.contacts"),
                    "outgoing",
                    { kind: "field", fieldId: f.id("contact.firstName") },
                    "count",
                  ),
                },
              },
            ],
          },
          f.admin.id,
        ),
      ),
    );
    const write = async (mutation: RecordMutation) => {
      const result = await f.mutation(mutation, f.admin, randomUUID(), 2);
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, data: { status: "completed" } });
      if (!result.ok || result.data.status !== "completed") throw new Error("Multi-hop fixture write failed");
      return result.data.refs;
    };
    const create = async (
      type: string,
      name: string,
      values: Array<[string, RecordScalar]> = [],
      links: Extract<RecordMutation, { action: "create" }>["links"] = [],
    ) =>
      recordInvariant(
        (
          await write({
            action: "create",
            typeId: f.id(type),
            fields: [
              { fieldId: f.id(`${type}.name`), value: textValue(name) },
              ...values.map(([key, value]) => ({ fieldId: f.id(key), value })),
            ],
            links,
          })
        ).find((ref) => ref.typeId === f.id(type)),
      );
    const totals = async (ref: RecordRef) => {
      const fields = (await f.readRecord(ref)).fields;
      return [pipelineId, lineCountId, contactCountId].map(
        (fieldId) => recordInvariant(fields.find((field) => field.fieldId === fieldId)).result,
      );
    };
    const count = (value: string) => ({ state: "value", value: decimal(value, null) });
    const amount = (value: string) => ({ state: "value", value: decimal(value) });
    const service = await create("service", "Hourly", [["service.amount", decimal("100")]]);
    const organization = await create("organization", "Holding");
    const deal = (name: string) =>
      create(
        "deal",
        name,
        [],
        [{ relationId: f.id("deal.organizations"), direction: "outgoing", record: organization }],
      );
    const line = (target: RecordRef, quantity: string) =>
      create(
        "lineItem",
        "Line",
        [["lineItem.quantity", decimal(quantity, null)]],
        [
          { relationId: f.id("lineItem.deal"), direction: "outgoing", record: target },
          { relationId: f.id("lineItem.service"), direction: "outgoing", record: service },
        ],
      );
    expect(await totals(organization)).toEqual([amount("0"), count("0"), count("0")]);
    const first = await deal("First");
    expect(await totals(organization)).toEqual([amount("0"), count("0"), count("0")]);
    const removed = await line(first, "2");
    expect(await totals(organization)).toEqual([amount("200"), count("1"), count("0")]);
    const kept = await line(first, "1");
    expect(await totals(organization)).toEqual([amount("300"), count("2"), count("0")]);
    await write({
      action: "update",
      ref: kept,
      expectedVersion: (await f.readRecord(kept)).version,
      fields: [{ fieldId: f.id("lineItem.quantity"), value: decimal("4", null) }],
    });
    expect(await totals(organization)).toEqual([amount("600"), count("2"), count("0")]);
    await write({ action: "delete", ref: removed, expectedVersion: (await f.readRecord(removed)).version });
    expect(await totals(organization)).toEqual([amount("400"), count("1"), count("0")]);
    const contact = recordInvariant(
      (
        await write({
          action: "create",
          typeId: f.id("contact"),
          fields: [{ fieldId: f.id("contact.firstName"), value: textValue("Buyer") }],
          links: [{ relationId: f.id("deal.contacts"), direction: "incoming", record: first }],
        })
      ).find((ref) => ref.typeId === f.id("contact")),
    );
    expect(await totals(organization)).toEqual([amount("400"), count("1"), count("1")]);
    await write({ action: "unlink", relationId: f.id("deal.contacts"), source: first, target: contact });
    expect(await totals(organization)).toEqual([amount("400"), count("1"), count("0")]);
    await write({ action: "link", relationId: f.id("deal.contacts"), source: first, target: contact });
    expect(await totals(organization)).toEqual([amount("400"), count("1"), count("1")]);
    await write({ action: "delete", ref: contact, expectedVersion: (await f.readRecord(contact)).version });
    expect(await totals(organization)).toEqual([amount("400"), count("1"), count("0")]);
    const second = await deal("Second");
    await line(second, "3");
    expect(await totals(organization)).toEqual([amount("700"), count("2"), count("0")]);
    await write({ action: "unlink", relationId: f.id("deal.organizations"), source: second, target: organization });
    expect(await totals(organization)).toEqual([amount("400"), count("1"), count("0")]);
    await write({ action: "delete", ref: first, expectedVersion: (await f.readRecord(first)).version });
    expect(await totals(organization)).toEqual([amount("0"), count("0"), count("0")]);
  });
  it("keeps retained snapshot provenance when its relinked source is trashed and restored", async () => {
    const f = await fixture();
    for (const key of ["deal", "lineItem"]) {
      await f.run(() =>
        runInTransaction(() => f.repo.setGrants(f.id(key), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
      );
    }
    const retired = await f.create("service", "Retired private", [["service.amount", decimal("1000")]]);
    const replacement = await f.create("service", "Replacement", [["service.amount", decimal("800")]]);
    const deal = await f.create("deal", "Saved price deal");
    const line = await f.create(
      "lineItem",
      "Saved line",
      [["lineItem.pricingMode", { kind: "select", value: "saved" }]],
      [
        {
          relationId: f.id("lineItem.service"),
          direction: "outgoing",
          record: retired,
        },
        {
          relationId: f.id("lineItem.deal"),
          direction: "outgoing",
          record: deal,
        },
      ],
    );
    expect(
      await f.mutation({
        action: "update",
        ref: line,
        expectedVersion: (await f.readRecord(line)).version,
        fields: [],
        linkChanges: [
          {
            action: "unlink",
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: retired,
          },
          {
            action: "link",
            relationId: f.id("lineItem.service"),
            direction: "outgoing",
            record: replacement,
          },
        ],
      }),
    ).toMatchObject({ ok: true });
    expect(await f.value(line, "lineItem.savedPrice", f.member)).toEqual({
      state: "restricted",
    });
    const dependencies = () =>
      f.run(() =>
        prisma.recordValueDependency.count({
          where: {
            companyId: f.company.id,
            sourceTypeId: retired.typeId,
            sourceId: retired.recordId,
          },
        }),
      );
    const restricted = async () => {
      expect(await dependencies()).toBeGreaterThan(0);
      for (const key of ["lineItem.savedPrice", "lineItem.effectivePrice", "lineItem.amount"]) {
        expect(await f.value(line, key, f.member)).toEqual({
          state: "restricted",
        });
      }
      expect(
        await f.run(
          () =>
            f.query.invoke(
              RecordQuerySchema.parse({
                typeId: line.typeId,
                filters: [
                  {
                    fieldId: f.id("lineItem.savedPrice"),
                    operator: "eq",
                    value: decimal("1000"),
                  },
                ],
              }),
            ),
          f.member,
        ),
      ).toMatchObject({ ok: true, data: { total: 0, records: [] } });
    };
    const deleted = await f.mutation({
      action: "delete",
      ref: retired,
      expectedVersion: (await f.readRecord(retired)).version,
    });
    expect(deleted).toMatchObject({
      ok: true,
      data: { trashBatchId: expect.any(String) },
    });
    await restricted();
    if (!deleted.ok || deleted.data.status !== "completed" || !deleted.data.trashBatchId)
      throw new Error("Trash batch missing");
    const trashBatchId = deleted.data.trashBatchId;
    expect(await f.run(() => getRestoreTrashInteractor().invoke({ batchId: trashBatchId }), f.admin)).toMatchObject({
      ok: true,
    });
    await restricted();
    expect(await f.value(line, "lineItem.savedPrice", f.admin)).toEqual({
      state: "value",
      value: decimal("1000"),
    });
  });
  it("keeps missing and other-currency values for not-equal filters exactly like notIn", async () => {
    const f = await fixture();
    const closedAt = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            fields: [
              ...f.model.fields,
              {
                id: closedAt,
                typeId: f.id("deal"),
                label: "Closed at",
                valueType: "dateTime",
                behavior: { kind: "input" },
                required: false,
                archived: false,
                publishedSummary: false,
                options: [],
                position: 100,
              },
            ],
          },
          f.admin.id,
        ),
      ),
    );
    const select = (key: string): RecordScalar => ({ kind: "select", value: f.id(`deal.stage.${key}`) });
    const write = (type: string, name: string, values: Array<[string, RecordScalar]>) =>
      f.mutation(
        {
          action: "create",
          typeId: f.id(type),
          fields: [
            { fieldId: f.id(`${type}.name`), value: textValue(name) },
            ...values.map(([fieldId, value]) => ({ fieldId, value })),
          ],
        },
        f.admin,
        randomUUID(),
        2,
      );
    for (const [name, values] of [
      ["New", [[f.id("deal.stage"), select("new")]]],
      ["Unstaged", []],
      ["Won", [[f.id("deal.stage"), select("won")]]],
    ] as Array<[string, Array<[string, RecordScalar]>]>)
      expect(await write("deal", name, values)).toMatchObject({ ok: true });
    for (const [name, amount] of [
      ["Ten euros", decimal("10")],
      ["Ten dollars", decimal("10", "USD")],
      ["Twenty euros", decimal("20")],
    ] as Array<[string, RecordScalar]>)
      expect(await write("service", name, [[f.id("service.amount"), amount]])).toMatchObject({ ok: true });
    const names = async (typeId: string, filter: Record<string, unknown>) => {
      const result = await f.run(() =>
        f.query.invoke(RecordQuerySchema.parse({ typeId, filters: [filter], sort: [] })),
      );
      if (!result.ok) throw result.error;
      return result.data.records
        .map(
          (record) =>
            recordInvariant(
              record.fields.find(
                (field) => field.fieldId === f.id(`${typeId === f.id("deal") ? "deal" : "service"}.name`),
              ),
            ).result,
        )
        .map((result) => (result.state === "value" && result.value.kind === "text" ? result.value.value : null))
        .sort();
    };
    const stage = { fieldId: f.id("deal.stage") };
    expect(await names(f.id("deal"), { ...stage, operator: "ne", value: select("new") })).toEqual(["Unstaged", "Won"]);
    expect(await names(f.id("deal"), { ...stage, operator: "notIn", value: null, values: [select("new")] })).toEqual([
      "Unstaged",
      "Won",
    ]);
    const amount = { fieldId: f.id("service.amount") };
    expect(await names(f.id("service"), { ...amount, operator: "ne", value: decimal("10") })).toEqual([
      "Ten dollars",
      "Twenty euros",
    ]);
    expect(
      await names(f.id("service"), { ...amount, operator: "notIn", value: null, values: [decimal("10")] }),
    ).toEqual(["Ten dollars", "Twenty euros"]);
    expect(await names(f.id("service"), { ...amount, operator: "eq", value: decimal("10") })).toEqual(["Ten euros"]);
    const deals = await f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: f.id("deal") })));
    if (!deals.ok) throw deals.error;
    const won = recordInvariant(
      deals.data.records.find((record) =>
        record.fields.some(
          (field) =>
            field.fieldId === f.id("deal.stage") &&
            field.result.state === "value" &&
            field.result.value.kind === "select" &&
            field.result.value.value === f.id("deal.stage.won"),
        ),
      ),
    ).ref;
    await f.run(() =>
      runInTransaction(() =>
        f.repo.setValue(
          won,
          closedAt,
          { state: "value", value: { kind: "dateTime", value: "2026-03-01T10:00:00+02:00" } },
          2,
        ),
      ),
    );
    const instant = { kind: "dateTime" as const, value: "2026-03-01T08:00:00Z" };
    expect(await names(f.id("deal"), { fieldId: closedAt, operator: "ne", value: instant })).toEqual([
      "New",
      "Unstaged",
    ]);
    expect(await names(f.id("deal"), { fieldId: closedAt, operator: "notIn", value: null, values: [instant] })).toEqual(
      ["New", "Unstaged"],
    );
    expect(await names(f.id("deal"), { fieldId: closedAt, operator: "eq", value: instant })).toEqual(["Won"]);
  });
  it("round-trips exports with embedded rows, ordinary tasks and captured values through an update import", async () => {
    const f = await fixture();
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const exportAll = async (type: string) => {
      const exported = await f.run(() =>
        exporter.invoke({ typeId: f.id(type), filters: [], relationships: [], sort: [] }),
      );
      if (!exported.ok) throw exported.error;
      return exported.data;
    };
    const reimport = (document: Awaited<ReturnType<typeof exportAll>>) =>
      f.run(() => importer.invoke({ document, mode: "update", idempotencyKey: randomUUID() }));

    const service = await f.create("service", "Round trip catalog", [["service.amount", decimal("50")]]);
    const deal = await f.create("deal", "Round trip deal");
    const line = await f.create(
      "lineItem",
      "Line",
      [["lineItem.quantity", decimal("2", null)]],
      [
        { relationId: f.id("lineItem.deal"), direction: "outgoing", record: deal },
        { relationId: f.id("lineItem.service"), direction: "outgoing", record: service },
      ],
    );
    expect(await f.update(line, [["lineItem.pricingMode", { kind: "select", value: "saved" }]])).toMatchObject({
      ok: true,
    });
    const deals = await exportAll("deal");
    expect(deals.records.map((row) => row.ref)).toEqual(expect.arrayContaining([deal, line]));
    expect(deals.records.find((row) => row.ref.recordId === line.recordId)?.assignedUserIds).toEqual([]);
    const dealResult = await reimport(deals);
    expect(dealResult, JSON.stringify(dealResult)).toMatchObject({ ok: true, data: { updated: 2, linked: 0 } });
    expect(await f.value(deal, "deal.totalValue")).toEqual({ state: "value", value: decimal("100") });

    const ordinary = await f.create("task", "Ordinary task");
    const taskResult = await reimport(await exportAll("task"));
    expect(taskResult, JSON.stringify(taskResult)).toMatchObject({ ok: true, data: { updated: 1 } });
    expect((await f.run(() => f.repo.getRecordCompanyWide(ordinary)))?.version).toBeGreaterThan(1);

    const captured = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.saveModel(
          {
            ...f.model,
            revision: 2,
            fields: [
              ...f.model.fields,
              {
                id: captured,
                typeId: f.id("organization"),
                label: "Name at creation",
                valueType: "text",
                behavior: {
                  kind: "snapshot",
                  capture: "create",
                  expression: { kind: "field", fieldId: f.id("organization.name") },
                },
                required: false,
                archived: false,
                publishedSummary: false,
                options: [],
                position: 100,
              },
            ],
          },
          f.admin.id,
        ),
      ),
    );
    expect(
      await f.mutation(
        {
          action: "create",
          typeId: f.id("organization"),
          fields: [{ fieldId: f.id("organization.name"), value: textValue("Captured name") }],
        },
        f.admin,
        randomUUID(),
        2,
      ),
    ).toMatchObject({ ok: true });
    const organizations = await exportAll("organization");
    const organization = recordInvariant(organizations.records[0]);
    expect(organization.fields.find((field) => field.fieldId === captured)?.result).toEqual({
      state: "value",
      value: textValue("Captured name"),
    });
    expect(await reimport(organizations)).toMatchObject({ ok: true, data: { updated: 1 } });
    const overwritten = await reimport({
      ...(await exportAll("organization")),
      records: (await exportAll("organization")).records.map((row) => ({
        ...row,
        fields: row.fields.map((field) =>
          field.fieldId === captured
            ? { ...field, result: { state: "value" as const, value: textValue("Forged") } }
            : field,
        ),
      })),
    });
    expect(overwritten).toMatchObject({ ok: false });
    expect((await f.readRecord(organization.ref)).fields.find((field) => field.fieldId === captured)?.result).toEqual({
      state: "value",
      value: textValue("Captured name"),
    });
  });
  it("answers update imports of unreadable records as not found, revealing no stored values", async () => {
    const f = await fixture();
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const exporter = new ExportRecordsInteractor(f.repo, f.policy, getEventService());
    const exportAll = async (type: string) => {
      const exported = await f.run(() =>
        exporter.invoke({ typeId: f.id(type), filters: [], relationships: [], sort: [] }),
      );
      if (!exported.ok) throw exported.error;
      return exported.data;
    };
    const hidden = await f.create("task", "Unassigned task");
    const tasks = await exportAll("task");
    const hiddenRow = recordInvariant(tasks.records.find((row) => row.ref.recordId === hidden.recordId));
    await f.run(() =>
      runInTransaction(async () => {
        await f.repo.setGrants(f.id("task"), [{ roleId: f.memberRole.id, actions: ["readOwn", "update"] }]);
      }),
    );
    const asMember = (document: typeof tasks) =>
      f.run(() => importer.invoke({ document, mode: "update", idempotencyKey: randomUUID() }), f.member);
    const notFound = {
      ok: false,
      error: { issues: [expect.objectContaining({ params: expect.objectContaining({ error: "recordNotFound" }) })] },
    };
    expect(await asMember({ ...tasks, records: [hiddenRow], links: [] })).toMatchObject(notFound);
    expect(
      await asMember({
        ...tasks,
        records: [{ ...hiddenRow, assignedUserIds: [f.member.id] }],
        links: [],
      }),
    ).toMatchObject(notFound);
  });

  it("keeps retained and captured provenance through an export and update-import round trip", async () => {
    const f = await fixture();
    for (const key of ["deal", "lineItem"]) {
      await f.run(() =>
        runInTransaction(() => f.repo.setGrants(f.id(key), [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
      );
    }
    const privateSource = await f.create("service", "Private source", [["service.amount", decimal("700")]]);
    const retained = await f.create("deal", "Retained derived title");
    await f.run(() =>
      runInTransaction(() => f.repo.setValueDependencies(retained, f.id("deal.name"), [privateSource])),
    );
    const priced = await f.create("deal", "Priced deal");
    const line = await f.create(
      "lineItem",
      "Saved line",
      [["lineItem.pricingMode", { kind: "select", value: "saved" }]],
      [
        { relationId: f.id("lineItem.deal"), direction: "outgoing", record: priced },
        { relationId: f.id("lineItem.service"), direction: "outgoing", record: privateSource },
      ],
    );
    expect(await f.value(retained, "deal.name", f.member)).toEqual({ state: "restricted" });
    expect(await f.value(line, "lineItem.savedPrice", f.member)).toEqual({ state: "restricted" });
    const exported = await f.run(() =>
      new ExportRecordsInteractor(f.repo, f.policy, getEventService()).invoke({
        typeId: f.id("deal"),
        filters: [],
        relationships: [],
        sort: [],
      }),
    );
    if (!exported.ok) throw exported.error;
    const imported = await f.run(() =>
      new ImportRecordsInteractor(
        f.repo,
        f.policy,
        new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
      ).invoke({ document: exported.data, mode: "update", idempotencyKey: randomUUID() }),
    );
    expect(imported, JSON.stringify(imported)).toMatchObject({ ok: true, data: { updated: 3 } });
    expect(await f.run(() => f.repo.getValueDependencies(retained, f.id("deal.name")))).toEqual([privateSource]);
    expect(await f.run(() => f.repo.getValueDependencies(line, f.id("lineItem.savedPrice")))).toEqual([privateSource]);
    expect(await f.value(retained, "deal.name", f.member)).toEqual({ state: "restricted" });
    expect(await f.value(line, "lineItem.savedPrice", f.member)).toEqual({ state: "restricted" });
    expect(await f.value(line, "lineItem.savedPrice")).toEqual({ state: "value", value: decimal("700") });
    expect(await f.update(retained, [["deal.name", textValue("Rewritten title")]])).toMatchObject({ ok: true });
    expect(await f.value(retained, "deal.name", f.member)).toEqual({
      state: "value",
      value: textValue("Rewritten title"),
    });
  });
  it("refuses to import a client-chosen ID that carries a deleted record's history", async () => {
    const f = await fixture();
    const original = await f.create("service", "Deleted history source", [["service.amount", decimal("9")]]);
    await f.update(original, [["service.amount", decimal("11")]]);
    const exported = await f.run(() =>
      new ExportRecordsInteractor(f.repo, f.policy, getEventService()).invoke({
        typeId: f.id("service"),
        filters: [],
        relationships: [],
        sort: [],
      }),
    );
    if (!exported.ok) throw exported.error;
    expect(
      await f.mutation({ action: "delete", ref: original, expectedVersion: (await f.readRecord(original)).version }),
    ).toMatchObject({ ok: true });
    const history = () =>
      f.run(() =>
        prisma.eventLog.count({
          where: { companyId: f.company.id, subjectTypeId: original.typeId, subjectId: original.recordId },
        }),
      );
    const before = await history();
    expect(before).toBeGreaterThan(0);
    const importer = new ImportRecordsInteractor(
      f.repo,
      f.policy,
      new RecordWriteService(f.repo, f.policy, new RecordCalculationService(f.repo)),
    );
    const reused = await f.run(() =>
      importer.invoke({ document: exported.data, mode: "create", idempotencyKey: randomUUID() }),
    );
    expect(reused).toMatchObject({
      ok: false,
      error: {
        issues: [
          expect.objectContaining({
            path: ["document", "records", 0, "ref", "recordId"],
            params: expect.objectContaining({ error: CustomErrorCode.recordIdUnavailable, kind: "conflict" }),
          }),
        ],
      },
    });
    expect(JSON.stringify(reused)).not.toContain("Deleted history source");
    expect(await f.run(() => f.repo.getRecordCompanyWide(original))).toBeNull();
    expect(await history()).toBe(before);
    const fresh = randomUUID();
    expect(
      await f.run(() =>
        importer.invoke({
          document: {
            ...exported.data,
            records: exported.data.records.map((row) => ({ ...row, ref: { ...row.ref, recordId: fresh } })),
          },
          mode: "create",
          idempotencyKey: randomUUID(),
        }),
      ),
    ).toMatchObject({ ok: true, data: { created: 1 } });
  });
  it("keeps admitted record deliveries across presentation edits and invalidates them only for trigger changes", async () => {
    const f = await fixture();
    const hook = await f.run(() =>
      getUpsertWebhookInteractor().invoke({
        url: "https://receiver.example.test/stable",
        events: ["record.created"],
        expectedSchemaRevision: 1,
      }),
    );
    if (!hook.ok) throw new Error("Webhook fixture failed");
    const record = await f.create("service", "Stable delivery");
    const event = recordInvariant(
      await f.run(() => prisma.eventLog.findFirst({ where: { companyId: f.company.id, subjectId: record.recordId } })),
    );
    const reader = createTestRecordRecipientReader();
    await new ProcessEventInteractor(
      new PrismaEventLogRepo({ dispatch: () => Promise.resolve() }),
      new WebhookAdmission(
        reader,
        { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
        new PrismaWebhookAdmissionRepo(),
        new PrismaWebhookDeliveryRepo(reader),
      ),
    ).invoke({ companyId: f.company.id, eventId: event.id });
    const delivery = recordInvariant(
      await f.run(() => prisma.webhookDelivery.findFirst({ where: { companyId: f.company.id, eventId: event.id } })),
    );
    const subscription = () =>
      f.run(() => prisma.recordEventSubscription.findFirst({ where: { companyId: f.company.id, id: hook.data.id } }));
    for (const edit of [
      { description: "Renamed receiver" },
      { secret: "rotated-signing-secret" },
      { headers: { "x-receiver-team": "crm" } },
      { events: ["record.created" as const, "messaging.chat.updated" as const] },
    ]) {
      expect(await f.run(() => getUpsertWebhookInteractor().invoke({ id: hook.data.id, ...edit }))).toMatchObject({
        ok: true,
      });
    }
    expect(await subscription()).toMatchObject({ revision: 1, enabled: true });
    const post = vi.fn().mockResolvedValue({ success: true, statusCode: 200, responseMessage: "OK" });
    const deliver = new DeliverWebhookInteractor(
      new PrismaWebhookDeliveryRepo(createTestRecordRecipientReader()),
      reader,
      { post },
      createTestWebhookOwnerGuard(),
    );
    expect(await deliver.invoke({ deliveryId: delivery.id, companyId: f.company.id })).toMatchObject({
      status: "success",
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toMatchObject({
      secret: "rotated-signing-secret",
      headers: { "x-receiver-team": "crm" },
    });
    const repo = new PrismaWebhookDeliveryRepo(reader);
    const resend = new ResendWebhookDeliveryInteractor(
      repo,
      { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
      new ValidateWebhookDeliveryIdsInteractor(repo),
    );
    const resent = await f.run(() => resend.invoke({ id: delivery.id }));
    expect(resent).toMatchObject({ ok: true });
    if (!resent.ok) throw new Error("Resend failed");

    const operationId = randomUUID();
    await f.run(() =>
      runInTransaction(() =>
        f.repo.createOperation({
          id: operationId,
          userId: f.admin.id,
          kind: "mutation",
          expectedRevision: 1,
          request: {
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            mutation: {
              action: "update",
              ref: record,
              expectedVersion: 1,
              fields: [{ fieldId: f.id("service.name"), value: textValue("Paused") }],
            },
          },
        }),
      ),
    );
    expect(await f.run(() => getUpsertWebhookInteractor().invoke({ id: hook.data.id, enabled: false }))).toMatchObject({
      ok: true,
      data: { enabled: false },
    });
    expect(await subscription()).toMatchObject({ revision: 1, enabled: false });
    expect(
      await f.run(() =>
        getUpsertWebhookInteractor().invoke({
          id: hook.data.id,
          recordTrigger: { query: { typeId: f.id("service"), filters: [], relationships: [] }, changedFieldIds: [] },
          expectedSchemaRevision: 1,
        }),
      ),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.cancel.invoke({ operationId }))).toMatchObject({ ok: true });
    expect(await f.run(() => getUpsertWebhookInteractor().invoke({ id: hook.data.id, enabled: true }))).toMatchObject({
      ok: true,
    });
    expect(await subscription()).toMatchObject({ revision: 1, enabled: true });
    expect(
      await f.run(() =>
        getUpsertWebhookInteractor().invoke({
          id: hook.data.id,
          recordTrigger: { query: { typeId: f.id("service"), filters: [], relationships: [] }, changedFieldIds: [] },
          expectedSchemaRevision: 1,
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await subscription()).toMatchObject({ revision: 2 });
    expect(await deliver.invoke({ deliveryId: resent.data, companyId: f.company.id })).toMatchObject({
      status: "failed",
      statusCode: 422,
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(await f.run(() => resend.invoke({ id: delivery.id }))).toMatchObject({ ok: false });
  });
  it("admits record routines by their subscription fields", async () => {
    const f = await fixture();
    await f.run(() =>
      prisma.subscription.create({ data: { companyId: f.company.id, status: "active", plan: "enterprise" } }),
    );
    const created = await f.run(() =>
      getUpsertRoutineInteractor().invoke({
        name: "Price watch",
        prompt: "Inspect this record. Do not change it.",
        triggerKind: "event" as const,
        triggerEvents: ["record.updated" as const],
        recordTrigger: {
          query: { typeId: f.id("service"), filters: [], relationships: [] },
          changedFieldIds: [f.id("service.amount")],
        },
        expectedSchemaRevision: 1,
        debounceSeconds: 0,
      }),
    );
    if (!created.ok) throw new Error("Routine creation failed");
    const routineId = created.data.id;
    const service = await f.create("service", "Watched price", [["service.amount", decimal("5")]]);
    expect(await f.update(service, [["service.amount", decimal("7")]])).toMatchObject({ ok: true });
    const match = recordInvariant(
      await f.run(() =>
        prisma.recordEventMatch.findFirst({ where: { companyId: f.company.id, subscriptionId: routineId } }),
      ),
    );
    const dispatch = vi.fn().mockResolvedValue(undefined);
    await new ProcessEventInteractor(
      new PrismaEventLogRepo({ dispatch: () => Promise.resolve() }),
      new RoutineAdmission(createTestRoutineRepo(), { dispatch } as never, createTestRecordRecipientReader()),
    ).invoke({ companyId: f.company.id, eventId: match.eventId });
    expect(await f.run(() => prisma.routineRun.count({ where: { companyId: f.company.id, routineId } }))).toBe(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it("reports unreadable record types as not found for queries and reports, and an existing unreadable record as access denied", async () => {
    const f = await fixture();
    const service = await f.create("service", "Hidden catalog", [["service.amount", decimal("5")]]);
    const failure = async (
      result: Promise<{ ok: true } | { ok: false; error: Parameters<typeof interactorFailureStatus>[0] }>,
    ) => {
      const resolved = await result;
      return resolved.ok ? 200 : interactorFailureStatus(resolved.error);
    };
    expect(await failure(f.run(() => f.read.invoke(service), f.member))).toBe(403);
    expect(await failure(f.run(() => f.editor.invoke(service), f.member))).toBe(403);
    const missing = { typeId: service.typeId, recordId: randomUUID() };
    expect(await failure(f.run(() => f.read.invoke(missing), f.member))).toBe(404);
    expect(await failure(f.run(() => f.editor.invoke(missing), f.member))).toBe(404);
    const foreign = await fixture();
    expect(await failure(foreign.run(() => foreign.read.invoke(service)))).toBe(404);
    expect(await failure(foreign.run(() => foreign.editor.invoke(service)))).toBe(404);
    expect(
      await failure(f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: service.typeId })), f.member)),
    ).toBe(404);
    expect(
      await failure(
        f.run(
          () =>
            f.measure.invoke(
              RecordMeasureSchema.parse({
                source: { typeId: service.typeId },
                aggregation: "sum",
                valueFieldId: f.id("service.amount"),
                groupBy: null,
              }),
            ),
          f.member,
        ),
      ),
    ).toBe(404);
    expect(
      await failure(f.run(() => f.query.invoke(RecordQuerySchema.parse({ typeId: randomUUID() })), f.member)),
    ).toBe(404);
  });
  it("returns requested relationship and path summaries from a single record read", async () => {
    const f = await fixture();
    const organization = await f.create("organization", "Linked holding");
    const service = await f.create("service", "Path service");
    const deal = await f.create(
      "deal",
      "Summarized deal",
      [],
      [{ relationId: f.id("deal.organizations"), direction: "outgoing", record: organization }],
    );
    await f.create(
      "lineItem",
      "Line",
      [],
      [
        { relationId: f.id("lineItem.deal"), direction: "outgoing", record: deal },
        { relationId: f.id("lineItem.service"), direction: "outgoing", record: service },
      ],
    );
    expect(await f.run(() => f.read.invoke(deal))).toMatchObject({ ok: true, data: { relationships: [] } });
    const request = {
      ...deal,
      includeRelationships: [{ relationId: f.id("deal.organizations"), direction: "outgoing" as const, limit: 3 }],
      includePaths: [{ pathId: f.id("deal.services.path"), limit: 3 }],
    };
    expect(await f.run(() => f.read.invoke(request))).toMatchObject({
      ok: true,
      data: {
        relationships: [
          {
            relationId: f.id("deal.organizations"),
            direction: "outgoing",
            readableCount: 1,
            hasMore: false,
            records: [{ ref: organization, title: { state: "value", value: textValue("Linked holding") } }],
          },
        ],
        relationshipPaths: [{ pathId: f.id("deal.services.path"), readableCount: 1, records: [{ ref: service }] }],
      },
    });
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(deal.typeId, [{ roleId: f.memberRole.id, actions: ["readAll"] }])),
    );
    const restricted = await f.run(() => f.read.invoke(request), f.member);
    expect(restricted).toMatchObject({
      ok: true,
      data: {
        relationships: [{ readableCount: 0, records: [] }],
        relationshipPaths: [{ readableCount: 0, records: [] }],
      },
    });
    expect(JSON.stringify(restricted)).not.toContain("Linked holding");
    expect(
      await f.run(() =>
        f.read.invoke({
          ...deal,
          includeRelationships: [{ relationId: f.id("contact.organizations"), direction: "outgoing", limit: 3 }],
        }),
      ),
    ).toMatchObject({ ok: false });
  });

  it("moves fields to Trash, blocks while a calculation uses them and deletes them permanently", async () => {
    const f = await fixture();
    const typeId = f.id("organization");
    const sourceId = randomUUID();
    const formulaId = randomUUID();
    const source = {
      id: sourceId,
      typeId,
      label: "Legacy code",
      valueType: "text" as const,
      required: false,
      behavior: { kind: "input" as const },
      options: [],
      position: 90,
    };
    const formula = {
      ...source,
      id: formulaId,
      label: "Legacy code upper",
      behavior: {
        kind: "formula" as const,
        expression: {
          kind: "operation" as const,
          operator: "upper" as const,
          arguments: [{ kind: "field" as const, fieldId: sourceId }],
        },
      },
      position: 91,
    };
    let revision = 1;
    const change = (operations: ConfigurationChange["operations"]): ConfigurationChange => ({
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      operations,
    });
    const apply = async (operations: ConfigurationChange["operations"]) => {
      const result = await f.run(() => f.configure.run(change(operations)));
      if (result.ok) revision = result.data.schemaRevision;
      return result;
    };
    const lifecycle = (operation: "delete" | "restore" | "deletePermanently", id: string) =>
      [{ operation, target: { kind: "field" as const, id } }] as ConfigurationChange["operations"];
    expect(
      await apply([
        { operation: "putField", field: source },
        { operation: "putField", field: formula },
      ]),
    ).toMatchObject({ ok: true });
    const organization = await f.mutation(
      {
        action: "create",
        typeId,
        fields: [
          { fieldId: f.id("organization.name"), value: textValue("Acme") },
          { fieldId: sourceId, value: textValue("ab-1") },
        ],
      },
      f.admin,
      randomUUID(),
      revision,
    );
    expect(organization).toMatchObject({ ok: true });

    expect(await f.run(() => f.preview.run(change(lifecycle("delete", sourceId))))).toMatchObject({
      ok: true,
      data: {
        valid: false,
        deletion: {
          blockers: [
            {
              reason: "calculation",
              source: { kind: "field", id: formulaId, typeId, label: "Legacy code upper" },
              target: { kind: "field", id: sourceId, typeId, label: "Legacy code" },
            },
          ],
          removed: null,
        },
      },
    });
    expect(await apply(lifecycle("delete", sourceId))).toMatchObject({ ok: false });
    expect(
      await f.run(() =>
        f.preview.run(change([...lifecycle("delete", formulaId), { operation: "putField", field: source }])),
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.run(() => f.preview.invoke(change([{ operation: "putField", field: { ...source, archived: true } }]))),
    ).toMatchObject({ ok: false });
    expect(await f.run(() => f.preview.run(change(lifecycle("deletePermanently", sourceId))))).toMatchObject({
      ok: false,
    });

    expect(await apply(lifecycle("delete", formulaId))).toMatchObject({ ok: true, data: { status: "completed" } });
    const live = await f.run(() => getGetRecordModelInteractor().invoke({ typeIds: [typeId] }));
    expect(live.ok && live.data.fields.some((field) => field.id === formulaId)).toBe(false);
    const trashed = await f.run(() => getQueryTrashInteractor().invoke({ kinds: ["field"] } as never));
    expect(trashed).toMatchObject({
      ok: true,
      data: {
        items: [
          {
            kind: "field",
            targetId: formulaId,
            label: "Legacy code upper",
            typeId,
            deletedBy: { firstName: "Admin", lastName: "Test" },
            daysLeft: 30,
          },
        ],
      },
    });
    expect(await f.run(() => getQueryTrashInteractor().invoke({ kinds: ["field"] } as never), f.member)).toMatchObject({
      ok: true,
      data: { total: 0 },
    });

    expect(await apply(lifecycle("restore", formulaId))).toMatchObject({ ok: true });
    expect((await f.run(() => f.repo.getModel())).fields.find((field) => field.id === formulaId)?.archived).toBe(false);
    expect(await apply(lifecycle("delete", formulaId))).toMatchObject({ ok: true });
    expect(await apply(lifecycle("delete", sourceId))).toMatchObject({ ok: true });

    expect(await f.run(() => f.preview.run(change(lifecycle("deletePermanently", sourceId))))).toMatchObject({
      ok: true,
      data: {
        valid: false,
        deletion: {
          blockers: [
            expect.objectContaining({ reason: "calculation", source: expect.objectContaining({ id: formulaId }) }),
          ],
          removed: { records: 0, values: 1, links: 0, relationships: 0, views: 0, grants: 0 },
        },
      },
    });
    expect(await apply(lifecycle("deletePermanently", formulaId))).toMatchObject({ ok: true });
    const permanent = lifecycle("deletePermanently", sourceId);
    expect(await apply(permanent)).toMatchObject({ ok: true });
    const model = await f.run(() => f.repo.getModel());
    expect(model.fields.some((field) => field.id === sourceId || field.id === formulaId)).toBe(false);
    expect(
      await f.run(() =>
        Promise.all([
          prisma.recordFieldDefinition.count({ where: { companyId: f.company.id, id: { in: [sourceId, formulaId] } } }),
          prisma.recordValue.count({ where: { companyId: f.company.id, fieldId: { in: [sourceId, formulaId] } } }),
          prisma.crmRecord.count({ where: { companyId: f.company.id, typeId } }),
        ]),
      ),
    ).toEqual([0, 0, 1]);
    const stored = await f.run(() =>
      prisma.recordSchemaRevision.findFirstOrThrow({
        where: { companyId: f.company.id, revision: model.revision },
      }),
    );
    expect(RecordRevisionChangeSchema.parse(stored.change).configuration?.operations).toEqual(permanent);
  });

  it("deletes and restores the starter deals list with its own relationship columns and calculations", async () => {
    const f = await fixture();
    const change = (operation: "delete" | "restore", revision: number): ConfigurationChange => ({
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      operations: [{ operation, target: { kind: "type", id: f.id("deal") } }],
    });
    const preview = await f.run(() => f.preview.run(change("delete", 1)));
    expect(preview).toMatchObject({ ok: true, data: { issues: [] } });
    if (!preview.ok) throw preview.error;
    if (preview.data.deletion?.blockers.length) return;
    expect(await f.run(() => f.configure.run(change("delete", 1)))).toMatchObject({ ok: true });
    const deleted = await f.run(() => f.repo.getModel());
    expect(
      deleted.types.filter((type) => [f.id("deal"), f.id("lineItem")].includes(type.id)).map((type) => type.archived),
    ).toEqual([true, true]);
    expect(await f.run(() => f.configure.run(change("restore", 2)))).toMatchObject({ ok: true });
    const restored = await f.run(() => f.repo.getModel());
    expect(
      restored.types.filter((type) => [f.id("deal"), f.id("lineItem")].includes(type.id)).map((type) => type.archived),
    ).toEqual([false, false]);
  });

  it("deletes a list with its embedded child list, restores both and deletes them permanently", async () => {
    const f = await fixture();
    const definition: ConfigurationChange = {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType",
          reference: "$projects",
          label: "Project",
          pluralLabel: "Projects",
          description: "",
          icon: "list",
          embedded: false,
          accessPresetId: null,
        },
        {
          operation: "createType",
          reference: "$milestones",
          label: "Milestone",
          pluralLabel: "Milestones",
          description: "",
          icon: "list",
          embedded: true,
          accessPresetId: null,
        },
        {
          operation: "putRelationship",
          relationship: {
            id: "$milestoneProject",
            sourceTypeId: "$milestones",
            targetTypeId: "$projects",
            sourceLabel: "Project",
            targetLabel: "Milestones",
            sourceCardinality: "one",
            targetCardinality: "many",
            onSourceDelete: "unlink",
            onTargetDelete: "cascade",
            messagesOnSource: false,
            messagesOnTarget: false,
          },
        },
        {
          operation: "setTypeGrants",
          typeId: "$projects",
          grants: [{ roleId: f.memberRole.id, actions: ["readAll"] }],
        },
      ],
    };
    const created = await f.run(() => f.preview.run(definition));
    if (!created.ok) throw created.error;
    const refId = (reference: string) =>
      recordInvariant(created.data.references.find((item) => item.reference === reference)).id;
    expect(await f.run(() => f.configure.run(definition))).toMatchObject({ ok: true });
    const projectTypeId = refId("$projects");
    const milestoneTypeId = refId("$milestones");
    const relationId = refId("$milestoneProject");
    let model = await f.run(() => f.repo.getModel());
    const milestones = recordInvariant(model.types.find((type) => type.id === milestoneTypeId));
    expect(
      await f.run(() =>
        f.configure.run({
          expectedRevision: model.revision,
          idempotencyKey: randomUUID(),
          operations: [{ operation: "putType", type: { ...milestones, parentRelationshipId: relationId } }],
        }),
      ),
    ).toMatchObject({ ok: true });
    model = await f.run(() => f.repo.getModel());
    const project = await f.mutation(
      {
        action: "create",
        typeId: projectTypeId,
        fields: [{ fieldId: refId("$projects.name"), value: textValue("Pilot") }],
      },
      f.admin,
      randomUUID(),
      model.revision,
    );
    if (!project.ok || project.data.status !== "completed") throw new Error("Project fixture failed");
    const projectRef = recordInvariant(project.data.refs[0]);
    expect(
      await f.mutation(
        {
          action: "create",
          typeId: milestoneTypeId,
          fields: [{ fieldId: refId("$milestones.name"), value: textValue("Kickoff") }],
          links: [{ relationId, direction: "outgoing", record: projectRef }],
        },
        f.admin,
        randomUUID(),
        model.revision,
      ),
    ).toMatchObject({ ok: true });
    const view = await f.run(() =>
      prisma.dataView.create({
        data: { companyId: f.company.id, userId: f.admin.id, surfaceKey: `records:${projectTypeId}`, name: "Mine" },
      }),
    );
    const lifecycle = async (operation: "delete" | "restore" | "deletePermanently") => {
      const current = await f.run(() => f.repo.getModel());
      return f.run(() =>
        f.configure.run({
          expectedRevision: current.revision,
          idempotencyKey: randomUUID(),
          operations: [{ operation, target: { kind: "type", id: projectTypeId } }],
        }),
      );
    };
    expect(await lifecycle("delete")).toMatchObject({ ok: true, data: { status: "completed" } });
    model = await f.run(() => f.repo.getModel());
    expect(
      model.types.filter((type) => [projectTypeId, milestoneTypeId].includes(type.id)).map((type) => type.archived),
    ).toEqual([true, true]);
    expect(model.relationships.find((relation) => relation.id === relationId)?.archived).toBe(true);
    const live = await f.run(() => getGetRecordModelInteractor().invoke({}));
    expect(live.ok && live.data.types.some((type) => [projectTypeId, milestoneTypeId].includes(type.id))).toBe(false);
    const deletedItems = await f.run(() =>
      getQueryTrashInteractor().invoke({ kinds: ["list", "field", "relationship"] } as never),
    );
    expect(deletedItems.ok && deletedItems.data.items.map((item) => [item.kind, item.targetId])).toEqual([
      ["list", projectTypeId],
    ]);
    expect(await f.run(() => prisma.dataView.count({ where: { companyId: f.company.id, id: view.id } }))).toBe(1);

    expect(await lifecycle("restore")).toMatchObject({ ok: true });
    model = await f.run(() => f.repo.getModel());
    expect(
      model.types.filter((type) => [projectTypeId, milestoneTypeId].includes(type.id)).map((type) => type.archived),
    ).toEqual([false, false]);
    expect(model.relationships.find((relation) => relation.id === relationId)?.archived).toBe(false);

    expect(await lifecycle("delete")).toMatchObject({ ok: true });
    expect(await lifecycle("deletePermanently")).toMatchObject({ ok: true });
    const after = await f.run(() => f.repo.getModel());
    expect(after.types.some((type) => [projectTypeId, milestoneTypeId].includes(type.id))).toBe(false);
    expect(after.relationships.some((relation) => relation.id === relationId)).toBe(false);
    expect(
      await f.run(() =>
        Promise.all([
          prisma.recordTypeDefinition.count({
            where: { companyId: f.company.id, id: { in: [projectTypeId, milestoneTypeId] } },
          }),
          prisma.crmRecord.count({
            where: { companyId: f.company.id, typeId: { in: [projectTypeId, milestoneTypeId] } },
          }),
          prisma.recordLink.count({ where: { companyId: f.company.id, relationId } }),
          prisma.recordTypeGrant.count({ where: { companyId: f.company.id, typeId: projectTypeId } }),
          prisma.dataView.count({ where: { companyId: f.company.id, id: view.id } }),
        ]),
      ),
    ).toEqual([0, 0, 0, 0, 0]);
  });

  it("permanently deletes a deleted Channels field with the list's identifiers and keeps shared identifiers", async () => {
    const f = await fixture();
    const contactTypeId = f.id("contact");
    const organizationTypeId = f.id("organization");
    const revision = async () => (await f.run(() => f.repo.getModel())).revision;
    const change = async (operations: ConfigurationChange["operations"]): Promise<ConfigurationChange> => ({
      expectedRevision: await revision(),
      idempotencyKey: randomUUID(),
      operations,
    });
    expect(
      await f.run(async () => f.configure.run(await change([channelsFieldOperation(organizationTypeId)]))),
    ).toMatchObject({ ok: true, data: { status: "completed" } });
    const duplicate = channelsFieldOperation(organizationTypeId);
    duplicate.field.label = "More channels";
    expect(await f.run(async () => f.preview.run(await change([duplicate])))).toMatchObject({
      ok: true,
      data: { valid: false, issues: [expect.objectContaining({ code: "duplicate_channels_field" })] },
    });
    expect(
      await f.mutation(
        {
          action: "create",
          typeId: contactTypeId,
          assignedUserIds: [f.admin.id],
          fields: [{ fieldId: f.id("contact.firstName"), value: textValue("Ada") }],
          identities: [
            { provider: "mail", value: "ada@example.test" },
            { provider: "mail", value: "shared@example.test" },
          ],
        },
        f.admin,
        randomUUID(),
        await revision(),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await f.mutation(
        {
          action: "create",
          typeId: organizationTypeId,
          assignedUserIds: [f.admin.id],
          fields: [{ fieldId: f.id("organization.name"), value: textValue("Analytical Engines") }],
          identities: [{ provider: "mail", value: "shared@example.test" }],
        },
        f.admin,
        randomUUID(),
        await revision(),
      ),
    ).toMatchObject({ ok: true });
    const contactChannels = recordInvariant(recordChannelsField(await f.run(() => f.repo.getModel()), contactTypeId));
    const target = { kind: "field" as const, id: contactChannels.id };
    const deletion = { operation: "deletePermanently" as const, target };
    expect(await f.run(async () => f.preview.run(await change([deletion])))).toMatchObject({ ok: false });
    const view = await f.run(() =>
      executeMcpTool(manageDataViewsTool, [
        {
          action: "create",
          surfaceKey: `records:${contactTypeId}`,
          name: "With channels",
          state: { columnOrder: [f.id("contact.name"), contactChannels.id] },
        },
      ]),
    );
    expect(view).toMatchObject({ ok: true });
    expect(await f.run(async () => f.preview.run(await change([{ operation: "delete", target }])))).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: {
          cleaned: expect.arrayContaining([
            expect.objectContaining({ consumer: expect.objectContaining({ kind: "view" }) }),
          ]),
        },
      },
    });
    expect(await f.run(async () => f.configure.invoke(await change([{ operation: "delete", target }])))).toMatchObject({
      ok: true,
      data: { status: "completed" },
    });
    const cleanedView = await f.run(() =>
      prisma.dataView.findFirstOrThrow({ where: { companyId: f.company.id, surfaceKey: `records:${contactTypeId}` } }),
    );
    expect(cleanedView.columnOrder).not.toContain(contactChannels.id);
    expect(await f.run(async () => f.preview.run(await change([deletion])))).toMatchObject({
      ok: true,
      data: {
        valid: true,
        deletion: { removed: { records: 0, values: 0, links: 0, identifiers: 2, identifierRecords: 1 } },
      },
    });
    expect(await f.run(async () => f.configure.run(await change([deletion])))).toMatchObject({
      ok: true,
      data: { status: "completed" },
    });
    const after = await f.run(() => f.repo.getModel());
    expect(after.fields.some((field) => field.id === contactChannels.id)).toBe(false);
    expect(
      await f.run(() =>
        Promise.all([
          prisma.recordIdentityLink.count({ where: { companyId: f.company.id, typeId: contactTypeId } }),
          prisma.recordIdentityKey.count({ where: { companyId: f.company.id, value: "ada@example.test" } }),
          prisma.recordIdentityKey.count({ where: { companyId: f.company.id, value: "shared@example.test" } }),
          prisma.recordIdentityLink.count({ where: { companyId: f.company.id, typeId: organizationTypeId } }),
        ]),
      ),
    ).toEqual([0, 0, 1, 1]);
  });
});

describeDatabase("provider avatar updates through the generic engine", { timeout: 30000 }, () => {
  it("ignores over 1000 ineligible identity links without pausing writes, then updates the sole eligible owner", async () => {
    const f = await fixture();
    const { ProviderAvatarService } = await import("../provider-avatar.service");
    const organization = { typeId: f.id("organization"), recordId: randomUUID() };
    const person = { typeId: f.id("contact"), recordId: randomUUID() };
    const extraIds = Array.from({ length: 1000 }, () => randomUUID());
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [channelsFieldOperation(organization.typeId, randomUUID(), true)],
        }),
      ),
    ).toMatchObject({ ok: true, data: { status: "completed" } });
    await f.run(() =>
      runInTransaction(
        async () => {
          const tx = transactionStorage.getStore()?.client as typeof prisma;
          await f.repo.create(organization, []);
          await f.repo.setIdentities(organization, [{ provider: "google", value: "filtered-avatar@example.test" }]);
          const identity = recordInvariant((await f.repo.getIdentitiesCompanyWide(organization))[0]);
          await tx.crmRecord.createMany({
            data: extraIds.map((id) => ({ companyId: f.company.id, typeId: organization.typeId, id })),
          });
          await tx.recordIdentityLink.createMany({
            data: extraIds.map((recordId) => ({
              companyId: f.company.id,
              identityId: identity.id,
              typeId: organization.typeId,
              recordId,
            })),
          });
        },
        { timeout: 60000 },
      ),
    );
    const background = { dispatch: vi.fn().mockResolvedValue(undefined) };
    const service = new ProviderAvatarService(
      createTestRecordRepo(f.company.id),
      f.company.id,
      background,
      new RecordCalculationService(createTestRecordRepo(f.company.id)),
    );
    const original = await f.readRecord(organization);
    await runWithoutTenant(() =>
      service.synchronize("google", "filtered-avatar@example.test", "https://example.test/updated.png"),
    );
    expect((await f.readRecord(organization)).version).toBe(original.version);
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
    expect(background.dispatch).not.toHaveBeenCalled();
    expect(
      await f.run(() => prisma.recordOperation.count({ where: { companyId: f.company.id, kind: "provider-avatar" } })),
    ).toBe(0);
    await runWithoutTenant(() =>
      service.synchronize("google", "filtered-avatar@example.test", "https://example.test/updated.png"),
    );
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
    expect(background.dispatch).not.toHaveBeenCalled();
    await f.run(() =>
      runInTransaction(async () => {
        const tx = transactionStorage.getStore()?.client as typeof prisma;
        await f.repo.create(person, []);
        const identity = recordInvariant((await f.repo.getIdentitiesCompanyWide(organization))[0]);
        await tx.recordIdentityLink.create({
          data: { companyId: f.company.id, identityId: identity.id, typeId: person.typeId, recordId: person.recordId },
        });
      }),
    );
    await runWithoutTenant(() =>
      service.synchronize("google", "filtered-avatar@example.test", "https://example.test/updated.png"),
    );
    expect(await f.value(person, "contact.avatarUrl")).toEqual({
      state: "value",
      value: textValue("https://example.test/updated.png"),
    });
    expect((await f.readRecord(organization)).version).toBe(original.version);
    expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
    expect(background.dispatch).not.toHaveBeenCalled();
  });
  it(
    "stages more than 1000 direct owners without failing optional inbound enrichment",
    { timeout: 240000 },
    async () => {
      const f = await fixture();
      const { ProviderAvatarService } = await import("../provider-avatar.service");
      const ref = { typeId: f.id("contact"), recordId: randomUUID() };
      const extraIds = Array.from({ length: 1000 }, () => randomUUID());
      const fieldId = f.id("contact.avatarUrl");
      const relationId = randomUUID();
      const relatedFieldId = randomUUID();
      const unrelatedFormulaId = randomUUID();
      const unrelatedAvatarId = randomUUID();
      const organization = { typeId: f.id("organization"), recordId: randomUUID() };
      const unrelatedService = { typeId: f.id("service"), recordId: randomUUID() };
      const { publishedSummary, ...avatarField } = recordInvariant(
        f.model.fields.find((field) => field.id === fieldId),
      );
      expect(publishedSummary).toBe(false);
      const configuration: ConfigurationChange = {
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "putRelationship",
            relationship: {
              id: relationId,
              sourceTypeId: organization.typeId,
              targetTypeId: ref.typeId,
              sourceLabel: "Person",
              targetLabel: "Employers",
              sourceCardinality: "one",
              targetCardinality: "many",
              onSourceDelete: "unlink",
              onTargetDelete: "unlink",
              messagesOnSource: false,
              messagesOnTarget: false,
              archived: false,
            },
          },
          {
            operation: "putField",
            field: {
              ...avatarField,
              id: relatedFieldId,
              typeId: organization.typeId,
              label: "Related avatar",
              position: 99,
              behavior: {
                kind: "lookup",
                expression: {
                  kind: "related",
                  relationId,
                  direction: "outgoing",
                  reducer: "one",
                  expression: { kind: "field", fieldId },
                },
              },
            },
          },
          {
            operation: "putField",
            field: {
              ...avatarField,
              id: unrelatedAvatarId,
              typeId: unrelatedService.typeId,
              label: "Service avatar",
              position: 99,
            },
          },
          {
            operation: "putField",
            field: {
              id: unrelatedFormulaId,
              typeId: unrelatedService.typeId,
              label: "Service title copy",
              valueType: "text",
              behavior: { kind: "formula", expression: { kind: "field", fieldId: f.id("service.name") } },
              required: false,
              archived: false,
              options: [],
              position: 100,
            },
          },
          channelsFieldOperation(unrelatedService.typeId, randomUUID(), true),
          {
            operation: "putCapability",
            capability: {
              id: randomUUID(),
              kind: "avatar",
              typeId: unrelatedService.typeId,
              fields: [{ role: "image", fieldId: unrelatedAvatarId }],
            },
          },
        ],
      };
      const configured = await f.run(() => f.configure.invoke(configuration));
      if (!configured.ok) throw new Error(JSON.stringify(configured.error));
      expect(configured).toMatchObject({
        ok: true,
        data: { status: "completed", schemaRevision: 2 },
      });
      await f.run(() =>
        runInTransaction(
          async () => {
            const tx = transactionStorage.getStore()?.client as typeof prisma;
            await f.repo.create(ref, []);
            await f.repo.create(organization, []);
            await f.repo.create(unrelatedService, []);
            await f.repo.setValue(
              unrelatedService,
              f.id("service.name"),
              { state: "value", value: textValue("Stable") },
              2,
            );
            await f.repo.setValue(
              unrelatedService,
              unrelatedFormulaId,
              { state: "value", value: textValue("Stale") },
              2,
            );
            await f.repo.setValue(
              organization,
              relatedFieldId,
              { state: "value", value: textValue("https://example.test/old.png") },
              2,
            );
            await tx.recordLink.create({
              data: {
                companyId: f.company.id,
                id: randomUUID(),
                relationId,
                sourceTypeId: organization.typeId,
                sourceId: organization.recordId,
                targetTypeId: ref.typeId,
                targetId: ref.recordId,
              },
            });
            await f.repo.setIdentities(ref, [{ provider: "google", value: "large-avatar@example.test" }]);
            const identity = recordInvariant((await f.repo.getIdentitiesCompanyWide(ref))[0]);
            await tx.crmRecord.createMany({
              data: extraIds.map((id) => ({
                companyId: f.company.id,
                typeId: ref.typeId,
                id,
              })),
            });
            await tx.recordIdentityLink.createMany({
              data: extraIds.map((recordId) => ({
                companyId: f.company.id,
                identityId: identity.id,
                typeId: ref.typeId,
                recordId,
              })),
            });
            await tx.recordValue.createMany({
              data: extraIds.map((recordId) => ({
                companyId: f.company.id,
                typeId: ref.typeId,
                recordId,
                fieldId,
                state: "value",
                textValue: "https://example.test/old.png",
                schemaRevision: 2,
              })),
            });
            await f.repo.setValue(
              ref,
              fieldId,
              {
                state: "value",
                value: textValue("https://example.test/old.png"),
              },
              2,
            );
          },
          { timeout: 60000 },
        ),
      );
      const { PrismaMessagingRepo } = await import("@/ee/messaging/persistence/prisma-messaging.repository");
      const { BackgroundTaskService } = await import("@/core/utils/background-task.service");
      const { synchronizeInboundAvatar } = await import("@/ee/messaging/ingest/inbound-avatar");
      const ingestInbound = async (
        args: Parameters<InstanceType<typeof PrismaMessagingRepo>["ingestMessageUnscoped"]>[0],
      ) => {
        const ingested = await new PrismaMessagingRepo(
          getRecordRepo(),
          getRecordAccessPolicy(),
          getRecordIdentityReader(),
          getConnectedAccountRepo(),
        ).ingestMessageUnscoped(args);
        await synchronizeInboundAvatar(getProviderAvatarService, args.companyId, ingested);
        return ingested;
      };
      const account = await f.run(() =>
        prisma.connectedAccount.create({
          data: {
            companyId: f.company.id,
            userId: f.admin.id,
            provider: "google",
            status: "ok",
            unipileAccountId: randomUUID(),
          },
        }),
      );
      const providerMessageId = `avatar-${randomUUID()}`;
      const failedStart = vi
        .spyOn(BackgroundTaskService.prototype as unknown as { startWorkflow: () => Promise<string> }, "startWorkflow")
        .mockRejectedValue(new Error("Transient Workflow start failure"));
      try {
        const ingested = await runWithoutTenant(() =>
          ingestInbound({
            companyId: f.company.id,
            connectedAccountId: account.id,
            backfill: false,
            message: {
              unipileMessageId: providerMessageId,
              providerMessageId: null,
              unipileThreadId: `chat-${randomUUID()}`,
              threadType: "single",
              provider: "google",
              direction: "inbound",
              origin: "unipile",
              sender: {
                attendeeId: "avatar-sender",
                displayName: "Shared identity",
                identifier: "large-avatar@example.test",
                pictureUrl: "https://example.test/new.png",
                isSelf: false,
                records: [],
              },
              recipients: { to: [], cc: [], bcc: [] },
              subject: null,
              bodyText: "Valid inbound message",
              bodyHtml: null,
              attachmentsMeta: [],
              folderIds: [],
              isEvent: false,
              isDeleted: false,
              isHidden: false,
              sentAt: new Date(),
              reactions: [],
            },
          }),
        );
        expect(ingested).toMatchObject({ isEcho: false, message: { unipileMessageId: providerMessageId } });
        expect(failedStart).toHaveBeenCalled();
      } finally {
        failedStart.mockRestore();
      }
      expect(
        await f.run(() =>
          prisma.messagingMessage.count({
            where: {
              companyId: f.company.id,
              unipileMessageId: providerMessageId,
            },
          }),
        ),
      ).toBe(1);
      const operationId = recordInvariant((await f.run(() => f.repo.getState()))?.activeOperationId);
      const queue = createTestRecordRepo();
      const now = new Date();
      const claimed = await runWithoutTenant(() => queue.claimDueUnscoped(now, new Date(now.getTime() + 60000), 100));
      expect(claimed).toContainEqual({
        companyId: f.company.id,
        operationId,
        ownerUserId: "system:messaging",
        kind: "provider-avatar",
      });
      const liveLease = await runWithoutTenant(() =>
        queue.claimDueUnscoped(new Date(now.getTime() + 30000), new Date(now.getTime() + 90000), 100),
      );
      expect(liveLease.some((candidate) => candidate.operationId === operationId)).toBe(false);
      const background = { dispatch: vi.fn().mockResolvedValue(undefined) };
      const service = new ProviderAvatarService(
        createTestRecordRepo(f.company.id),
        f.company.id,
        background,
        new RecordCalculationService(createTestRecordRepo(f.company.id)),
      );
      expect(
        await f.run(() =>
          prisma.recordValue.count({
            where: {
              companyId: f.company.id,
              fieldId,
              textValue: "https://example.test/old.png",
            },
          }),
        ),
      ).toBe(1001);
      let done = false;
      for (let i = 0; i < 1000 && !done; i++) done = (await runWithoutTenant(() => service.advance(operationId))).done;
      expect(done).toBe(true);
      expect(
        await f.run(() =>
          prisma.recordValue.count({
            where: {
              companyId: f.company.id,
              fieldId,
              textValue: "https://example.test/new.png",
            },
          }),
        ),
      ).toBe(1001);
      expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
      const publishedEvents = await f.run(() =>
        prisma.eventLog.count({
          where: {
            companyId: f.company.id,
            causeId: operationId,
          },
        }),
      );
      expect(publishedEvents).toBe(1002);
      expect(
        await f.run(() =>
          prisma.recordValue.findUniqueOrThrow({
            where: {
              companyId: f.company.id,
              companyId_typeId_recordId_fieldId: {
                companyId: f.company.id,
                typeId: organization.typeId,
                recordId: organization.recordId,
                fieldId: relatedFieldId,
              },
            },
          }),
        ),
      ).toMatchObject({ textValue: "https://example.test/new.png" });
      expect(
        await f.run(() =>
          prisma.recordValue.findUniqueOrThrow({
            where: {
              companyId: f.company.id,
              companyId_typeId_recordId_fieldId: {
                companyId: f.company.id,
                typeId: unrelatedService.typeId,
                recordId: unrelatedService.recordId,
                fieldId: unrelatedFormulaId,
              },
            },
          }),
        ),
      ).toMatchObject({ textValue: "Stale" });
      expect(
        await f.run(() =>
          prisma.eventLog.count({
            where: {
              companyId: f.company.id,
              causeId: operationId,
              subjectTypeId: unrelatedService.typeId,
            },
          }),
        ),
      ).toBe(0);
      expect(await runWithoutTenant(() => service.advance(operationId))).toEqual({ done: true });
      expect(
        await f.run(() =>
          prisma.eventLog.count({
            where: {
              companyId: f.company.id,
              causeId: operationId,
            },
          }),
        ),
      ).toBe(publishedEvents);
      const terminalClaim = await runWithoutTenant(() =>
        queue.claimDueUnscoped(new Date(now.getTime() + 120000), new Date(now.getTime() + 180000), 100),
      );
      expect(terminalClaim.some((candidate) => candidate.operationId === operationId)).toBe(false);
      expect(
        await f.run(() =>
          prisma.recordStageRow.count({
            where: {
              companyId: f.company.id,
              operationId,
            },
          }),
        ),
      ).toBe(0);
      const alreadyCurrentMessageId = `avatar-current-${randomUUID()}`;
      const secondFailedStart = vi
        .spyOn(BackgroundTaskService.prototype as unknown as { startWorkflow: () => Promise<string> }, "startWorkflow")
        .mockRejectedValue(new Error("Transient Workflow start failure"));
      try {
        const ingested = await runWithoutTenant(() =>
          ingestInbound({
            companyId: f.company.id,
            connectedAccountId: account.id,
            backfill: false,
            message: {
              unipileMessageId: alreadyCurrentMessageId,
              providerMessageId: null,
              unipileThreadId: `chat-${randomUUID()}`,
              threadType: "single",
              provider: "google",
              direction: "inbound",
              origin: "unipile",
              sender: {
                attendeeId: "avatar-sender",
                displayName: "Shared identity",
                identifier: "large-avatar@example.test",
                pictureUrl: "https://example.test/new.png",
                isSelf: false,
                records: [],
              },
              recipients: { to: [], cc: [], bcc: [] },
              subject: null,
              bodyText: "A second valid inbound message",
              bodyHtml: null,
              attachmentsMeta: [],
              folderIds: [],
              isEvent: false,
              isDeleted: false,
              isHidden: false,
              sentAt: new Date(),
              reactions: [],
            },
          }),
        );
        expect(ingested).toMatchObject({ isEcho: false, message: { unipileMessageId: alreadyCurrentMessageId } });
      } finally {
        secondFailedStart.mockRestore();
      }
      const noChangeOperationId = recordInvariant((await f.run(() => f.repo.getState()))?.activeOperationId);
      expect(noChangeOperationId).not.toBe(operationId);
      let noChangeDone = false;
      for (let i = 0; i < 100 && !noChangeDone; i++)
        noChangeDone = (await runWithoutTenant(() => service.advance(noChangeOperationId))).done;
      expect(noChangeDone).toBe(true);
      expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
      expect(
        await f.run(() =>
          prisma.eventLog.count({
            where: {
              companyId: f.company.id,
              causeId: noChangeOperationId,
            },
          }),
        ),
      ).toBe(0);
      expect(
        await f.run(() =>
          prisma.recordStageRow.count({
            where: {
              companyId: f.company.id,
              operationId: noChangeOperationId,
            },
          }),
        ),
      ).toBe(0);
      expect(
        await f.run(() =>
          prisma.eventLog.count({
            where: {
              companyId: f.company.id,
              causeId: operationId,
            },
          }),
        ),
      ).toBe(publishedEvents);
    },
  );
  it("never replaces an image a person entered or cleared, but refreshes empty and provider-derived images", async () => {
    const f = await fixture();
    const { ProviderAvatarService } = await import("../provider-avatar.service");
    const create = async (avatarUrl?: string) => {
      const result = await f.mutation({
        action: "create",
        typeId: f.id("contact"),
        fields: [
          { fieldId: f.id("contact.firstName"), value: textValue("Shared avatar") },
          ...(avatarUrl ? [{ fieldId: f.id("contact.avatarUrl"), value: textValue(avatarUrl) }] : []),
        ],
        identities: [{ provider: "google", value: "shared-avatar@example.test" }],
      });
      if (!result.ok || result.data.status !== "completed") throw new Error("Avatar fixture failed");
      return recordInvariant(result.data.refs[0]);
    };
    const entered = await create("https://example.test/entered.png");
    const empty = await create();
    const background = { dispatch: vi.fn().mockResolvedValue(undefined) };
    const service = new ProviderAvatarService(
      createTestRecordRepo(f.company.id),
      f.company.id,
      background,
      new RecordCalculationService(createTestRecordRepo(f.company.id)),
    );
    const avatar = (ref: RecordRef) => f.value(ref, "contact.avatarUrl");
    await runWithoutTenant(() =>
      service.synchronize("google", "shared-avatar@example.test", "https://example.test/provider.png"),
    );
    expect(await avatar(entered)).toEqual({ state: "value", value: textValue("https://example.test/entered.png") });
    expect(await avatar(empty)).toEqual({ state: "value", value: textValue("https://example.test/provider.png") });
    await runWithoutTenant(() =>
      service.synchronize("google", "shared-avatar@example.test", "https://example.test/rotated.png"),
    );
    expect(await avatar(entered)).toEqual({ state: "value", value: textValue("https://example.test/entered.png") });
    expect(await avatar(empty)).toEqual({ state: "value", value: textValue("https://example.test/rotated.png") });
    expect(
      await f.mutation({
        action: "update",
        ref: empty,
        expectedVersion: (await f.readRecord(empty)).version,
        fields: [{ fieldId: f.id("contact.avatarUrl"), value: textValue("https://example.test/chosen.png") }],
      }),
    ).toMatchObject({ ok: true });
    await runWithoutTenant(() =>
      service.synchronize("google", "shared-avatar@example.test", "https://example.test/later.png"),
    );
    expect(await avatar(empty)).toEqual({ state: "value", value: textValue("https://example.test/chosen.png") });
    expect(
      await f.mutation({
        action: "update",
        ref: empty,
        expectedVersion: (await f.readRecord(empty)).version,
        fields: [{ fieldId: f.id("contact.avatarUrl"), value: null }],
      }),
    ).toMatchObject({ ok: true });
    await runWithoutTenant(() =>
      service.synchronize("google", "shared-avatar@example.test", "https://example.test/cleared.png"),
    );
    expect(await avatar(empty)).toEqual({ state: "missing" });
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("uses renamed identity bindings, recalculates dependents and leaves unchanged inputs alone", async () => {
    const f = await fixture();
    const { ProviderAvatarService } = await import("../provider-avatar.service");
    const type = recordInvariant(f.model.types.find((type) => type.id === f.id("contact")));
    expect(
      await f.run(() =>
        f.configure.invoke({
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [
            {
              operation: "putType",
              type: { ...type, label: "Person", pluralLabel: "People" },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: true });
    const result = await f.mutation(
      {
        action: "create",
        typeId: type.id,
        fields: [{ fieldId: f.id("contact.firstName"), value: textValue("Picture") }],
        identities: [{ provider: "google", value: "avatar@example.test" }],
      },
      f.admin,
      randomUUID(),
      2,
    );
    if (!result.ok || result.data.status !== "completed") throw new Error("Avatar fixture failed");
    const ref = recordInvariant(result.data.refs.find((ref) => ref.typeId === type.id));
    const background = { dispatch: vi.fn().mockResolvedValue(undefined) };
    const service = new ProviderAvatarService(
      createTestRecordRepo(f.company.id),
      f.company.id,
      background,
      new RecordCalculationService(createTestRecordRepo(f.company.id)),
    );
    await runWithoutTenant(() =>
      service.synchronize("outlook", " AVATAR@example.test ", "https://example.test/avatar.png"),
    );
    expect(await f.value(ref, "contact.avatarUrl")).toEqual({
      state: "value",
      value: textValue("https://example.test/avatar.png"),
    });
    const version = (await f.readRecord(ref)).version;
    await runWithoutTenant(() =>
      service.synchronize("google", "avatar@example.test", "https://example.test/avatar.png"),
    );
    await runWithoutTenant(() => service.synchronize("google", "unknown@example.test", "https://example.test/new.png"));
    expect((await f.readRecord(ref)).version).toBe(version);
    expect(background.dispatch).not.toHaveBeenCalled();
    const operations = await f.run(() =>
      prisma.recordOperation.findMany({
        where: { companyId: f.company.id, kind: "provider-avatar" },
      }),
    );
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({
      state: "completed",
      userId: "system:messaging",
    });
  });

  it(
    "keeps live values during high fan-out staging, resumes interruption and cancels before publication",
    { timeout: 120000 },
    async () => {
      const f = await fixture();
      const foreign = await fixture();
      const { ProviderAvatarService } = await import("../provider-avatar.service");
      const { ResumeRecordOperationInteractor } = await import("../resume-record-operation.interactor");
      const relationId = randomUUID();
      const fieldId = randomUUID();
      const sourceField = recordInvariant(f.model.fields.find((field) => field.id === f.id("contact.avatarUrl")));
      const configField = { ...sourceField };
      Reflect.deleteProperty(configField, "publishedSummary");
      const change: ConfigurationChange = {
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            operation: "putRelationship",
            relationship: {
              id: relationId,
              sourceTypeId: f.id("organization"),
              targetTypeId: f.id("contact"),
              sourceLabel: "Person",
              targetLabel: "Employers",
              sourceCardinality: "one",
              targetCardinality: "many",
              onSourceDelete: "unlink",
              onTargetDelete: "unlink",
              messagesOnSource: false,
              messagesOnTarget: false,
              archived: false,
            },
          },
          {
            operation: "putField",
            field: {
              ...configField,
              id: fieldId,
              typeId: f.id("organization"),
              label: "Person picture",
              behavior: {
                kind: "lookup",
                expression: {
                  kind: "related",
                  relationId,
                  direction: "outgoing",
                  reducer: "one",
                  expression: { kind: "field", fieldId: sourceField.id },
                },
              },
              position: 99,
            },
          },
        ],
      };
      const preview = await f.run(() => f.preview.invoke(change));
      expect(preview, JSON.stringify(preview)).toMatchObject({
        ok: true,
        data: { valid: true },
      });
      expect(await f.run(() => f.configure.invoke(change))).toMatchObject({
        ok: true,
      });
      const personId = randomUUID();
      const ref = { typeId: f.id("contact"), recordId: personId };
      const recordIds = Array.from({ length: 501 }, () => randomUUID());
      await f.run(() =>
        runInTransaction(async () => {
          const tx = transactionStorage.getStore()?.client as typeof prisma;
          await f.repo.create(ref, []);
          await f.repo.setValue(
            ref,
            sourceField.id,
            {
              state: "value",
              value: textValue("https://example.test/old.png"),
            },
            2,
          );
          await f.repo.setIdentities(ref, [{ provider: "google", value: "many@example.test" }]);
          await tx.crmRecord.createMany({
            data: recordIds.map((id) => ({
              id,
              companyId: f.company.id,
              typeId: f.id("organization"),
            })),
          });
          await tx.recordValue.createMany({
            data: recordIds.map((recordId) => ({
              companyId: f.company.id,
              typeId: f.id("organization"),
              recordId,
              fieldId,
              state: "value",
              textValue: "https://example.test/old.png",
              schemaRevision: 2,
            })),
          });
          await tx.recordLink.createMany({
            data: recordIds.map((sourceId) => ({
              companyId: f.company.id,
              id: randomUUID(),
              relationId,
              sourceTypeId: f.id("organization"),
              sourceId,
              targetTypeId: ref.typeId,
              targetId: personId,
            })),
          });
        }),
      );
      const background = { dispatch: vi.fn().mockResolvedValue(undefined) };
      const service = () =>
        new ProviderAvatarService(
          createTestRecordRepo(f.company.id),
          f.company.id,
          background,
          new RecordCalculationService(createTestRecordRepo(f.company.id)),
        );
      const activeId = async () => recordInvariant((await f.run(() => f.repo.getState()))?.activeOperationId);
      const old = async () => {
        expect(await f.value(ref, "contact.avatarUrl")).toEqual({
          state: "value",
          value: textValue("https://example.test/old.png"),
        });
        expect(
          await f.run(() =>
            prisma.recordValue.count({
              where: {
                companyId: f.company.id,
                fieldId,
                textValue: "https://example.test/old.png",
              },
            }),
          ),
        ).toBe(501);
      };
      await runWithoutTenant(() =>
        service().synchronize("outlook", "many@example.test", "https://example.test/new.png"),
      );
      const cancelledId = await activeId();
      expect(background.dispatch).toHaveBeenCalledWith("provider-avatar-operation", {
        companyId: f.company.id,
        operationId: cancelledId,
      });
      await old();
      await runWithoutTenant(() => service().advance(cancelledId));
      await old();
      expect(await f.run(() => f.cancel.invoke({ operationId: cancelledId }))).toMatchObject({
        ok: true,
        data: { cancelled: true },
      });
      expect(await runWithoutTenant(() => service().advance(cancelledId))).toEqual({ done: true });
      await old();
      await runWithoutTenant(() =>
        service().synchronize("google", "many@example.test", "https://example.test/new.png"),
      );
      const operationId = await activeId();
      await expect(
        runWithoutTenant(() =>
          new ProviderAvatarService(
            createTestRecordRepo(foreign.company.id),
            foreign.company.id,
            background,
            new RecordCalculationService(createTestRecordRepo(foreign.company.id)),
          ).advance(operationId),
        ),
      ).rejects.toThrow("Invalid avatar operation");
      await expect(
        runWithoutTenant(() => service().synchronize("google", "many@example.test", "https://example.test/later.png")),
      ).rejects.toThrow("waits for the workspace change");
      await runWithoutTenant(() => service().advance(operationId));
      await f.run(() =>
        prisma.recordOperation.updateMany({
          where: { companyId: f.company.id, id: operationId },
          data: { leaseUntil: new Date(0) },
        }),
      );
      expect(
        await f.run(() => new ResumeRecordOperationInteractor(f.repo, f.policy, background).invoke({ operationId })),
      ).toMatchObject({ ok: true, data: { resumed: true } });
      let done = false;
      for (let i = 0; i < 100 && !done; i++) {
        await old();
        done = (await runWithoutTenant(() => service().advance(operationId))).done;
      }
      expect(done).toBe(true);
      expect(await f.value(ref, "contact.avatarUrl")).toEqual({
        state: "value",
        value: textValue("https://example.test/new.png"),
      });
      expect(
        await f.run(() =>
          prisma.recordValue.count({
            where: {
              companyId: f.company.id,
              fieldId,
              textValue: "https://example.test/new.png",
            },
          }),
        ),
      ).toBe(501);
      expect((await f.run(() => f.repo.getState()))?.activeOperationId).toBeNull();
      const events = await f.run(() =>
        prisma.eventLog.findMany({
          where: { companyId: f.company.id, causeId: operationId },
        }),
      );
      expect(events).toHaveLength(502);
      expect(events.every((event) => RecordEventPayloadSchema.parse(event.payload).afterVersion === 2)).toBe(true);
      expect(
        await f.run(() =>
          prisma.recordStageRow.count({
            where: {
              companyId: f.company.id,
              operation: {
                state: { in: ["completed", "cancelled", "failed"] },
              },
            },
          }),
        ),
      ).toBe(0);
    },
  );
});

describeDatabase("value type conversion of populated fields", { timeout: 60000 }, () => {
  async function retypeFixture() {
    const f = await fixture();
    const model = () => f.run(() => f.repo.getModel());
    const template = omit(
      recordInvariant((await model()).fields.find((field) => field.id === f.id("service.name"))),
      "publishedSummary",
    );
    const change = async (field: Record<string, unknown>): Promise<ConfigurationChange> => ({
      expectedRevision: (await model()).revision,
      idempotencyKey: randomUUID(),
      operations: [{ operation: "putField", field } as ConfigurationChange["operations"][number]],
    });
    const apply = async (field: Record<string, unknown>) => {
      const next = await change(field);
      const preview = await f.run(() => f.preview.invoke(next));
      if (!preview.ok) throw preview.error;
      if (preview.data.valid) expect(await f.run(() => f.configure.invoke(next))).toMatchObject({ ok: true });
      return preview.data;
    };
    const fieldNamed = async (label: string) =>
      omit(recordInvariant((await model()).fields.find((field) => field.label === label)), "publishedSummary");
    const add = async (label: string, valueType: string, extra: Record<string, unknown> = {}) => {
      await apply({ ...template, id: `$${label}`, label, valueType, required: false, position: 50, ...extra });
      return fieldNamed(label);
    };
    const record = async (values: Array<[string, RecordScalar]>) => {
      const result = await f.mutation(
        {
          action: "create",
          typeId: f.id("service"),
          fields: [
            { fieldId: f.id("service.name"), value: textValue(randomUUID()) },
            ...values.map(([fieldId, value]) => ({ fieldId, value })),
          ],
        },
        f.admin,
        randomUUID(),
        (await model()).revision,
      );
      if (!result.ok || result.data.status !== "completed") throw new Error(JSON.stringify(result));
      return recordInvariant(result.data.refs.find((ref) => ref.typeId === f.id("service")));
    };
    const stored = async (ref: RecordRef, fieldId: string) =>
      (await f.readRecord(ref)).fields.find((value) => value.fieldId === fieldId)?.result;
    const option = (id: string, label: string) => ({ id, label, color: null, attributes: [] });
    return { f, apply, add, record, stored, fieldNamed, option };
  }

  it("converts number, yes or no, date and choice values to text without loss", async () => {
    const { apply, add, record, stored, option } = await retypeFixture();
    const employees = await add("employees", "number");
    const active = await add("active", "boolean");
    const founded = await add("founded", "date");
    const tier = await add("tier", "select", { options: [option("gold", "Gold"), option("silver", "Silver")] });
    const ref = await record([
      [employees.id, { kind: "decimal", value: "42", currency: null }],
      [active.id, { kind: "boolean", value: true }],
      [founded.id, { kind: "date", value: "2020-05-17" }],
      [tier.id, { kind: "select", value: "gold" }],
    ]);
    for (const field of [employees, active, founded])
      expect(await apply({ ...field, valueType: "text" })).toMatchObject({ valid: true, issues: [] });
    expect(await apply({ ...tier, valueType: "text", options: [] })).toMatchObject({ valid: true, issues: [] });
    expect(await stored(ref, employees.id)).toEqual({ state: "value", value: textValue("42") });
    expect(await stored(ref, active.id)).toEqual({ state: "value", value: textValue("true") });
    expect(await stored(ref, founded.id)).toEqual({ state: "value", value: textValue("2020-05-17") });
    expect(await stored(ref, tier.id)).toEqual({ state: "value", value: textValue("Gold") });
  });

  it("converts text to number, date and choices when every value parses, never to the retired phone type", async () => {
    const { apply, add, record, stored, option } = await retypeFixture();
    const count = await add("count", "text");
    const since = await add("since", "text");
    const phone = await add("phone", "text");
    const industry = await add("industry", "text");
    const labels = await add("labels", "text");
    const first = await record([
      [count.id, textValue(" 12 ")],
      [since.id, textValue("2026-01-15")],
      [phone.id, textValue("+49 30 1234567")],
      [industry.id, textValue("food")],
      [labels.id, textValue("Hospitality")],
    ]);
    const second = await record([
      [count.id, textValue("7.50")],
      [industry.id, textValue("hosp")],
    ]);
    expect(await apply({ ...count, valueType: "number" })).toMatchObject({ valid: true });
    expect(await apply({ ...since, valueType: "date" })).toMatchObject({ valid: true });
    await expect(apply({ ...phone, valueType: "phone" })).rejects.toMatchObject({
      issues: [expect.objectContaining({ message: expect.stringContaining("phone numbers are channel identities") })],
    });
    const options = [option("food", "Food"), option("hosp", "Hospitality")];
    expect(await apply({ ...industry, valueType: "select", options })).toMatchObject({ valid: true });
    expect(
      await apply({ ...labels, valueType: "select", multiple: true, behavior: { kind: "input" }, options }),
    ).toMatchObject({ valid: true });
    expect(await stored(first, count.id)).toEqual({
      state: "value",
      value: { kind: "decimal", value: "12", currency: null },
    });
    expect(await stored(second, count.id)).toEqual({
      state: "value",
      value: { kind: "decimal", value: "7.5", currency: null },
    });
    expect(await stored(first, since.id)).toEqual({ state: "value", value: { kind: "date", value: "2026-01-15" } });
    expect(await stored(first, phone.id)).toEqual({ state: "value", value: textValue("+49 30 1234567") });
    expect(await stored(first, industry.id)).toEqual({ state: "value", value: { kind: "select", value: "food" } });
    expect(await stored(second, industry.id)).toEqual({ state: "value", value: { kind: "select", value: "hosp" } });
    expect(await stored(first, labels.id)).toEqual({
      state: "value",
      value: { kind: "selectList", value: ["hosp"] },
    });
  });

  it("converts a multiple choice to a single choice only while no record holds several values", async () => {
    const { apply, add, record, stored, option } = await retypeFixture();
    const options = [option("a", "Alpha"), option("b", "Beta")];
    const tags = await add("tags", "select", { multiple: true, options });
    const stage = await add("stage", "select", { multiple: true, options });
    const several = await record([
      [tags.id, { kind: "selectList", value: ["a", "b"] }],
      [stage.id, { kind: "selectList", value: ["b"] }],
    ]);
    expect(await apply({ ...tags, multiple: false })).toMatchObject({
      valid: false,
      issues: [{ code: "existing_values_incompatible", fieldId: tags.id, count: 1, examples: ["Alpha, Beta"] }],
    });
    expect(await stored(several, tags.id)).toEqual({
      state: "value",
      value: { kind: "selectList", value: ["a", "b"] },
    });
    expect(await apply({ ...stage, multiple: false })).toMatchObject({ valid: true, issues: [] });
    expect(await stored(several, stage.id)).toEqual({ state: "value", value: { kind: "select", value: "b" } });
  });

  it("explains how many values block a conversion and keeps them unchanged", async () => {
    const { apply, add, record, stored, fieldNamed } = await retypeFixture();
    const size = await add("size", "text");
    const refs = [
      await record([[size.id, textValue("abc")]]),
      await record([[size.id, textValue("12")]]),
      await record([[size.id, textValue("n/a")]]),
      await record([[size.id, textValue("abc")]]),
    ];
    const preview = await apply({ ...size, valueType: "number" });
    expect(preview).toMatchObject({
      valid: false,
      dataValidation: "complete",
      issues: [{ code: "existing_values_incompatible", fieldId: size.id, count: 3 }],
    });
    expect(preview.issues[0].examples?.slice().sort()).toEqual(["abc", "n/a"]);
    expect((await fieldNamed("size")).valueType).toBe("text");
    expect(await stored(refs[0], size.id)).toEqual({ state: "value", value: textValue("abc") });
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});
