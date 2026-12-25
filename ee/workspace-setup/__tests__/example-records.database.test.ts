import type { RecordRef, RecordScalar } from "@/features/records/record-model.schema";
import type { RecordMutation } from "@/features/records/record-query.schema";
import type { TenantUser } from "@/features/user/user.schema";
import type { Action } from "@/generated/prisma";

import { randomUUID } from "node:crypto";

import { afterAll, expect, it, vi } from "vitest";

import { describeDatabase } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";
import { runInCausation } from "@/core/decorators/causation-context";
import { recordInvariant } from "@/features/records/record-invariant";
import { setupIdempotencyKey } from "@/features/workspace-setup/setup-references";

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
vi.mock("@/core/utils/background-task.service", () => ({
  BackgroundTaskService: class {
    dispatch = () => Promise.resolve();
    dispatchTracked = () => Promise.resolve(randomUUID());
  },
}));

const { prisma } = await import("@/prisma/db");
const { runWithTenant, runWithoutTenant } = await import("@/core/decorators/tenant-context");
const di = await import("@/core/di");
const { presetId } = await import("@/features/records/crm-preset");
const { createTestRecordRepo, initializeStarterRecordModel } = await import("@/tests/helpers/record-repository");

const companies: string[] = [];
const text = (value: string): RecordScalar => ({ kind: "text", value });
const euros = (value: string): RecordScalar => ({ kind: "decimal", value, currency: "EUR" });
const count = (value: string): RecordScalar => ({ kind: "decimal", value, currency: null });

type NewRecord = {
  fields: Record<string, RecordScalar>;
  links?: Array<[relation: string, target: RecordRef]>;
  key?: string;
};

async function workspace() {
  const seed = await runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: {} });
    companies.push(company.id);
    await prisma.subscription.create({ data: { companyId: company.id, status: "active", plan: "business" } });
    const roles = {
      owner: await prisma.userRole.create({
        data: { companyId: company.id, name: "Administrator", isSystemRole: true },
      }),
      member: await prisma.userRole.create({ data: { companyId: company.id, name: "Member" } }),
    };
    const user = (roleId: string) =>
      prisma.user.create({
        data: {
          companyId: company.id,
          roleId,
          firstName: "Ada",
          lastName: "Example",
          email: `${randomUUID()}@example.test`,
          status: "active",
        },
      });
    return { company, roles, owner: await user(roles.owner.id), member: await user(roles.member.id) };
  });
  const companyId = seed.company.id;
  const owner = createMockUser({ ...seed.owner, role: { ...seed.roles.owner, permissions: [] } });
  const member = createMockUser({ ...seed.member, role: { ...seed.roles.member, permissions: [] } });
  const id = (key: string) => presetId(companyId, key);
  const as = <T>(user: TenantUser, fn: () => Promise<T>) => runWithTenant(user, fn);
  const run = <T>(fn: () => Promise<T>) => as(owner, fn);
  await run(() => initializeStarterRecordModel());

  const mutate = (mutation: RecordMutation, key: string = randomUUID()) =>
    run(async () => {
      const { revision } = await createTestRecordRepo().getModel();
      const result = await di
        .getMutateRecordInteractor()
        .invoke({ expectedRevision: revision, idempotencyKey: key, mutation });
      if (!result.ok) throw new Error(JSON.stringify(result.error.issues));
      if (result.data.status !== "completed") throw new Error("The write did not finish at once.");
      return result.data;
    });
  const version = async (ref: RecordRef) =>
    recordInvariant(await run(() => createTestRecordRepo().getRecordCompanyWide(ref))).version;
  const create = async (type: string, { fields, links = [], key }: NewRecord): Promise<RecordRef> => {
    const known = new Set(await runWithoutTenant(() => recordIds(companyId)));
    await mutate(
      {
        action: "create",
        typeId: id(type),
        fields: Object.entries(fields).map(([field, value]) => ({ fieldId: id(field), value })),
        links: links.map(([relation, record]) => ({ relationId: id(relation), direction: "outgoing", record })),
      },
      key,
    );
    const recordId = (await runWithoutTenant(() => recordIds(companyId))).find((candidate) => !known.has(candidate));
    return { typeId: id(type), recordId: recordInvariant(recordId) };
  };
  const update = async (ref: RecordRef, field: string, value: RecordScalar) =>
    mutate({
      action: "update",
      ref,
      expectedVersion: await version(ref),
      fields: [{ fieldId: id(field), value }],
    });
  const link = (action: "link" | "unlink", relation: string, source: RecordRef, target: RecordRef) =>
    mutate({ action, relationId: id(relation), source, target });
  const trash = async (ref: RecordRef) => mutate({ action: "delete", ref, expectedVersion: await version(ref) });

  const removable = async (user = owner) => {
    const result = await as(user, () => di.getGetExampleRecordsNoticeInteractor().invoke());
    if (!result.ok) throw new Error(JSON.stringify(result.error.issues));
    return result.data?.removable ?? null;
  };
  const remove = async (user = owner) => {
    const result = await as(user, () => di.getRemoveExampleRecordsInteractor().invoke());
    if (!result.ok) throw new Error(JSON.stringify(result.error.issues));
    return result.data;
  };
  const restore = async (batchId: string) => {
    const result = await run(() => di.getRestoreTrashInteractor().invoke({ batchId }));
    if (!result.ok) throw new Error(JSON.stringify(result.error.issues));
  };
  const allow = (type: string, actions: Action[]) =>
    runWithoutTenant(() =>
      prisma.recordTypeGrant.create({
        data: { companyId, typeId: id(type), roleId: seed.roles.member.id, actions },
      }),
    );
  return {
    companyId,
    owner,
    member,
    id,
    run,
    mutate,
    create,
    update,
    link,
    trash,
    removable,
    remove,
    restore,
    allow,
    live: async (refs: RecordRef[]) => {
      const ids = new Set(await runWithoutTenant(() => recordIds(companyId)));
      return refs.filter((ref) => ids.has(ref.recordId));
    },
  };
}

