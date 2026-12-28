import { randomUUID } from "node:crypto";

import { NextRequest } from "next/server";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConfigurationChange } from "@/features/records/configuration.schema";
import type { RecordModel } from "@/features/records/record-model.schema";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { getConfigureRecordsProviderInteractor } from "@/core/di";
import { interactorFailureCodes } from "@/core/validation/interactor-outcome";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createApiKeyTenant } from "@/tests/helpers/api-key-tenant-fixture";
import { createMockUser } from "@/tests/helpers/mock-user";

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
import { POST as previewModel } from "../preview/route";
import { POST as readModel } from "../read/route";
import { POST as updateMember } from "../../members/update/route";
import { POST as exportRecords } from "../../records/export/route";
import { POST as importRecords } from "../../records/import/route";
import { POST as mutateRecord } from "../../records/mutate/route";
import { POST as queryRecords } from "../../records/query/route";
import { POST as searchRecords } from "../../records/search/route";
import { POST as saveRole } from "../../roles/save/route";
import { POST as deletePermanently } from "../../trash/delete-permanently/route";
import { POST as previewTrash } from "../../trash/preview/route";
import { POST as queryTrash } from "../../trash/query/route";
import { POST as restoreTrash } from "../../trash/restore/route";
import { initializeStarterRecordModel } from "@/tests/helpers/record-repository";
import { bindFixtureCredentials } from "@/tests/helpers/bind-fixture-credentials";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

type Handler = (request: NextRequest) => Promise<Response>;
type Operations = ConfigurationChange["operations"];
type Action = "create" | "readOwn" | "readAll" | "update" | "delete";
type Member = { userId: string; apiKey: string };
type Ref = { typeId: string; recordId: string };

const FULL: Action[] = ["create", "readAll", "update", "delete"];
const LEAD_ON_EMPLOYEES: Action[] = ["create", "readAll", "update"];
const SALARY = "4711";

const failure = (customCode: string) => ({ error: { kind: "authorization", issues: [{ customCode }] } });
const exceeds = failure("roleExceedsOwnPermissions");
const hidden = { error: { kind: "not_found", issues: [{ customCode: "recordTypeNotFound" }] } };

async function call<T = Record<string, unknown>>(handler: Handler, member: Member, body: unknown) {
  const headers = new Headers({ "content-type": "application/json", "x-api-key": member.apiKey });
  const response = await requestHeaders.run(headers, () =>
    handler(
      new NextRequest("http://localhost:4000/api/v1/model", { method: "POST", headers, body: JSON.stringify(body) }),
    ),
  );
  return { status: response.status, body: (await response.json()) as T };
}

