import type { Action } from "@/generated/prisma";
import type { ConfigurationChange } from "@/features/records/configuration.schema";
import type { CalculatedValue, RecordRef, RecordScalar } from "@/features/records/record-model.schema";
import type { MutateRecordInput, RecordMutation } from "@/features/records/record-query.schema";

import { randomUUID } from "node:crypto";

import { PermissionService } from "@/core/base/permission.service";
import { runWithTenant, runWithoutTenant } from "@/core/decorators/tenant-context";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { getWebhookPauseNotifier } from "@/core/di";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";
import { ApplyRecordConfigurationInteractor } from "@/features/records/apply-record-configuration.interactor";
import { RecordConfigurationService } from "@/features/records/configuration.service";
import { GetRecordInteractor } from "@/features/records/get-record.interactor";
import { MutateRecordInteractor } from "@/features/records/mutate-record.interactor";
import { PreviewRecordConfigurationInteractor } from "@/features/records/preview-record-configuration.interactor";
import { RecordAccessPolicy } from "@/features/records/record-access";
import { RecordCalculationService } from "@/features/records/record-calculation.service";
import { RecordConfigurationWriter } from "@/features/records/record-configuration-writer";
import { decodeRecordValue } from "@/features/records/record-storage";
import { RecordTrashService } from "@/features/records/record-trash.service";
import { RecordWriteService } from "@/features/records/record-write.service";
import { PrismaUserRepo } from "@/features/user/prisma-user.repository";
import { prisma } from "@/prisma/db";
import { createMockUser } from "@/tests/helpers/mock-user";
import { createTestRecordOperationService, createTestRecordRepo } from "@/tests/helpers/record-repository";

import { compileSetupRecordModel } from "../setup-model-compiler";
import { SetupPlanSchema } from "../setup-plan.schema";
import { SETUP_LABELS } from "./setup-harness";
import { agencyPlan } from "./setup-plan-fixtures";

type Fields = Array<[key: string, value: RecordScalar | null]>;
type Link = { relationId: string; direction: "outgoing" | "incoming"; record: RecordRef };
type Update = Omit<Extract<RecordMutation, { action: "update" }>, "action" | "ref" | "expectedVersion" | "fields">;

async function seedCompany() {
  return runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: {} });
    const user = async (name: string, isSystemRole: boolean) => {
      const role = await prisma.userRole.create({ data: { companyId: company.id, name, isSystemRole } });
      const row = await prisma.user.create({
        data: {
          companyId: company.id,
          roleId: role.id,
          firstName: name,
          lastName: "Test",
          email: `${randomUUID()}@example.test`,
          status: "active",
        },
      });
      return createMockUser({ ...row, role: { ...role, permissions: [] } });
    };
    return {
      companyId: company.id,
      admin: await user("Administrator", true),
      member: await user("Member", false),
    };
  });
}

async function openCompany() {
  const seed = await seedCompany();
  const repo = createTestRecordRepo();
  const policy = new RecordAccessPolicy(
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
    repo,
  );
  const configurations = new RecordConfigurationService(repo);
  const calculations = new RecordCalculationService(repo);
  const background = { dispatch: () => Promise.resolve() };
  return {
    ...seed,
    repo,
    run: <T>(fn: () => Promise<T>) => runWithTenant(seed.admin, fn),
    read: new GetRecordInteractor(repo, policy),
    preview: new PreviewRecordConfigurationInteractor(repo, policy, configurations),
    apply: new ApplyRecordConfigurationInteractor(
      repo,
      policy,
      configurations,
      new RecordConfigurationWriter(repo, calculations, getWebhookPauseNotifier()),
      background,
    ),
    mutate: new MutateRecordInteractor(
      repo,
      policy,
      new RecordWriteService(repo, policy, calculations),
      background,
      new RecordTrashService(repo, calculations),
    ),
    worker: createTestRecordOperationService(repo, policy, configurations, getWebhookPauseNotifier()),
  };
}