async function recordIds(companyId: string) {
  const rows = await prisma.crmRecord.findMany({ where: { companyId, deletedAt: null }, select: { id: true } });
  return rows.map((row) => row.id);
}

async function workspaceWithExamples() {
  const ws = await workspace();
  const setupId = randomUUID();
  const setupKey = (part: string) => setupIdempotencyKey(setupId, part);
  const organization = await ws.create("organization", {
    fields: { "organization.name": text("Example company") },
    key: setupKey("sample:organization:1"),
  });
  const contact = await ws.create("contact", {
    fields: { "contact.firstName": text("Example"), "contact.lastName": text("Person") },
    links: [["contact.organizations", organization]],
    key: setupKey("sample:contact:1"),
  });
  const deal = await ws.create("deal", {
    fields: { "deal.name": text("Example deal") },
    links: [
      ["deal.contacts", contact],
      ["deal.organizations", organization],
    ],
    key: setupKey("sample:deal:1"),
  });
  const service = await ws.create("service", {
    fields: { "service.name": text("Example service"), "service.amount": euros("100") },
    key: setupKey("sample:service:1"),
  });
  const lineItem = await ws.create("lineItem", {
    fields: { "lineItem.quantity": count("2") },
    links: [
      ["lineItem.deal", deal],
      ["lineItem.service", service],
    ],
    key: setupKey(`lineItem:${deal.recordId}`),
  });
  const examples = { organization, contact, deal, service };
  await runWithoutTenant(() =>
    prisma.workspaceSetup.create({
      data: {
        id: setupId,
        companyId: ws.companyId,
        userId: ws.owner.id,
        status: "completed",
        created: { sampleRecords: Object.values(examples) },
      },
    }),
  );
  return { ...ws, examples, lineItem, all: [...Object.values(examples), lineItem] };
}

async function workspaceWithOwnRecord() {
  const ws = await workspaceWithExamples();
  const own = await ws.create("contact", {
    fields: { "contact.firstName": text("Own"), "contact.lastName": text("Contact") },
  });
  return { ...ws, own };
}

