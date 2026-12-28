import { randomUUID } from "node:crypto";

import { NextRequest } from "next/server";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConfigurationChange } from "@/features/records/configuration.schema";
import type { RecordModel } from "@/features/records/record-model.schema";

import { runWithTenant } from "@/core/decorators/tenant-context";
import {
  getGetRecordActivitiesInteractor,
  getPurgeCompanyTrashInteractor,
  getQueryRecordMeasureInteractor,
} from "@/core/di";
import { RecordMeasureSchema } from "@/features/records/record-measure.schema";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createApiKeyTenant } from "@/tests/helpers/api-key-tenant-fixture";
import { bindFixtureCredentials } from "@/tests/helpers/bind-fixture-credentials";
import { createMockUser } from "@/tests/helpers/mock-user";
import { initializeStarterRecordModel } from "@/tests/helpers/record-repository";

const requestHeaders = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return new AsyncLocalStorage<Headers>();
});

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(requestHeaders.getStore() ?? new Headers()),
  cookies: () =>
    Promise.resolve({ get: () => undefined, getAll: () => [], set: () => undefined, delete: () => undefined }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: async (namespace?: string) => {
    const [{ createTranslator }, { default: messages }] = await Promise.all([
      import("next-intl"),
      import("@/i18n/locales/en.json"),
    ]);
    return createTranslator({ locale: "en", messages, namespace: namespace as never });
  },
}));

import { POST as applyModel } from "../apply/route";
import { POST as readModel } from "../read/route";
import { POST as updateMember } from "../../members/update/route";
import { POST as exportRecords } from "../../records/export/route";
import { POST as mutateRecord } from "../../records/mutate/route";
import { POST as queryRecords } from "../../records/query/route";
import { POST as deletePermanently } from "../../trash/delete-permanently/route";
import { POST as previewTrash } from "../../trash/preview/route";
import { POST as queryTrash } from "../../trash/query/route";
import { POST as restoreTrash } from "../../trash/restore/route";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

type Handler = (request: NextRequest) => Promise<Response>;
type Operations = ConfigurationChange["operations"];
type Action = "create" | "readOwn" | "readAll" | "update" | "delete";
type Member = { userId: string; apiKey: string };
type Ref = { typeId: string; recordId: string };
type Result = { state: string; value?: { value: string } };

const RESTRICTED = "restricted";
const PRICES = { "Order A": "101", "Order B": "202", "Order V": "303", "Order M": "505" };
const EVERYTHING = PRICES;
const NOTHING = {
  "Order A": RESTRICTED,
  "Order B": RESTRICTED,
  "Order V": RESTRICTED,
  "Order M": RESTRICTED,
};
const OFFERINGS_ONLY = { ...EVERYTHING, "Order M": RESTRICTED };
const OWN_ONLY = { ...NOTHING, "Order A": "101", "Order V": "303" };

async function call<T = Record<string, unknown>>(handler: Handler, member: Member, body: unknown) {
  const headers = new Headers({ "content-type": "application/json", "x-api-key": member.apiKey });
  const response = await requestHeaders.run(headers, () =>
    handler(
      new NextRequest("http://localhost:4000/api/v1/model", { method: "POST", headers, body: JSON.stringify(body) }),
    ),
  );
  return { status: response.status, body: (await response.json()) as T };
}