async function setUpWorkspace(adjust: (change: ConfigurationChange) => ConfigurationChange) {
  const company = await openCompany();
  const { run, repo, preview, apply, mutate, worker } = company;
  const model = () => run(() => repo.getModel());
  const compiled = compileSetupRecordModel(SetupPlanSchema.parse(agencyPlan), {
    setupId: randomUUID(),
    model: await model(),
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
  const request = async (mutation: RecordMutation): Promise<MutateRecordInput> => ({
    expectedRevision: (await model()).revision,
    idempotencyKey: randomUUID(),
    mutation,
  });
  const change = async (operations: ConfigurationChange["operations"]): Promise<ConfigurationChange> => ({
    expectedRevision: (await model()).revision,
    idempotencyKey: randomUUID(),
    operations,
  });
  let staged = 0;
  const finish = async (result: { status: string; operationId?: string }) => {
    if (result.status !== "pending" || !result.operationId) return;
    staged += 1;
    const operationId = result.operationId;
    for (let step = 0; step < 400; step += 1) if ((await run(() => worker.advance(operationId))).done) break;
    const operation = await run(() => repo.getOperation(operationId));
    if (operation?.state !== "completed") throw new Error(`Operation ended as ${operation?.state}`);
  };
  return {
    ...company,
    id,
    model,
    request,
    stagedWrites: () => staged,
    send: async (mutation: RecordMutation) => {
      const input = await request(mutation);
      const result = await run(() => mutate.invoke(input));
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      await finish(result.data);
      return result.data;
    },
    issues: async (operations: ConfigurationChange["operations"]) => {
      const input = await change(operations);
      const result = await run(() => preview.invoke(input));
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data.issues;
    },
    configure: async (operations: ConfigurationChange["operations"]) => {
      const input = await change(operations);
      const result = await run(() => apply.invoke(input));
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      await finish(result.data);
    },
  };
}

/**
 * A workspace as the guided setup builds it, with offerings, deals and line items. Callers mock `@/env` and
 * `next-intl/server` the way the record database tests do.
 */
export async function createLinePriceWorkspace(
  adjust: (change: ConfigurationChange) => ConfigurationChange = (change) => change,
) {
  const workspace = await setUpWorkspace(adjust);
  const { companyId, run, repo, id, model, send } = workspace;
  const setupTypes = (await model()).types;
  const fieldsOf = (fields: Fields) => fields.map(([key, value]) => ({ fieldId: id(`$field.${key}`), value }));
  const nameField = (list: string) => {
    const field = setupTypes.find((type) => type.id === id(`$list.${list}`))?.primaryFieldId;
    if (!field) throw new Error(`No name field in ${list}`);
    return field;
  };
  const creation = (list: string, fields: Fields = [], links: Link[] = []) => ({
    action: "create" as const,
    typeId: id(`$list.${list}`),
    fields: [
      { fieldId: nameField(list), value: { kind: "text" as const, value: `${list} ${randomUUID()}` } },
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
  const result = async (ref: RecordRef, key: string): Promise<CalculatedValue> => {
    const field = (await model()).fields.find((candidate) => candidate.id === id(`$field.${key}`));
    if (!field) throw new Error(`Unknown field ${key}`);
    return decodeRecordValue(
      (await stored(ref)).values.find((value) => value.fieldId === field.id),
      field,
    );
  };
  const shown = (value: CalculatedValue) =>
    value.state === "value" && value.value.kind === "decimal" ? Number(value.value.value) : value.state;
  const amount = async (ref: RecordRef, key: string) => shown(await result(ref, key));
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
  const outgoing = (relation: string, record: RecordRef): Link => ({
    relationId: id(`$rel.${relation}`),
    direction: "outgoing",
    record,
  });
  const offeringLink = (record: RecordRef) => outgoing("lineItemOffering", record);
  const dealLink = (record: RecordRef) => outgoing("lineItemDeal", record);
  const change = (action: "link" | "unlink", record: RecordRef) => ({ action, ...offeringLink(record) });

  return {
    ...workspace,
    as: runWithTenant,
    creation,
    created,
    create,
    changeOf,
    nameField,
    update,
    stored,
    exists: async (ref: RecordRef) => (await run(() => repo.getRecordCompanyWide(ref))) !== null,
    result,
    amount,
    euro,
    number,
    offeringLink,
    dealLink,
    change,
    transaction: <T>(fn: () => Promise<T>) => run(() => runInTransaction(fn, { timeout: 120_000 })),
    grantMember: (list: string, actions: Action[]) => {
      const roleId = workspace.member.roleId;
      if (!roleId) throw new Error("The member has no role");
      return run(() => runInTransaction(() => repo.setGrants(id(`$list.${list}`), [{ roleId, actions }])));
    },
    memberSees: async (ref: RecordRef, key: string) => {
      const record = await runWithTenant(workspace.member, () => workspace.read.invoke(ref));
      if (!record.ok) throw new Error(JSON.stringify(record.error));
      const value = record.data.fields.find((field) => field.fieldId === id(`$field.${key}`))?.result;
      return value ? shown(value) : null;
    },
    offering: (price: string | null) => create("service", price === null ? [] : [["service.price", euro(price)]]),
    reprice: (offering: RecordRef, price: string) => update(offering, [["service.price", euro(price)]]),
    line: (deal: RecordRef, fields: Fields = [], offering?: RecordRef) =>
      create(
        "lineItem",
        [["lineItem.quantity", number("2")], ...fields],
        [dealLink(deal), ...(offering ? [offeringLink(offering)] : [])],
      ),
    swap: (from: RecordRef | null, to: RecordRef) => ({
      linkChanges: [...(from ? [change("unlink", from)] : []), change("link", to)],
    }),
    unitPrice: (line: RecordRef) => amount(line, "lineItem.effectivePrice"),
    dealValue: (deal: RecordRef) => amount(deal, "deal.value"),
    cleanup: () => runWithoutTenant(() => prisma.company.deleteMany({ where: { id: companyId } })),
  };
}

export type LinePriceWorkspace = Awaited<ReturnType<typeof createLinePriceWorkspace>>;