describeDatabase("removing the example records of the setup", { timeout: 60_000 }, () => {
  afterAll(async () => {
    await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: { in: companies } } }));
  });

  it("counts the examples once the first own record exists", async () => {
    const ws = await workspaceWithExamples();
    expect(await ws.removable()).toBe(0);
    await ws.create("organization", { fields: { "organization.name": text("Own company") } });
    expect(await ws.removable()).toBe(4);
  });

  it("says nothing in a workspace without examples", async () => {
    const ws = await workspace();
    const own = await ws.create("organization", { fields: { "organization.name": text("Own company") } });
    expect(await ws.removable()).toBeNull();
    expect(await ws.remove()).toEqual({ removed: 0 });
    expect(await ws.live([own])).toEqual([own]);
  });

  it("moves the unchanged examples to the trash in one go and brings them back with their links", async () => {
    const ws = await workspaceWithOwnRecord();
    const removed = await ws.remove();
    expect(removed).toEqual({ removed: 4, trashBatchId: expect.any(String) });
    expect(await ws.live([...ws.all, ws.own])).toEqual([ws.own]);
    const trashed = await runWithoutTenant(() =>
      prisma.trashItem.findMany({ where: { companyId: ws.companyId }, select: { targetId: true, batchId: true } }),
    );
    expect(trashed.map((item) => item.targetId).sort()).toEqual(
      Object.values(ws.examples)
        .map((ref) => ref.recordId)
        .sort(),
    );
    expect(new Set(trashed.map((item) => item.batchId))).toEqual(new Set([removed.trashBatchId]));
    expect(await ws.removable()).toBeNull();
    expect(await ws.remove()).toEqual({ removed: 0 });

    await ws.restore(recordInvariant(removed.trashBatchId));
    expect(await ws.live(ws.all)).toEqual(ws.all);
    const { deal, contact, organization } = ws.examples;
    const linked = await ws.run(() => createTestRecordRepo().getLinksCompanyWide(deal));
    expect(linked.map((link) => link.relationId).sort()).toEqual(
      [ws.id("deal.contacts"), ws.id("deal.organizations"), ws.id("lineItem.deal")].sort(),
    );
    expect(linked.map((link) => link.target.recordId)).toEqual(
      expect.arrayContaining([contact.recordId, organization.recordId]),
    );
    expect(await ws.removable()).toBe(4);
  });

  it("removes them once when two members do it at the same time", async () => {
    const ws = await workspaceWithOwnRecord();
    const results = await Promise.all([ws.remove(), ws.remove()]);
    expect(results.map((result) => result.removed).sort()).toEqual([0, 4]);
    expect(await ws.live([...ws.all, ws.own])).toEqual([ws.own]);
  });

  it("keeps an example whose field somebody changed", async () => {
    const ws = await workspaceWithOwnRecord();
    await ws.update(ws.examples.contact, "contact.firstName", text("Real"));
    expect(await ws.removable()).toBe(3);
    expect(await ws.remove()).toMatchObject({ removed: 3 });
    expect(await ws.live([...ws.all, ws.own])).toEqual([ws.examples.contact, ws.own]);
    expect(await ws.removable()).toBe(0);
    expect(await ws.remove()).toEqual({ removed: 0 });
  });

  it("keeps a changed example even when the old value came back", async () => {
    const ws = await workspaceWithOwnRecord();
    await ws.update(ws.examples.contact, "contact.firstName", text("Real"));
    await ws.update(ws.examples.contact, "contact.firstName", text("Example"));
    expect(await ws.removable()).toBe(3);
  });

  it("does not take a value that was only recalculated for a change", async () => {
    const ws = await workspaceWithOwnRecord();
    await ws.update(ws.examples.service, "service.amount", euros("250"));
    const total = () =>
      runWithoutTenant(() =>
        prisma.recordValue.findFirst({
          where: {
            companyId: ws.companyId,
            recordId: ws.examples.deal.recordId,
            fieldId: ws.id("deal.totalValue"),
          },
        }),
      );
    expect(Number((await total())?.decimalValue)).toBe(500);
    expect(await ws.remove()).toMatchObject({ removed: 3 });
    expect(await ws.live(ws.all)).toEqual([ws.examples.service]);
  });

  it("keeps the example whose line items changed, with everything its line items need", async () => {
    const edited = await workspaceWithOwnRecord();
    await edited.update(edited.lineItem, "lineItem.quantity", count("7"));
    expect(await edited.remove()).toMatchObject({ removed: 2 });
    const { deal, service } = edited.examples;
    expect(await edited.live(edited.all)).toEqual([deal, service, edited.lineItem]);

    const extended = await workspaceWithOwnRecord();
    const added = await extended.create("lineItem", {
      fields: { "lineItem.quantity": count("1") },
      links: [
        ["lineItem.deal", extended.examples.deal],
        ["lineItem.service", extended.examples.service],
      ],
    });
    expect(await extended.removable()).toBe(2);
    await extended.remove();
    expect(await extended.live([...extended.all, added])).toEqual([
      extended.examples.deal,
      extended.examples.service,
      extended.lineItem,
      added,
    ]);

    const shortened = await workspaceWithOwnRecord();
    await shortened.trash(shortened.lineItem);
    expect(await shortened.remove()).toMatchObject({ removed: 3 });
    expect(await shortened.live(shortened.all)).toEqual([shortened.examples.deal]);
  });

  it("keeps an example an own record is linked to, and the link", async () => {
    const ws = await workspaceWithOwnRecord();
    const { organization, contact } = ws.examples;
    const ownDeal = await ws.create("deal", {
      fields: { "deal.name": text("Own deal") },
      links: [["deal.contacts", contact]],
    });
    await ws.link("link", "contact.organizations", ws.own, organization);
    expect(await ws.removable()).toBe(2);
    expect(await ws.remove()).toMatchObject({ removed: 2 });
    expect(await ws.live([...ws.all, ws.own, ownDeal])).toEqual([organization, contact, ws.own, ownDeal]);
    const links = await ws.run(() => createTestRecordRepo().getLinksCompanyWide(ownDeal));
    expect(links.map((link) => link.target)).toEqual([contact]);
  });

  it("removes an example again when its last own link is gone", async () => {
    const ws = await workspaceWithOwnRecord();
    await ws.link("link", "contact.organizations", ws.own, ws.examples.organization);
    expect(await ws.removable()).toBe(3);
    await ws.link("unlink", "contact.organizations", ws.own, ws.examples.organization);
    expect(await ws.removable()).toBe(4);
  });

  it("keeps both examples when somebody unlinked or linked them", async () => {
    const ws = await workspaceWithOwnRecord();
    const { contact, organization } = ws.examples;
    await ws.link("unlink", "contact.organizations", contact, organization);
    expect(await ws.remove()).toMatchObject({ removed: 2 });
    expect(await ws.live(ws.all)).toEqual([organization, contact]);
  });

  it("does not count the neighbours of an example somebody deleted as changed", async () => {
    const ws = await workspaceWithOwnRecord();
    const { trashBatchId } = await ws.trash(ws.examples.contact);
    expect(await ws.removable()).toBe(3);
    await ws.restore(recordInvariant(trashBatchId));
    expect(await ws.removable()).toBe(4);
  });

  it("ignores what an automation rule writes on its own", async () => {
    const ws = await workspaceWithOwnRecord();
    await runInCausation({ ruleChain: [randomUUID()] }, () =>
      ws.update(ws.examples.deal, "deal.name", text("Named by a rule")),
    );
    expect(await ws.removable()).toBe(4);
  });

  it("keeps an example that is part of a conversation", async () => {
    const ws = await workspaceWithOwnRecord();
    await runWithoutTenant(async () => {
      const account = await prisma.connectedAccount.create({
        data: {
          companyId: ws.companyId,
          userId: ws.owner.id,
          unipileAccountId: randomUUID(),
          provider: "google",
          status: "ok",
        },
      });
      const thread = await prisma.messagingThread.create({
        data: {
          companyId: ws.companyId,
          connectedAccountId: account.id,
          unipileThreadId: randomUUID(),
          provider: "google",
        },
      });
      await prisma.messagingThreadRecordLink.create({
        data: { companyId: ws.companyId, threadId: thread.id, ...ws.examples.contact },
      });
    });
    expect(await ws.remove()).toMatchObject({ removed: 3 });
    expect(await ws.live(ws.all)).toEqual([ws.examples.contact]);
  });

  it("offers and removes only what the member may see and delete", async () => {
    const ws = await workspaceWithOwnRecord();
    expect(await ws.removable(ws.member)).toBe(0);
    expect(await ws.remove(ws.member)).toEqual({ removed: 0 });
    await ws.allow("contact", ["readAll", "delete"]);
    await ws.allow("organization", ["readAll"]);
    await ws.allow("deal", ["readOwn", "delete"]);
    expect(await ws.removable(ws.member)).toBe(1);
    expect(await ws.remove(ws.member)).toMatchObject({ removed: 1 });
    const { contact, ...others } = ws.examples;
    expect(await ws.live([contact, ...Object.values(others), ws.lineItem, ws.own])).toEqual([
      ...Object.values(others),
      ws.lineItem,
      ws.own,
    ]);
    expect(await ws.removable()).toBe(3);
  });

  it("stays inside its workspace", async () => {
    const [first, second] = [await workspaceWithOwnRecord(), await workspaceWithOwnRecord()];
    expect(await first.remove()).toMatchObject({ removed: 4 });
    expect(await second.live([...second.all, second.own])).toEqual([...second.all, second.own]);
    expect(await second.removable()).toBe(4);
  });
});
