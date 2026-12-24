import type { ConfigurationChange } from "@/features/records/configuration.schema";
import type { CalculatedValue, RecordRef, RecordScalar } from "@/features/records/record-model.schema";
import type { MutateRecordInput, RecordMutation } from "@/features/records/record-query.schema";

import { randomUUID } from "node:crypto";

import { createMockUser } from "@/tests/helpers/mock-user";

import { agencyPlan } from "./setup-plan-fixtures";
import { SETUP_LABELS } from "./setup-harness";

type Fields = Array<[key: string, value: RecordScalar | null]>;
type Link = { relationId: string; direction: "outgoing" | "incoming"; record: RecordRef };

/**
 * A workspace as the guided setup builds it, with offerings, deals and line items. Callers mock `@/env` and
 * `next-intl/server` the way the record database tests do.
 */
export async function createLinePriceWorkspace(
  adjust: (change: ConfigurationChange) => ConfigurationChange = (change) => change,
) {
  const { prisma } = await import("@/prisma/db");
  const { runWithTenant, runWithoutTenant } = await import("@/core/decorators/tenant-context");
  const { runInTransaction } = await import("@/core/decorators/transaction-runner");
  const { PermissionService } = await import("@/core/base/permission.service");
  const { createTestRecordOperationService, createTestRecordRepo } = await import("@/tests/helpers/record-repository");
  const { PrismaUserRepo } = await import("@/features/user/prisma-user.repository");
  const { PrismaBillingUsageRepo } = await import("@/features/billing-usage/prisma-billing-usage.repository");
  const { RecordAccessPolicy } = await import("@/features/records/record-access");
  const { RecordCalculationService } = await import("@/features/records/record-calculation.service");
  const { RecordConfigurationService } = await import("@/features/records/configuration.service");
  const { RecordConfigurationWriter } = await import("@/features/records/record-configuration-writer");
  const { ApplyRecordConfigurationInteractor } = await import(
    "@/features/records/apply-record-configuration.interactor"
  );
  const { PreviewRecordConfigurationInteractor } = await import(
    "@/features/records/preview-record-configuration.interactor"
  );
  const { RecordWriteService } = await import("@/features/records/record-write.service");
  const { RecordTrashService } = await import("@/features/records/record-trash.service");
  const { MutateRecordInteractor } = await import("@/features/records/mutate-record.interactor");
  const { decodeRecordValue } = await import("@/features/records/record-storage");
  const { getWebhookPauseNotifier } = await import("@/core/di");
  const { SetupPlanSchema } = await import("../setup-plan.schema");
  const { compileSetupRecordModel } = await import("../setup-model-compiler");

  const seed = await runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: {} });
    const role = await prisma.userRole.create({
      data: { companyId: company.id, name: "Administrator", isSystemRole: true },
    });
    const user = await prisma.user.create({
      data: {
        companyId: company.id,
        roleId: role.id,
        firstName: "Ada",
        lastName: "Owner",
        email: `${randomUUID()}@example.test`,
        status: "active",
      },
    });
    return { company, role, user };
  });
  const admin = createMockUser({ ...seed.user, role: { ...seed.role, permissions: [] } });
  const run = <T>(fn: () => Promise<T>) => runWithTenant(admin, fn);
  const repo = createTestRecordRepo();
  const policy = new RecordAccessPolicy(
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
    repo,
  );
  const configurations = new RecordConfigurationService(repo);
  const calculations = new RecordCalculationService(repo);
  const background = { dispatch: () => Promise.resolve() };
  const apply = new ApplyRecordConfigurationInteractor(
    repo,
    policy,
    configurations,
    new RecordConfigurationWriter(repo, calculations, getWebhookPauseNotifier()),
    background,
  );
  const preview = new PreviewRecordConfigurationInteractor(repo, policy, configurations);
  const mutate = new MutateRecordInteractor(
    repo,
    policy,
    new RecordWriteService(repo, policy, calculations),
    background,
    new RecordTrashService(repo, calculations),
  );
  const worker = createTestRecordOperationService(repo, policy, configurations, getWebhookPauseNotifier());

  const compiled = compileSetupRecordModel(SetupPlanSchema.parse(agencyPlan), {
    setupId: randomUUID(),
    model: await run(() => repo.getModel()),
    labels: SETUP_LABELS,
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.issues));
  const setup = adjust(compiled.data);
  const previewed = await run(() => preview.invoke(setup));
  if (!previewed.ok || !previewed.data.valid) throw new Error(JSON.stringify(previewed));
  const references = new Map(previewed.data.references.map((entry) => [entry.reference, entry.id]));
  const applied = await run(() => apply.invoke(setup));
  if (!applied.ok || applied.data.status !== "completed") throw new Error(JSON.stringify(applied));

  const id = (reference: string) => {
    const found = references.get(reference);
    if (!found) throw new Error(`Unknown reference ${reference}`);
    return found;
  };
  const model = () => run(() => repo.getModel());
  const request = async (mutation: RecordMutation): Promise<MutateRecordInput> => ({
    expectedRevision: (await model()).revision,
    idempotencyKey: randomUUID(),
    mutation,
  });

  const setupTypes = (await model()).types;
  let staged = 0;
  const finish = async (result: { status: string; operationId?: string }) => {
    if (result.status !== "pending" || !result.operationId) return;
    staged += 1;
    const operationId = result.operationId;
    for (let step = 0; step < 400; step += 1) if ((await run(() => worker.advance(operationId))).done) break;
    const operation = await run(() => repo.getOperation(operationId));
    if (operation?.state !== "completed") throw new Error(`Operation ended as ${operation?.state}`);
  };
  const send = async (mutation: RecordMutation) => {
    const input = await request(mutation);
    const result = await run(() => mutate.invoke(input));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    await finish(result.data);
    return result.data;
  };
  const issues = async (operations: ConfigurationChange["operations"]) => {
    const change = { expectedRevision: (await model()).revision, idempotencyKey: randomUUID(), operations };
    const result = await run(() => preview.invoke(change));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.data.issues;
  };
  const configure = async (operations: ConfigurationChange["operations"]) => {
    const change = { expectedRevision: (await model()).revision, idempotencyKey: randomUUID(), operations };
    const result = await run(() => apply.invoke(change));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    await finish(result.data);
  };

  const fieldsOf = (fields: Fields) => fields.map(([key, value]) => ({ fieldId: id(`$field.${key}`), value }));
  const nameField = (list: string) => {
    const field = setupTypes.find((type) => type.id === id(`$list.${list}`))?.primaryFieldId;
    if (!field) throw new Error(`No name field in ${list}`);
    return field;
  };
  const creation = (list: string, fields: Fields = [], links: Link[] = []): RecordMutation => ({
    action: "create",
    typeId: id(`$list.${list}`),
    fields: [
      { fieldId: nameField(list), value: { kind: "text", value: `${list} ${randomUUID()}` } },
      ...fieldsOf(fields),
    ],
    links,
  });
  const refsOf = (list: string) => run(() => repo.getRecordRefsCompanyWide(id(`$list.${list}`), undefined, 1_000));
  const created = async (list: string, write: () => Promise<unknown>): Promise<RecordRef> => {
    const before = new Set((await refsOf(list)).map((ref) => ref.recordId));
    await write();
    const added = (await refsOf(list)).filter((ref) => !before.has(ref.recordId));
    if (added.length !== 1) throw new Error(`Expected one new record in ${list}, found ${added.length}`);
    return added[0];
  };
  const create = (list: string, fields: Fields = [], links: Link[] = []) =>
    created(list, () => send(creation(list, fields, links)));
  const stored = async (ref: RecordRef) => {
    const row = await run(() => repo.getRecordCompanyWide(ref));
    if (!row) throw new Error("Missing record");
    return row;
  };
  const exists = async (ref: RecordRef) => (await run(() => repo.getRecordCompanyWide(ref))) !== null;
  const result = async (ref: RecordRef, key: string): Promise<CalculatedValue> => {
    const field = (await model()).fields.find((candidate) => candidate.id === id(`$field.${key}`));
    if (!field) throw new Error(`Unknown field ${key}`);
    return decodeRecordValue(
      (await stored(ref)).values.find((value) => value.fieldId === field.id),
      field,
    );
  };
  const amount = async (ref: RecordRef, key: string) => {
    const value = await result(ref, key);
    return value.state === "value" && value.value.kind === "decimal" ? Number(value.value.value) : value.state;
  };
  type Update = Omit<Extract<RecordMutation, { action: "update" }>, "action" | "ref" | "expectedVersion" | "fields">;
  const changeOf = async (ref: RecordRef, fields: Fields, rest: Partial<Update> = {}): Promise<RecordMutation> => ({
    action: "update",
    ref,
    expectedVersion: (await stored(ref)).version,
    fields: fieldsOf(fields),
    ...rest,
  });
  const update = async (ref: RecordRef, fields: Fields, rest: Partial<Update> = {}) =>
    send(await changeOf(ref, fields, rest));

  const euro = (value: string): RecordScalar => ({ kind: "decimal", value, currency: "EUR" });
  const number = (value: string): RecordScalar => ({ kind: "decimal", value, currency: null });
  const offeringLink = (record: RecordRef): Link => ({
    relationId: id("$rel.lineItemOffering"),
    direction: "outgoing",
    record,
  });
  const dealLink = (record: RecordRef): Link => ({
    relationId: id("$rel.lineItemDeal"),
    direction: "outgoing",
    record,
  });

  return {
    companyId: seed.company.id,
    admin,
    as: runWithTenant,
    run,
    repo,
    id,
    model,
    request,
    send,
    issues,
    configure,
    creation,
    created,
    create,
    changeOf,
    nameField,
    update,
    stored,
    exists,
    result,
    amount,
    euro,
    number,
    offeringLink,
    dealLink,
    transaction: <T>(fn: () => Promise<T>) => run(() => runInTransaction(fn, { timeout: 120_000 })),
    stagedWrites: () => staged,
    offering: (price: string | null) => create("service", price === null ? [] : [["service.price", euro(price)]]),
    reprice: (offering: RecordRef, price: string) => update(offering, [["service.price", euro(price)]]),
    line: (deal: RecordRef, fields: Fields = [], offering?: RecordRef) =>
      create(
        "lineItem",
        [["lineItem.quantity", number("2")], ...fields],
        [dealLink(deal), ...(offering ? [offeringLink(offering)] : [])],
      ),
    swap: (from: RecordRef | null, to: RecordRef) => ({
      linkChanges: [
        ...(from ? [{ action: "unlink" as const, ...offeringLink(from) }] : []),
        { action: "link" as const, ...offeringLink(to) },
      ],
    }),
    unitPrice: (line: RecordRef) => amount(line, "lineItem.effectivePrice"),
    dealValue: (deal: RecordRef) => amount(deal, "deal.value"),
    cleanup: () => runWithoutTenant(() => prisma.company.deleteMany({ where: { id: seed.company.id } })),
  };
}

export type LinePriceWorkspace = Awaited<ReturnType<typeof createLinePriceWorkspace>>;