describeDatabase("access to a list that gets another parent", { timeout: 120_000 }, () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  let tenant: Awaited<ReturnType<typeof createApiKeyTenant>>;
  let admin: Member;
  let lead: Member;
  let reader: Member;
  let roles: { lead: string; reader: string };
  let ids: Record<string, string>;
  let employee: Ref;
  let board: Ref;
  let salary: Ref;

  const model = async (member = admin) => {
    const read = await call<RecordModel>(readModel, member, {});
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    return read.body;
  };
  const apply = async (member: Member, operations: Operations, handler: Handler = applyModel) =>
    call<{ references: Array<{ reference: string; id: string }>; trashBatchId?: string }>(handler, member, {
      expectedRevision: (await model()).revision,
      idempotencyKey: `k-${randomUUID()}`,
      operations,
    });
  const applied = async (member: Member, operations: Operations) => {
    const result = await apply(member, operations);
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    return result.body;
  };
  const type = async (id: string) => {
    const found = (await model()).types.find((candidate) => candidate.id === id);
    if (!found) throw new Error("The list is missing");
    return found;
  };
  const relationship = async (id: string) => {
    const found = (await model()).relationships.find((candidate) => candidate.id === id);
    if (!found) throw new Error("The relationship is missing");
    return found;
  };
  const newList = (reference: string, label: string, accessPresetId: string | null = null): Operations[number] => ({
    operation: "createType",
    reference,
    label,
    pluralLabel: `${label} list`,
    description: "",
    icon: "list",
    embedded: false,
    accessPresetId,
  });
  const newRelationship = (id: string, sourceTypeId: string, targetTypeId: string): Operations[number] => ({
    operation: "putRelationship",
    relationship: {
      id,
      sourceTypeId,
      targetTypeId,
      sourceLabel: `Source ${id.slice(1)}`,
      targetLabel: `Target ${id.slice(1)}`,
      sourceCardinality: "one",
      targetCardinality: "many",
      onSourceDelete: "unlink",
      onTargetDelete: "restrict",
      messagesOnSource: false,
      messagesOnTarget: false,
    },
  });
  const grant = (typeId: string, entries: Array<[roleId: string, actions: Action[]]>): Operations[number] => ({
    operation: "setTypeGrants",
    typeId,
    grants: entries.map(([roleId, actions]) => ({ roleId, actions })),
  });
  const below = async (typeId: string, parentRelationshipId: string | null): Promise<Operations[number]> => ({
    operation: "putType",
    type: { ...(await type(typeId)), archived: false, parentRelationshipId },
  });
  const salariesBelowEmployees = async (): Promise<Operations> => [
    {
      operation: "putRelationship",
      relationship: {
        ...(await relationship(ids.salaryEmployee)),
        archived: false,
        sourceCardinality: "one",
        onTargetDelete: "restrict",
      },
    },
    await below(ids.salaries, ids.salaryEmployee),
  ];
  const query = (member: Member, typeId: string) =>
    call<{ total: number; records: Array<{ fields: Array<{ fieldId: string; result: unknown }> }> }>(
      queryRecords,
      member,
      { typeId, page: 1, pageSize: 25 },
    );
  const mutate = async (member: Member, mutation: unknown) =>
    call<{ refs: Ref[] }>(mutateRecord, member, {
      expectedRevision: (await model()).revision,
      idempotencyKey: `k-${randomUUID()}`,
      mutation,
    });
  const create = async (typeId: string, nameId: string, name: string, rest: Record<string, unknown> = {}) => {
    const { fields = [], ...mutation } = rest as { fields?: unknown[] };
    const result = await mutate(admin, {
      action: "create",
      typeId,
      fields: [{ fieldId: nameId, value: { kind: "text", value: name } }, ...fields],
      ...mutation,
    });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    const ref = result.body.refs.find((candidate) => candidate.typeId === typeId);
    if (!ref) throw new Error("The record is missing");
    return ref;
  };
  const grantsOf = async (typeId: string, roleId: string) =>
    (
      await client.query<{ actions: string[] }>(
        'SELECT "actions"::text[] AS actions FROM "RecordTypeGrant" WHERE "companyId" = $1 AND "typeId" = $2 AND "roleId" = $3',
        [tenant.companyId, typeId, roleId],
      )
    ).rows[0]?.actions ?? [];
  const version = async (ref: Ref) =>
    (
      await client.query<{ version: number; deleted: boolean }>(
        'SELECT "version", "deletedAt" IS NOT NULL AS deleted FROM "CrmRecord" WHERE "companyId" = $1 AND "typeId" = $2 AND "id" = $3',
        [tenant.companyId, ref.typeId, ref.recordId],
      )
    ).rows[0];

  beforeAll(() => client.connect());
  afterAll(() => client.end());

  beforeEach(async () => {
    tenant = await createApiKeyTenant(client, [
      { label: "parent-admin", systemRole: true },
      {
        label: "parent-lead",
        systemRole: false,
        permissions: [
          ["users", "create"],
          ["users", "update"],
          ["users", "readAll"],
          ["dataModel", "update"],
          ["api", "readAll"],
        ],
      },
      { label: "parent-reader", systemRole: false, permissions: [["api", "readAll"]] },
    ]);
    [admin, lead, reader] = tenant.members;
    const stored = await client.query<{ id: string; roleId: string }>(
      'SELECT "id", "roleId" FROM "User" WHERE "companyId" = $1',
      [tenant.companyId],
    );
    const roleOf = (member: Member) => stored.rows.find((row) => row.id === member.userId)?.roleId ?? "";
    roles = { lead: roleOf(lead), reader: roleOf(reader) };
    await client.query(
      'INSERT INTO "Subscription" ("id", "companyId", "updatedAt") VALUES ($1, $2, CURRENT_TIMESTAMP)',
      [randomUUID(), tenant.companyId],
    );
    await runWithTenant(createMockUser({ id: admin.userId, companyId: tenant.companyId, roleId: roleOf(admin) }), () =>
      initializeStarterRecordModel(),
    );
    await bindFixtureCredentials(client, [tenant.companyId]);

    const built = await applied(admin, [
      newList("$employees", "Employee"),
      newList("$salaries", "Salary"),
      newList("$board", "Board paper"),
      {
        operation: "putRelationship",
        relationship: {
          id: "$salaryEmployee",
          sourceTypeId: "$salaries",
          targetTypeId: "$employees",
          sourceLabel: "Employee",
          targetLabel: "Salaries",
          sourceCardinality: "many",
          targetCardinality: "many",
          onSourceDelete: "unlink",
          onTargetDelete: "unlink",
          messagesOnSource: false,
          messagesOnTarget: false,
        },
      },
      newRelationship("$salaryBoard", "$salaries", "$board"),
      {
        operation: "putField",
        field: {
          id: "$amount",
          typeId: "$salaries",
          label: "Amount",
          valueType: "number",
          required: false,
          behavior: { kind: "input" },
          options: [],
          position: 1,
        },
      },
      grant("$employees", [[roles.lead, LEAD_ON_EMPLOYEES]]),
    ]);
    ids = Object.fromEntries(built.references.map(({ reference, id }) => [reference.slice(1), id]));
    employee = await create(ids.employees, ids["employees.name"], "Ada Example");
    board = await create(ids.board, ids["board.name"], "Paper one");
    salary = await create(ids.salaries, ids["salaries.name"], "Salary of Ada", {
      fields: [{ fieldId: ids.amount, value: { kind: "decimal", value: SALARY, currency: null } }],
      links: [
        { relationId: ids.salaryEmployee, direction: "outgoing", record: employee },
        { relationId: ids.salaryBoard, direction: "outgoing", record: board },
      ],
    });
  });

  afterEach(() => tenant?.remove());

  describe("a member who may manage roles and lists but cannot see the list", () => {
    it("starts without any access to it", async () => {
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
      expect(await apply(lead, [grant(ids.salaries, [[roles.lead, ["readAll"]]])])).toMatchObject({
        status: 403,
        body: failure("roleSelfEditForbidden"),
      });
      expect(await apply(lead, [grant(ids.salaries, [[roles.reader, FULL]])])).toMatchObject({
        status: 403,
        body: exceeds,
      });
    });

    it("cannot put it below a list they can use, neither as a preview nor for real", async () => {
      const { revision } = await model();
      const operations = await salariesBelowEmployees();
      expect(await apply(lead, operations, previewModel)).toMatchObject({ status: 403, body: exceeds });
      expect(await apply(lead, operations)).toMatchObject({ status: 403, body: exceeds });
      expect((await model()).revision).toBe(revision);
      expect((await type(ids.salaries)).parentRelationshipId).toBeNull();
    });

    it("cannot read its records after trying", async () => {
      await apply(lead, await salariesBelowEmployees());
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });

    it("cannot change a record after trying", async () => {
      await apply(lead, await salariesBelowEmployees());
      const before = await version(salary);
      const changed = await mutate(lead, {
        action: "update",
        ref: salary,
        expectedVersion: before.version,
        fields: [{ fieldId: ids["salaries.name"], value: { kind: "text", value: "Changed" } }],
      });
      expect(changed.status, JSON.stringify(changed.body)).toBeGreaterThanOrEqual(400);
      expect(await version(salary)).toEqual(before);
    });

    it("cannot delete a record after trying", async () => {
      await apply(lead, await salariesBelowEmployees());
      const before = await version(salary);
      const deleted = await mutate(lead, { action: "delete", ref: salary, expectedVersion: before.version });
      expect(deleted.status, JSON.stringify(deleted.body)).toBeGreaterThanOrEqual(400);
      expect(await version(salary)).toEqual(before);
    });

    it("cannot give another role a lasting grant after trying", async () => {
      await apply(lead, await salariesBelowEmployees());
      expect(await apply(lead, [grant(ids.salaries, [[roles.reader, FULL]])])).toMatchObject({
        status: 403,
        body: exceeds,
      });
      expect(await grantsOf(ids.salaries, roles.reader)).toEqual([]);
    });

    it("leaves nothing behind once the parent is taken away again", async () => {
      await apply(lead, await salariesBelowEmployees());
      await apply(lead, [grant(ids.salaries, [[roles.reader, FULL]])]);
      await apply(lead, [await below(ids.salaries, null)]);
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 404, body: hidden });
      expect(await grantsOf(ids.salaries, roles.reader)).toEqual([]);
    });

    it("cannot open it to a third role that only reads the new parent", async () => {
      await applied(admin, [
        grant(ids.employees, [
          [roles.lead, LEAD_ON_EMPLOYEES],
          [roles.reader, ["readAll"]],
        ]),
      ]);
      await apply(lead, await salariesBelowEmployees());
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });

    it("cannot use a new relationship on a list that has no records yet", async () => {
      const empty = await applied(admin, [newList("$bonuses", "Bonus")]);
      const bonuses = empty.references.find((entry) => entry.reference === "$bonuses")?.id ?? "";
      const definition = await type(bonuses);
      expect(
        await apply(lead, [
          newRelationship("$bonusEmployee", bonuses, ids.employees),
          {
            operation: "putType",
            type: { ...definition, archived: false, parentRelationshipId: "$bonusEmployee" },
          },
        ]),
      ).toMatchObject({ status: 403, body: exceeds });
    });

    it("cannot put it below a new list that a preset opens to their own role", async () => {
      const empty = await applied(admin, [newList("$bonuses", "Bonus")]);
      const bonuses = empty.references.find((entry) => entry.reference === "$bonuses")?.id ?? "";
      const definition = await type(bonuses);
      const stored = await applied(admin, [
        {
          operation: "putAccessPreset",
          preset: {
            id: "$preset",
            label: "Everything",
            archived: false,
            grants: [{ roleId: roles.lead, actions: FULL }],
          },
        },
      ]);
      const preset = stored.references.find((entry) => entry.reference === "$preset")?.id ?? "";
      expect(
        await apply(lead, [
          newList("$folders", "Folder", preset),
          newRelationship("$bonusFolder", bonuses, "$folders"),
          { operation: "putType", type: { ...definition, archived: false, parentRelationshipId: "$bonusFolder" } },
        ]),
      ).toMatchObject({ status: 403, body: exceeds });
    });

    it("cannot move it from a parent they cannot see to one they can", async () => {
      await applied(admin, [await below(ids.salaries, ids.salaryBoard)]);
      expect(await apply(lead, await salariesBelowEmployees())).toMatchObject({ status: 403, body: exceeds });
      expect((await type(ids.salaries)).parentRelationshipId).toBe(ids.salaryBoard);
    });

    it("cannot change its parent while it is in Trash and restore it below a list they can use", async () => {
      const change = await salariesBelowEmployees();
      await applied(admin, change.slice(0, 1));
      const { trashBatchId } = await applied(admin, [
        { operation: "delete", target: { kind: "type", id: ids.salaries } },
      ]);
      expect(await apply(lead, change.slice(1))).toMatchObject({ status: 403, body: exceeds });
      expect(await call(restoreTrash, lead, { batchId: trashBatchId })).toMatchObject({
        status: 200,
        body: { status: "completed", blocked: [] },
      });
      expect((await type(ids.salaries)).parentRelationshipId).toBeNull();
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });

    it("cannot point the parent relationship at another list or turn it around", async () => {
      await applied(admin, [await below(ids.salaries, ids.salaryBoard)]);
      const parent = { ...(await relationship(ids.salaryBoard)), archived: false as const };
      for (const relation of [
        { ...parent, targetTypeId: ids.employees },
        { ...parent, sourceTypeId: ids.board, targetTypeId: ids.salaries },
      ])
        expect((await apply(lead, [{ operation: "putRelationship", relationship: relation }])).status).toBe(400);
      expect(await relationship(ids.salaryBoard)).toMatchObject({
        sourceTypeId: ids.salaries,
        targetTypeId: ids.board,
      });
    });

    it("cannot move the parent relationship to Trash while the list depends on it", async () => {
      await applied(admin, [await below(ids.salaries, ids.salaryBoard), grant(ids.salaries, [[roles.lead, FULL]])]);
      const deleted = await apply(lead, [
        { operation: "delete", target: { kind: "relationship", id: ids.salaryBoard } },
      ]);
      expect(deleted.status, JSON.stringify(deleted.body)).toBe(400);
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });

    it("sees nothing of it through a calculated field, the field turned into an input, search or export", async () => {
      const field = {
        id: "$total",
        typeId: ids.employees,
        label: "Total",
        valueType: "number" as const,
        required: false,
        options: [],
        position: 1,
      };
      const added = await applied(lead, [
        {
          operation: "putField",
          field: {
            ...field,
            behavior: {
              kind: "rollup",
              expression: {
                kind: "related",
                relationId: ids.salaryEmployee,
                direction: "incoming",
                reducer: "sum",
                expression: { kind: "field", fieldId: ids.amount },
              },
            },
          },
        },
      ]);
      const total = added.references.find((entry) => entry.reference === "$total")?.id ?? "";
      const value = async (member: Member) =>
        (await query(member, ids.employees)).body.records[0].fields.find((entry) => entry.fieldId === total)?.result;
      expect(JSON.stringify(await value(admin))).toContain(SALARY);
      expect(await value(lead)).toEqual({ state: "restricted" });

      await applied(lead, [{ operation: "putField", field: { ...field, id: total, behavior: { kind: "input" } } }]);
      expect(JSON.stringify(await value(admin))).toContain(SALARY);
      expect(await value(lead)).toEqual({ state: "restricted" });

      const found = await call(searchRecords, lead, { search: "Salary of Ada" });
      expect(JSON.stringify(found.body)).not.toContain(salary.recordId);
      expect(await call(exportRecords, lead, { typeId: ids.salaries })).toMatchObject({ status: 404, body: hidden });
      const exported = await call(exportRecords, lead, { typeId: ids.employees });
      expect(exported.status, JSON.stringify(exported.body)).toBe(200);
      expect(JSON.stringify(exported.body)).not.toContain(salary.recordId);
      expect(JSON.stringify(exported.body)).not.toContain(SALARY);
    });
  });

  describe("a member who reaches the list only through its parent", () => {
    beforeEach(async () => {
      await applied(admin, await salariesBelowEmployees());
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
    });

    it("cannot store a grant on the list itself, neither through the model nor through a role", async () => {
      expect(await apply(lead, [grant(ids.salaries, [[roles.reader, ["readAll"]]])])).toMatchObject({
        status: 403,
        body: exceeds,
      });
      const saved = await call(saveRole, lead, {
        name: "Salary reader",
        description: "d",
        permissions: [],
        recordGrants: [{ typeId: ids.salaries, actions: ["readAll"] }],
        expectedRevision: (await model()).revision,
        idempotencyKey: `k-${randomUUID()}`,
      });
      expect(saved).toMatchObject({ status: 403, body: exceeds });
      const kept = await client.query('SELECT 1 FROM "UserRole" WHERE "companyId" = $1 AND "name" = $2', [
        tenant.companyId,
        "Salary reader",
      ]);
      expect(kept.rowCount).toBe(0);
      expect(await grantsOf(ids.salaries, roles.reader)).toEqual([]);
    });

    it("cannot take the parent away and grant the list in one request", async () => {
      expect(
        await apply(lead, [await below(ids.salaries, null), grant(ids.salaries, [[roles.reader, ["readAll"]]])]),
      ).toMatchObject({ status: 403, body: exceeds });
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });

    it("cannot bring back what another role held on the list before by taking the parent away", async () => {
      await applied(admin, [grant(ids.salaries, [[roles.reader, FULL]])]);
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 404, body: hidden });
      expect(await apply(lead, [await below(ids.salaries, null)])).toMatchObject({ status: 403, body: exceeds });
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });

    it("cannot put another member into a role with grants on the list itself", async () => {
      const save = async (name: string, recordGrants: unknown[]) => {
        const saved = await call<{ role: { id: string } }>(saveRole, admin, {
          name,
          description: "d",
          permissions: [{ resource: "api", actions: ["readAll"] }],
          recordGrants,
          expectedRevision: (await model()).revision,
          idempotencyKey: `k-${randomUUID()}`,
        });
        expect(saved.status, JSON.stringify(saved.body)).toBe(200);
        return saved.body.role.id;
      };
      const assign = (roleId: string) => call(updateMember, lead, { userId: reader.userId, status: "active", roleId });
      const colleague = await save("Colleague", [{ typeId: ids.employees, actions: ["readAll"] }]);
      const former = await save("Former payroll", [{ typeId: ids.salaries, actions: ["readAll"] }]);
      expect(await assign(former)).toMatchObject({ status: 403, body: exceeds });
      const assigned = await assign(colleague);
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
    });

    it("may still put another member into their own role when it reads own records on the list itself", async () => {
      await applied(admin, [grant(ids.salaries, [[roles.lead, ["readOwn"]]])]);
      const assigned = await call(updateMember, lead, {
        userId: reader.userId,
        status: "active",
        roleId: roles.lead,
      });
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
    });

    it("may still open the parent, and with it the list, to another role", async () => {
      await applied(lead, [
        grant(ids.employees, [
          [roles.lead, LEAD_ON_EMPLOYEES],
          [roles.reader, ["readAll"]],
        ]),
      ]);
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
    });
  });

  it("does not bring back a member's own old grants by taking the parent away", async () => {
    await applied(admin, [await below(ids.salaries, ids.salaryBoard), grant(ids.salaries, [[roles.lead, FULL]])]);
    expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    expect(await apply(lead, [await below(ids.salaries, null)])).toMatchObject({ status: 403, body: exceeds });
    expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
  });

  it("does not bring back a member's own old grants by moving the list to Trash", async () => {
    await applied(admin, [await below(ids.salaries, ids.salaryBoard), grant(ids.salaries, [[roles.lead, FULL]])]);
    const toTrash: Operations = [{ operation: "delete", target: { kind: "type", id: ids.salaries } }];
    expect((await apply(lead, toTrash)).status).toBe(403);
    const { trashBatchId } = await applied(admin, toTrash);
    const listed = await call<{ items: Array<{ id: string; batchId: string }> }>(queryTrash, lead, { kinds: ["list"] });
    const item = listed.body.items.find((entry) => entry.batchId === trashBatchId);
    const preview = await call<{ impactHash: string }>(previewTrash, lead, { itemIds: [item?.id] });
    const purged = await call(deletePermanently, lead, {
      itemIds: [item?.id],
      expectedImpactHash: preview.body.impactHash ?? "0".repeat(64),
    });
    expect(purged).toMatchObject({ status: 200, body: { deletedItemIds: [], failedItemIds: [item?.id] } });
    expect(await version(salary)).toBeDefined();
  });

  it("does not turn the records assigned to a member into the records below their own parent records", async () => {
    await applied(admin, [
      grant(ids.employees, [[roles.lead, ["create", "readOwn", "update"]]]),
      grant(ids.salaries, [[roles.lead, ["create", "readOwn", "update", "delete"]]]),
    ]);
    const { version: expectedVersion } = await version(employee);
    const assigned = await mutate(admin, {
      action: "update",
      ref: employee,
      expectedVersion,
      fields: [],
      assignedUserIds: [lead.userId],
    });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
    expect(await query(lead, ids.employees)).toMatchObject({ status: 200, body: { total: 1 } });
    expect(await query(lead, ids.salaries)).toMatchObject({ status: 200, body: { total: 0 } });
    expect(await apply(lead, await salariesBelowEmployees())).toMatchObject({ status: 403, body: exceeds });
    expect(await query(lead, ids.salaries)).toMatchObject({ status: 200, body: { total: 0 } });
  });

  it("does not spread what another role may change to more records when the member may only read them", async () => {
    await applied(admin, [
      grant(ids.employees, [
        [roles.lead, ["readAll"]],
        [roles.reader, ["readOwn", "update"]],
      ]),
      grant(ids.salaries, [
        [roles.lead, ["readAll"]],
        [roles.reader, ["create", "readOwn", "update", "delete"]],
      ]),
    ]);
    const opened = grant(ids.salaries, [
      [roles.lead, ["readAll"]],
      [roles.reader, ["create", "readAll", "update", "delete"]],
    ]);
    expect(await apply(lead, [opened])).toMatchObject({ status: 403, body: exceeds });
    expect(await apply(lead, await salariesBelowEmployees())).toMatchObject({ status: 403, body: exceeds });
    await applied(lead, [
      grant(ids.salaries, [
        [roles.lead, ["readAll"]],
        [roles.reader, ["readAll"]],
      ]),
    ]);
  });

  it("refuses the same change when it comes from Mate or an MCP client", async () => {
    const operations = await salariesBelowEmployees();
    const { revision } = await model();
    const asLead = createMockUser({ id: lead.userId, companyId: tenant.companyId, roleId: roles.lead });
    for (const action of ["preview", "apply"] as const) {
      const change = { expectedRevision: revision, idempotencyKey: `k-${randomUUID()}`, operations };
      const result = await runWithTenant(asLead, () =>
        getConfigureRecordsProviderInteractor().invoke({ action, change } as never),
      );
      expect(!result.ok && interactorFailureCodes(result.error), JSON.stringify(result)).toEqual([
        "roleExceedsOwnPermissions",
      ]);
    }
  });

  describe("changes that wait for each other", () => {
    const waiting = async (count: number) => {
      await vi.waitFor(
        async () => {
          const { rows } = await client.query<{ count: number }>(
            `SELECT COUNT(*)::integer AS count FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
              AND ((classid::bigint << 32) | objid::bigint) = hashtextextended($1, 0)`,
            [tenant.companyId],
          );
          expect(rows[0].count).toBe(count);
        },
        { timeout: 4000, interval: 25 },
      );
    };
    const holdWorkspace = async () => {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [tenant.companyId]);
    };

    beforeEach(() =>
      applied(admin, [grant(ids.employees, [[roles.lead, FULL]]), grant(ids.salaries, [[roles.lead, FULL]])]),
    );

    it("decides on the access that is stored when it is the turn of the change", async () => {
      const operations = await salariesBelowEmployees();
      const { revision: expectedRevision } = await model();
      await holdWorkspace();
      const moved = call(applyModel, lead, { expectedRevision, idempotencyKey: `k-${randomUUID()}`, operations });
      try {
        await waiting(1);
        await client.query('DELETE FROM "RecordTypeGrant" WHERE "companyId" = $1 AND "typeId" = $2', [
          tenant.companyId,
          ids.salaries,
        ]);
      } finally {
        await client.query("COMMIT");
      }
      expect(await moved).toMatchObject({ status: 403, body: exceeds });
    });

    it("lets only one of two changes through that were made on the same model", async () => {
      const operations = await salariesBelowEmployees();
      const { revision: expectedRevision } = await model();
      const send = (member: Member, change: Operations) =>
        call(applyModel, member, { expectedRevision, idempotencyKey: `k-${randomUUID()}`, operations: change });
      await holdWorkspace();
      const pending: Array<ReturnType<typeof send>> = [];
      try {
        pending.push(send(admin, [grant(ids.salaries, [])]));
        await waiting(1);
        pending.push(send(lead, operations));
        await waiting(2);
      } finally {
        await client.query("COMMIT");
      }
      expect((await Promise.all(pending)).map(({ status }) => status).sort()).toEqual([200, 409]);
      const moved = (await type(ids.salaries)).parentRelationshipId !== null;
      const revoked = !(await grantsOf(ids.salaries, roles.lead)).length;
      expect([moved, revoked].filter(Boolean)).toHaveLength(1);
    });
  });

  describe("what stays possible", () => {
    it("lets an admin delete and restore a sublist and import records, with everybody's access as before", async () => {
      await applied(admin, [...(await salariesBelowEmployees()), grant(ids.salaries, [[roles.reader, FULL]])]);
      const access = async () => [
        (await query(lead, ids.salaries)).body.total,
        (await query(reader, ids.salaries)).status,
      ];
      expect(await access()).toEqual([1, 404]);
      const { trashBatchId } = await applied(admin, [
        { operation: "delete", target: { kind: "type", id: ids.salaries } },
      ]);
      expect((await query(lead, ids.salaries)).status).toBe(404);
      expect(await call(restoreTrash, admin, { batchId: trashBatchId })).toMatchObject({
        status: 200,
        body: { status: "completed", blocked: [] },
      });
      expect(await access()).toEqual([1, 404]);
      const exported = await call(exportRecords, admin, { typeId: ids.employees });
      expect(exported.status, JSON.stringify(exported.body)).toBe(200);
      const imported = await call(importRecords, admin, {
        document: JSON.parse(JSON.stringify(exported.body).replaceAll(employee.recordId, randomUUID())),
        mode: "create",
        idempotencyKey: `k-${randomUUID()}`,
      });
      expect(imported.status, JSON.stringify(imported.body)).toBe(200);
      expect(await query(lead, ids.employees)).toMatchObject({ status: 200, body: { total: 2 } });
      expect((await query(reader, ids.employees)).status).toBe(404);
      expect((await access())[1]).toBe(404);
    });

    it("lets an admin set, use and remove a parent and grant the list", async () => {
      await applied(admin, await salariesBelowEmployees());
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
      await applied(admin, [await below(ids.salaries, null), grant(ids.salaries, [[roles.reader, FULL]])]);
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });

    it("lets a member who holds both lists move one below the other and back", async () => {
      await applied(admin, [
        grant(ids.employees, [[roles.lead, FULL]]),
        grant(ids.salaries, [
          [roles.lead, FULL],
          [roles.reader, ["readAll"]],
        ]),
      ]);
      await applied(lead, await salariesBelowEmployees());
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 404, body: hidden });
      await applied(lead, [await below(ids.salaries, null)]);
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
    });

    it("lets a member add a new sublist in one request, as the app does", async () => {
      const added = await applied(lead, [
        { ...newList("$reviews", "Review"), embedded: true, navigationVisible: false } as Operations[number],
        newRelationship("$reviewEmployee", "$reviews", ids.employees),
        {
          operation: "putType",
          type: {
            id: "$reviews",
            label: "Review",
            pluralLabel: "Review list",
            description: "",
            icon: "list",
            primaryFieldId: "$reviews.name",
            parentRelationshipId: "$reviewEmployee",
            embedded: true,
            navigationVisible: false,
            archived: false,
            position: 40,
          },
        },
      ]);
      const reviews = added.references.find((entry) => entry.reference === "$reviews")?.id ?? "";
      expect(await query(lead, reviews)).toMatchObject({ status: 200, body: { total: 0 } });
    });

    it("lets a member rename a list they cannot see and restore it from Trash with everybody's access", async () => {
      await applied(admin, [grant(ids.salaries, [[roles.reader, ["readAll"]]])]);
      const definition = await type(ids.salaries);
      await applied(lead, [{ operation: "putType", type: { ...definition, archived: false, label: "Pay" } }]);
      const { trashBatchId } = await applied(admin, [
        { operation: "delete", target: { kind: "type", id: ids.salaries } },
      ]);
      expect(await call(restoreTrash, lead, { batchId: trashBatchId })).toMatchObject({
        status: 200,
        body: { status: "completed", blocked: [] },
      });
      expect(await query(reader, ids.salaries)).toMatchObject({ status: 200, body: { total: 1 } });
      expect(await query(lead, ids.salaries)).toMatchObject({ status: 404, body: hidden });
    });
  });
});