describeDatabase("a value saved from a record of another list", { timeout: 180_000 }, () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  let tenant: Awaited<ReturnType<typeof createApiKeyTenant>>;
  let admin: Member;
  let all: Member;
  let own: Member;
  let none: Member;
  let lead: Member;
  let roles: { all: string; own: string; none: string; lead: string };
  let ids: Record<string, string>;
  let sources: Record<"offeringA" | "offeringB" | "variant" | "budget", Ref>;

  const model = async () => {
    const read = await call<RecordModel>(readModel, admin, {});
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    return read.body;
  };
  const apply = async (member: Member, operations: Operations) =>
    call<{ references: Array<{ reference: string; id: string }>; trashBatchId?: string }>(applyModel, member, {
      expectedRevision: (await model()).revision,
      idempotencyKey: `k-${randomUUID()}`,
      operations,
    });
  const applied = async (member: Member, operations: Operations) => {
    const result = await apply(member, operations);
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    return result.body;
  };
  const newList = (reference: string, embedded = false): Operations[number] => ({
    operation: "createType",
    reference,
    label: reference,
    pluralLabel: `${reference} list`,
    description: "",
    icon: "list",
    embedded,
    accessPresetId: null,
  });
  const newRelationship = (id: string, sourceTypeId: string, targetTypeId: string, below = false) => ({
    operation: "putRelationship" as const,
    relationship: {
      id,
      sourceTypeId,
      targetTypeId,
      sourceLabel: `Source ${id.slice(1)}`,
      targetLabel: `Target ${id.slice(1)}`,
      sourceCardinality: below ? ("one" as const) : ("many" as const),
      targetCardinality: "many" as const,
      onSourceDelete: "unlink" as const,
      onTargetDelete: below ? ("cascade" as const) : ("unlink" as const),
      messagesOnSource: false,
      messagesOnTarget: false,
    },
  });
  const amount = (id: string, typeId: string): Operations[number] => ({
    operation: "putField",
    field: {
      id,
      typeId,
      label: "Amount",
      valueType: "number",
      required: false,
      behavior: { kind: "input" },
      options: [],
      position: 1,
    },
  });
  const sum = (relationId: string, fieldId: string) => ({
    kind: "related" as const,
    relationId,
    direction: "outgoing" as const,
    reducer: "sum" as const,
    expression: { kind: "field" as const, fieldId },
  });
  const add = (...terms: unknown[]) => ({ kind: "operation", operator: "add", arguments: terms });
  const price = (id: string, typeId: string, behavior: unknown, label = "Price") =>
    ({
      operation: "putField",
      field: { id, typeId, label, valueType: "number", required: false, behavior, options: [], position: 1 },
    }) as Operations[number];
  const grant = (typeId: string, entries: Array<[roleId: string, actions: Action[]]>): Operations[number] => ({
    operation: "setTypeGrants",
    typeId,
    grants: entries.map(([roleId, actions]) => ({ roleId, actions })),
  });
  const mutate = async (member: Member, mutation: unknown) =>
    call<{ refs: Ref[]; trashBatchId?: string }>(mutateRecord, member, {
      expectedRevision: (await model()).revision,
      idempotencyKey: `k-${randomUUID()}`,
      mutation,
    });
  const mutated = async (mutation: unknown) => {
    const result = await mutate(admin, mutation);
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    return result.body;
  };
  const create = async (list: string, name: string, value: string | null, links: unknown[] = [], assigned?: string) => {
    const typeId = ids[list];
    const { refs } = await mutated({
      action: "create",
      typeId,
      fields: [
        { fieldId: ids[`${list}.name`], value: { kind: "text", value: name } },
        ...(value === null
          ? []
          : [{ fieldId: ids[`${list}Amount`], value: { kind: "decimal", value, currency: null } }]),
      ],
      links,
      ...(assigned ? { assignedUserIds: [assigned] } : {}),
    });
    const ref = refs.find((candidate) => candidate.typeId === typeId);
    if (!ref) throw new Error("The record is missing");
    return ref;
  };
  const to = (relationId: string, record: Ref) => ({ relationId, direction: "outgoing", record });
  const orders = (member: Member, rest: Record<string, unknown> = {}) =>
    call<{ total: number; records: Array<{ fields: Array<{ fieldId: string; result: Result }> }> }>(
      queryRecords,
      member,
      { typeId: ids.orders, page: 1, pageSize: 25, ...rest },
    );
  const prices = async (member: Member) => {
    const { status, body } = await orders(member);
    expect(status, JSON.stringify(body)).toBe(200);
    return Object.fromEntries(
      body.records.map(({ fields }) => {
        const result = (id: string) => fields.find((field) => field.fieldId === id)?.result;
        const shown = result(ids.price);
        return [result(ids["orders.name"])?.value?.value, shown?.value?.value ?? shown?.state];
      }),
    );
  };
  const everybodySees = async () => ({
    admin: await prices(admin),
    all: await prices(all),
    own: await prices(own),
    none: await prices(none),
  });
  const asBefore = { admin: EVERYTHING, all: OFFERINGS_ONLY, own: OWN_ONLY, none: NOTHING };
  const moveListToTrash = async (typeId: string) =>
    (await applied(admin, [{ operation: "delete", target: { kind: "type", id: typeId } }])).trashBatchId;
  const deleteBatchForGood = async (batchId: string | undefined) => {
    const listed = await call<{ items: Array<{ id: string; batchId: string }> }>(queryTrash, admin, {});
    const itemIds = listed.body.items.filter((entry) => entry.batchId === batchId).map((entry) => entry.id);
    const preview = await call<{ impactHash: string }>(previewTrash, admin, { itemIds });
    const deleted = await call(deletePermanently, admin, {
      itemIds,
      expectedImpactHash: preview.body.impactHash,
    });
    expect(deleted, JSON.stringify(deleted.body)).toMatchObject({
      status: 200,
      body: { failedItemIds: [], pendingItemIds: [] },
    });
  };
  const deleteAfterThirtyDays = async () => {
    const now = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000).toISOString();
    expect(
      await getPurgeCompanyTrashInteractor().invoke({ companyId: tenant.companyId, now, after: null }),
    ).toMatchObject({ pending: 0, failed: 0 });
  };
  const version = async (ref: Ref) =>
    (
      await client.query<{ version: number }>(
        'SELECT "version" FROM "CrmRecord" WHERE "companyId" = $1 AND "typeId" = $2 AND "id" = $3',
        [tenant.companyId, ref.typeId, ref.recordId],
      )
    ).rows[0]?.version;
  const deleteRecord = async (ref: Ref, permanent: boolean) =>
    (await mutated({ action: "delete", ref, expectedVersion: await version(ref), permanent })).trashBatchId;
  const listExists = async (typeId: string) =>
    (
      await client.query('SELECT 1 FROM "RecordTypeDefinition" WHERE "companyId" = $1 AND "id" = $2', [
        tenant.companyId,
        typeId,
      ])
    ).rowCount === 1;

  beforeAll(() => client.connect());
  afterAll(() => client.end());

  beforeEach(async () => {
    const api: [string, string] = ["api", "readAll"];
    const history: [string, string] = ["activityLog", "readAll"];
    tenant = await createApiKeyTenant(client, [
      { label: "sources-admin", systemRole: true },
      { label: "sources-all", systemRole: false, permissions: [api, history] },
      { label: "sources-own", systemRole: false, permissions: [api] },
      { label: "sources-none", systemRole: false, permissions: [api, history] },
      {
        label: "sources-lead",
        systemRole: false,
        permissions: [
          api,
          history,
          ["users", "create"],
          ["users", "update"],
          ["users", "readAll"],
          ["dataModel", "update"],
        ],
      },
    ]);
    [admin, all, own, none, lead] = tenant.members;
    const stored = await client.query<{ id: string; roleId: string }>(
      'SELECT "id", "roleId" FROM "User" WHERE "companyId" = $1',
      [tenant.companyId],
    );
    const roleOf = (member: Member) => stored.rows.find((row) => row.id === member.userId)?.roleId ?? "";
    roles = { all: roleOf(all), own: roleOf(own), none: roleOf(none), lead: roleOf(lead) };
    await client.query(
      'INSERT INTO "Subscription" ("id", "companyId", "updatedAt") VALUES ($1, $2, CURRENT_TIMESTAMP)',
      [randomUUID(), tenant.companyId],
    );
    await runWithTenant(createMockUser({ id: admin.userId, companyId: tenant.companyId, roleId: roleOf(admin) }), () =>
      initializeStarterRecordModel(),
    );
    await bindFixtureCredentials(client, [tenant.companyId]);

    const readers: Array<[string, Action[]]> = [
      [roles.all, ["readAll"]],
      [roles.own, ["readAll"]],
      [roles.none, ["readAll"]],
    ];
    const built = await applied(admin, [
      newList("$offerings"),
      newList("$variants", true),
      newList("$budgets"),
      newList("$orders"),
      newRelationship("$variantOffering", "$variants", "$offerings", true),
      newRelationship("$orderOffering", "$orders", "$offerings"),
      newRelationship("$orderVariant", "$orders", "$variants"),
      newRelationship("$orderBudget", "$orders", "$budgets"),
      amount("$offeringsAmount", "$offerings"),
      amount("$variantsAmount", "$variants"),
      amount("$budgetsAmount", "$budgets"),
      {
        operation: "putType",
        type: {
          id: "$variants",
          label: "Variant",
          pluralLabel: "Variants",
          description: "",
          icon: "list",
          primaryFieldId: "$variants.name",
          parentRelationshipId: "$variantOffering",
          embedded: true,
          navigationVisible: false,
          position: 90,
        },
      },
      price("$price", "$orders", {
        kind: "rollup",
        expression: add(
          sum("$orderOffering", "$offeringsAmount"),
          add(sum("$orderVariant", "$variantsAmount"), sum("$orderBudget", "$budgetsAmount")),
        ),
      }),
      grant("$orders", readers),
      grant("$offerings", [
        [roles.all, ["readAll"]],
        [roles.own, ["readOwn"]],
      ]),
      grant("$budgets", [[roles.none, ["readAll"]]]),
    ]);
    ids = Object.fromEntries(built.references.map(({ reference, id }) => [reference.slice(1), id]));
    const offeringA = await create("offerings", "Offering A", "101", [], own.userId);
    const offeringB = await create("offerings", "Offering B", "202");
    const variant = await create("variants", "Variant", "303", [to(ids.variantOffering, offeringA)]);
    const budget = await create("budgets", "Budget", "404");
    sources = { offeringA, offeringB, variant, budget };
    await create("orders", "Order A", null, [to(ids.orderOffering, offeringA)]);
    await create("orders", "Order B", null, [to(ids.orderOffering, offeringB)]);
    await create("orders", "Order V", null, [to(ids.orderVariant, variant)]);
    await create("orders", "Order M", null, [to(ids.orderOffering, offeringA), to(ids.orderBudget, budget)]);
    await applied(admin, [price(ids.price, ids.orders, { kind: "input" })]);
    expect(await everybodySees()).toEqual(asBefore);
  });

  afterEach(() => tenant?.remove());

  it("stays readable for the same people while its list is in Trash and after it is restored", async () => {
    const batchId = await moveListToTrash(ids.offerings);
    expect(await everybodySees()).toEqual(asBefore);
    expect(await call(restoreTrash, admin, { batchId })).toMatchObject({ status: 200, body: { status: "completed" } });
    expect(await everybodySees()).toEqual(asBefore);
  });

  it("stays readable for the same people after its list is deleted for good", async () => {
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    expect([await listExists(ids.offerings), await listExists(ids.variants)]).toEqual([false, false]);
    expect(await everybodySees()).toEqual(asBefore);
  });

  it("stays readable for the same people after Trash deletes its list by itself", async () => {
    await moveListToTrash(ids.offerings);
    await deleteAfterThirtyDays();
    expect(await listExists(ids.offerings)).toBe(false);
    expect(await everybodySees()).toEqual(asBefore);
  });

  it("stays readable for the same people after only its record is deleted for good", async () => {
    for (const ref of [sources.offeringB, sources.variant, sources.budget]) await deleteRecord(ref, true);
    expect(await everybodySees()).toEqual(asBefore);
    await deleteRecord(sources.offeringA, true);
    expect(await version(sources.offeringA)).toBeUndefined();
    expect(await everybodySees()).toEqual(asBefore);
  });

  it("stays readable for the same people after a record goes with its parent, first to Trash and then for good", async () => {
    const batchId = await deleteRecord(sources.offeringA, false);
    expect(await everybodySees()).toEqual(asBefore);
    await deleteBatchForGood(batchId);
    expect([await version(sources.offeringA), await version(sources.variant)]).toEqual([undefined, undefined]);
    expect(await everybodySees()).toEqual(asBefore);
  });

  it("stays readable for the same people when the record is deleted before its list", async () => {
    await deleteRecord(sources.offeringA, true);
    await deleteRecord(sources.offeringB, false);
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    expect(await listExists(ids.offerings)).toBe(false);
    expect(await everybodySees()).toEqual(asBefore);
  });

  it("follows the access to the list as long as the list exists", async () => {
    await deleteRecord(sources.offeringB, true);
    await applied(admin, [grant(ids.offerings, [[roles.none, ["readAll"]]])]);
    expect(await everybodySees()).toEqual({ admin: EVERYTHING, all: NOTHING, own: NOTHING, none: EVERYTHING });
  });

  it("stays restricted in filters, sums and exports", async () => {
    const priced = {
      filters: [{ fieldId: ids.price, operator: "eq", value: { kind: "decimal", value: "202", currency: null } }],
    };
    const total = async (member: Member) => (await orders(member, priced)).body.total;
    const summed = async (member: Member, roleId: string, without: string[]) => {
      const measured = await runWithTenant(
        createMockUser({ id: member.userId, companyId: tenant.companyId, roleId }),
        () =>
          getQueryRecordMeasureInteractor().invoke(
            RecordMeasureSchema.parse({
              source: {
                typeId: ids.orders,
                filters: without.map((name) => ({
                  fieldId: ids["orders.name"],
                  operator: "ne",
                  value: { kind: "text", value: name },
                })),
              },
              aggregation: "sum",
              valueFieldId: ids.price,
              groupBy: null,
            }),
          ),
      );
      if (!measured.ok) throw new Error(JSON.stringify(measured));
      const { result } = measured.data.total;
      return result.state === "value" && result.value.kind === "decimal" ? result.value.value : result.state;
    };
    const everybodySums = async (without: string[]) => [
      await summed(all, roles.all, without),
      await summed(own, roles.own, without),
      await summed(none, roles.none, without),
    ];
    const expectSums = async () => {
      expect(await everybodySums(["Order M"])).toEqual(["606", RESTRICTED, RESTRICTED]);
      expect(await everybodySums(["Order M", "Order B"])).toEqual(["404", "404", RESTRICTED]);
    };
    await expectSums();
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    expect([await total(admin), await total(all), await total(own), await total(none)]).toEqual([1, 1, 0, 0]);
    await expectSums();
    const exported = async (member: Member) =>
      JSON.stringify((await call(exportRecords, member, { typeId: ids.orders })).body);
    expect(await exported(all)).toContain('"202"');
    expect(await exported(none)).not.toMatch(/"(101|202|303|505)"/);
  });

  it("is restricted for a role that comes later and follows a member into another role", async () => {
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    const later = randomUUID();
    await client.query(
      'INSERT INTO "UserRole" ("id", "name", "isSystemRole", "companyId", "updatedAt") VALUES ($1, $1, FALSE, $2, CURRENT_TIMESTAMP)',
      [later, tenant.companyId],
    );
    await client.query(
      'INSERT INTO "RolePermission" ("id", "roleId", "companyId", "resource", "action") VALUES ($1, $2, $3, \'api\', \'readAll\')',
      [randomUUID(), later, tenant.companyId],
    );
    await applied(admin, [
      grant(ids.orders, [
        [roles.all, ["readAll"]],
        [roles.own, ["readAll"]],
        [later, ["readAll"]],
      ]),
    ]);
    const move = (member: Member, roleId: string) =>
      client.query('UPDATE "User" SET "roleId" = $1 WHERE "companyId" = $2 AND "id" = $3', [
        roleId,
        tenant.companyId,
        member.userId,
      ]);
    await move(all, later);
    expect(await prices(all)).toEqual(NOTHING);
    await move(none, roles.own);
    expect(await prices(none)).toEqual(NOTHING);
    await move(own, later);
    expect(await prices(own)).toEqual(NOTHING);
    await move(own, roles.all);
    expect(await prices(own)).toEqual(OFFERINGS_ONLY);
  });

  it("is an ordinary value again once somebody types over it", async () => {
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    const { rows } = await client.query<{ recordId: string }>(
      'SELECT "recordId" FROM "RecordValue" WHERE "companyId" = $1 AND "fieldId" = $2 AND "textValue" = $3',
      [tenant.companyId, ids["orders.name"], "Order B"],
    );
    const ref = { typeId: ids.orders, recordId: rows[0].recordId };
    await mutated({
      action: "update",
      ref,
      expectedVersion: await version(ref),
      fields: [{ fieldId: ids.price, value: { kind: "decimal", value: "7", currency: null } }],
    });
    expect(await prices(none)).toEqual({ ...NOTHING, "Order B": "7" });
  });

  it("does not open when somebody creates a list with the ID of the deleted one", async () => {
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    const definition = (id: string): Operations[number] => ({
      operation: "putType",
      type: {
        id,
        label: "Again",
        pluralLabel: "Again",
        description: "",
        icon: "list",
        primaryFieldId: null,
        parentRelationshipId: null,
        embedded: false,
        navigationVisible: true,
        position: 91,
      },
    });
    for (const list of [newList, definition]) {
      const again = await apply(admin, [list(ids.offerings), grant(ids.offerings, [[roles.none, ["readAll"]]])]);
      expect(again.status, JSON.stringify(again.body)).toBe(400);
      expect(await prices(none)).toEqual(NOTHING);
    }
    await applied(admin, [definition(randomUUID())]);
  });

  it("stays readable for the same people when the parts of its list are deleted one after the other", async () => {
    await deleteRecord(sources.variant, false);
    await deleteRecord(sources.offeringA, false);
    expect(await everybodySees()).toEqual(asBefore);
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    expect([await listExists(ids.variants), await version(sources.variant)]).toEqual([false, undefined]);
    expect(await everybodySees()).toEqual(asBefore);
  });

  it("follows the parent a record has now, not one it had before", async () => {
    const former = await create("offerings", "Offering F", "1", [], none.userId);
    await client.query(
      `INSERT INTO "RecordLink" ("id", "companyId", "relationId", "sourceTypeId", "sourceId", "targetTypeId", "targetId", "deletedAt", "updatedAt")
       SELECT $1, "companyId", "relationId", "sourceTypeId", "sourceId", "targetTypeId", $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
       FROM "RecordLink" WHERE "companyId" = $3 AND "relationId" = $4 AND "sourceId" = $5`,
      [randomUUID(), former.recordId, tenant.companyId, ids.variantOffering, sources.variant.recordId],
    );
    await applied(admin, [
      grant(ids.offerings, [
        [roles.all, ["readAll"]],
        [roles.own, ["readOwn"]],
        [roles.none, ["readOwn"]],
      ]),
    ]);
    expect(await prices(none)).toEqual(NOTHING);
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    expect(await prices(none)).toEqual(NOTHING);
    expect(await prices(own)).toEqual(OWN_ONLY);
  });

  it("keeps nobody for a record whose saved values are deleted together with it", async () => {
    const kept = async () =>
      (
        await client.query<{ recordId: string }>(
          'SELECT "recordId" FROM "DeletedRecordReader" WHERE "companyId" = $1',
          [tenant.companyId],
        )
      ).rows.map((row) => row.recordId);
    await applied(admin, [
      price("$inherited", ids.variants, {
        kind: "rollup",
        expression: sum(ids.variantOffering, ids.offeringsAmount),
      }),
    ]);
    const offering = await create("offerings", "Offering C", "606", [], own.userId);
    const variant = await create("variants", "Variant C", "1", [to(ids.variantOffering, offering)]);
    const saved = await client.query(
      'SELECT 1 FROM "RecordValueDependency" WHERE "companyId" = $1 AND "recordId" = $2 AND "sourceId" = $3',
      [tenant.companyId, variant.recordId, offering.recordId],
    );
    expect(saved.rowCount).toBe(1);
    await deleteRecord(offering, true);
    expect(await version(variant)).toBeUndefined();
    expect(await kept()).toEqual([]);
    await moveListToTrash(ids.orders);
    await deleteAfterThirtyDays();
    await deleteRecord(sources.offeringA, true);
    expect(await kept()).toEqual([]);
  });

  it("is kept in the same way when the field saves it by itself", async () => {
    const { references } = await applied(admin, [
      price(
        "$kept",
        ids.orders,
        { kind: "snapshot", expression: sum(ids.orderOffering, ids.offeringsAmount), capture: "create" },
        "Price at creation",
      ),
    ]);
    const kept = references.find((entry) => entry.reference === "$kept")?.id;
    await create("orders", "Order S", null, [to(ids.orderOffering, sources.offeringB)]);
    const shown = async (member: Member) => {
      const { body } = await orders(member);
      const row = body.records.find(({ fields }) =>
        fields.some((field) => field.fieldId === ids["orders.name"] && field.result.value?.value === "Order S"),
      );
      const result = row?.fields.find((field) => field.fieldId === kept)?.result;
      return result?.value?.value ?? result?.state;
    };
    const everybody = async () => [await shown(admin), await shown(all), await shown(own), await shown(none)];
    expect(await everybody()).toEqual(["202", "202", RESTRICTED, RESTRICTED]);
    await deleteRecord(sources.offeringB, true);
    expect(await everybody()).toEqual(["202", "202", RESTRICTED, RESTRICTED]);
  });

  it("is shown in the history to the same people", async () => {
    await deleteBatchForGood(await moveListToTrash(ids.offerings));
    const { rows } = await client.query<{ recordId: string }>(
      'SELECT "recordId" FROM "RecordValue" WHERE "companyId" = $1 AND "fieldId" = $2 AND "textValue" = $3',
      [tenant.companyId, ids["orders.name"], "Order B"],
    );
    const ref = { typeId: ids.orders, recordId: rows[0].recordId };
    await mutated({
      action: "update",
      ref,
      expectedVersion: await version(ref),
      fields: [{ fieldId: ids.price, value: { kind: "decimal", value: "7", currency: null } }],
    });
    const change = async (member: Member, roleId: string) => {
      const activities = await runWithTenant(
        createMockUser({ id: member.userId, companyId: tenant.companyId, roleId }),
        () =>
          getGetRecordActivitiesInteractor().invoke({
            scope: { typeIds: [], records: [ref] },
            kinds: ["record"],
            cursor: null,
            limit: 1,
          }),
      );
      return JSON.stringify(activities);
    };
    const readable = await change(all, roles.all);
    expect(readable).toContain('"202"');
    const hidden = await change(none, roles.none);
    expect(hidden).toContain(RESTRICTED);
    expect(hidden).not.toContain('"202"');
  });

  describe("a member who may manage roles and lists", () => {
    const toTrash = (id: string): Operations => [{ operation: "delete", target: { kind: "type", id } }];
    const forbidden = { status: 403, body: { error: { kind: "authorization" } } };

    it("cannot move a list to Trash unless they may delete all its records", async () => {
      expect(await apply(lead, toTrash(ids.budgets))).toMatchObject(forbidden);
      for (const actions of [["readAll", "update"], ["readOwn", "delete"], ["delete"]] as Action[][]) {
        await applied(admin, [grant(ids.budgets, [[roles.lead, actions]])]);
        expect(await apply(lead, toTrash(ids.budgets)), actions.join()).toMatchObject(forbidden);
      }
      await applied(admin, [grant(ids.budgets, [[roles.lead, ["readAll", "delete"]]])]);
      expect(await apply(lead, toTrash(ids.budgets))).toMatchObject({ status: 200 });
    });

    it("cannot move a list to Trash that takes along a sublist they may not change", async () => {
      await applied(admin, [grant(ids.offerings, [[roles.lead, ["readAll", "delete"]]])]);
      expect(await apply(lead, toTrash(ids.offerings))).toMatchObject(forbidden);
      await applied(admin, [grant(ids.offerings, [[roles.lead, ["readAll", "update", "delete"]]])]);
      expect(await apply(lead, toTrash(ids.offerings))).toMatchObject({ status: 200 });
    });

    it("cannot delete an empty list for good that they cannot see", async () => {
      const { references } = await applied(admin, [newList("$empty")]);
      const id = references.find((entry) => entry.reference === "$empty")?.id ?? "";
      await moveListToTrash(id);
      const listed = await call<{ items: Array<{ id: string; targetId: string }> }>(queryTrash, admin, {});
      const itemIds = listed.body.items.map((entry) => entry.id);
      const preview = await call<{ impactHash?: string }>(previewTrash, lead, { itemIds });
      expect(preview.body.impactHash, JSON.stringify(preview.body)).toBeTruthy();
      const refused = await call(deletePermanently, lead, { itemIds, expectedImpactHash: preview.body.impactHash });
      expect(refused.body, JSON.stringify(refused.body)).toMatchObject({ deletedItemIds: [], failedItemIds: itemIds });
      expect(await listExists(id)).toBe(true);
      await deleteAfterThirtyDays();
      expect(await listExists(id)).toBe(false);
    });

    it("cannot put somebody into a role that could read a deleted list they could not read", async () => {
      await applied(admin, [
        grant(ids.orders, [
          [roles.all, ["readAll"]],
          [roles.lead, ["readAll"]],
        ]),
        grant(ids.budgets, []),
      ]);
      await client.query('DELETE FROM "RolePermission" WHERE "companyId" = $1 AND "roleId" = $2', [
        tenant.companyId,
        roles.none,
      ]);
      const assign = (roleId: string) => call(updateMember, lead, { userId: none.userId, status: "active", roleId });
      expect(await assign(roles.all)).toMatchObject({ status: 403 });
      await deleteBatchForGood(await moveListToTrash(ids.offerings));
      expect(await assign(roles.all)).toMatchObject({ status: 403 });
      expect(await assign(roles.lead)).toMatchObject({ status: 200 });
    });

    it("cannot change who an access preset opens new lists to", async () => {
      const preset = (id: string): Operations[number] => ({
        operation: "putAccessPreset",
        preset: { id, label: "Team", archived: false, grants: [{ roleId: roles.lead, actions: ["readAll"] }] },
      });
      expect(await apply(lead, [preset("$preset")])).toMatchObject(forbidden);
      const { references } = await applied(admin, [preset("$preset")]);
      const id = references.find((entry) => entry.reference === "$preset")?.id ?? "";
      expect(await apply(lead, [preset(id)])).toMatchObject(forbidden);
    });
  });
});
