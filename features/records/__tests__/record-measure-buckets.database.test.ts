import { PermissionService } from "@/core/base/permission.service";
import type { RecordField, RecordRef, RecordScalar } from "../record-model.schema";
import type { RecordContributionGroup } from "../record-contribution.schema";
import type { RecordMeasure, RecordMeasureResult } from "../record-measure.schema";

import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { unwrapValidated } from "@/core/validation/validation.utils";
import { ALL_VIEW_KEY, SURFACE } from "@/core/data-view/data-view-keys";
import { zonedDate } from "@/features/record-calendar/zoned-time";
import { DisplayType } from "@/features/widget/widget-display.schema";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";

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

const { prisma } = await import("@/prisma/db");
const { runWithTenant, runWithoutTenant } = await import("@/core/decorators/tenant-context");
const { runInTransaction } = await import("@/core/decorators/transaction-runner");
const { PrismaUserRepo } = await import("@/features/user/prisma-user.repository");
const { RecordAccessPolicy } = await import("../record-access");
const { RecordCalculationService } = await import("../record-calculation.service");
const { RecordWriteService } = await import("../record-write.service");
const { MutateRecordInteractor } = await import("../mutate-record.interactor");
const { RecordTrashService } = await import("../record-trash.service");
const { QueryRecordMeasureInteractor } = await import("../query-record-measure.interactor");
const { QueryRecordsInteractor } = await import("../query-records.interactor");
const { RecordQuerySchema } = await import("../record-query.schema");
const { recordContributionFilter } = await import("../record-contribution-link");
const { presentationQuery } = await import("../record-presentation");
const { RecordMeasureSchema } = await import("../record-measure.schema");
const { createCrmPreset, presetId } = await import("../crm-preset");
const { createWorkspaceRecordPreset } = await import("../workspace-record-preset");
const { createTestRecordRepo, createTestDataViewRepo } = await import("@/tests/helpers/record-repository");
const { PrismaWidgetRepo } = await import("@/features/widget/prisma-widget.repository");
const { GetWidgetsInteractor } = await import("@/features/widget/get-widgets.interactor");
const { getWidgetDtoReader } = await import("@/core/di");
const { RecordWidgetReader } = await import("@/features/widget/record-widget-reader");
const { UpsertRecordWidgetInteractor } = await import("@/features/widget/upsert-record-widget.interactor");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companies: string[] = [];

type Preset = "crm" | "workspace";

async function fixture(preset: Preset = "crm") {
  const seed = await runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: {} });
    companies.push(company.id);
    const role = await prisma.userRole.create({
      data: { companyId: company.id, name: "Administrator", isSystemRole: true },
    });
    const memberRole = await prisma.userRole.create({ data: { companyId: company.id, name: "Member" } });
    const user = (roleId: string, firstName: string) =>
      prisma.user.create({
        data: {
          companyId: company.id,
          roleId,
          firstName,
          lastName: "Test",
          email: `${randomUUID()}@example.test`,
          status: "active",
        },
      });
    return { company, role, memberRole, admin: await user(role.id, "Ada"), member: await user(memberRole.id, "Mia") };
  });
  const admin = createMockUser({ ...seed.admin, role: { ...seed.role, permissions: [] } });
  const member = createMockUser({ ...seed.member, role: { ...seed.memberRole, permissions: [] } });
  const repo = createTestRecordRepo();
  const policy = new RecordAccessPolicy(
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
    repo,
  );
  const mutate = new MutateRecordInteractor(
    repo,
    policy,
    new RecordWriteService(repo, policy, new RecordCalculationService(repo)),
    { dispatch: () => Promise.resolve() },
    new RecordTrashService(repo, new RecordCalculationService(repo)),
  );
  const measure = new QueryRecordMeasureInteractor(repo, policy);
  const reader = new RecordWidgetReader(
    repo,
    measure,
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
  );
  const widgets = new UpsertRecordWidgetInteractor(
    new PrismaWidgetRepo(),
    repo,
    policy,
    measure,
    reader,
    createTestDataViewRepo(),
  );
  const id = (key: string) => presetId(seed.company.id, key);
  const model =
    preset === "crm" ? createCrmPreset(seed.company.id) : createWorkspaceRecordPreset(seed.company.id, (key) => key);
  const deal = id("deal");
  const field = (label: string, valueType: RecordField["valueType"]): RecordField => {
    const definition: RecordField = {
      id: randomUUID(),
      typeId: deal,
      label,
      valueType,
      behavior: { kind: "input" },
      required: false,
      archived: false,
      publishedSummary: false,
      options: [],
      position: model.fields.filter((candidate) => candidate.typeId === deal).length,
      ...(valueType === "currency" ? { format: { currency: "EUR" } } : {}),
    };
    model.fields.push(definition);
    return definition;
  };
  const closeDate = field("Close date", "date");
  const closedAt = field("Closed at", "dateTime");
  const amount = field("Amount", "currency");
  const score = field("Score", "number");
  const owner = field("Owner", "member");
  await runWithTenant(admin, () => runInTransaction(() => repo.saveModel(model, admin.id), { timeout: 30000 }));
  const run = <T>(fn: () => Promise<T>, as = admin) => runWithTenant(as, fn);
  const revision = async () =>
    (
      await runWithoutTenant(() =>
        prisma.recordSchemaState.findUniqueOrThrow({ where: { companyId: seed.company.id } }),
      )
    ).revision;
  const createDeal = async (
    values: Array<[RecordField | string, RecordScalar]>,
    assignedUserIds?: string[],
  ): Promise<RecordRef> => {
    const result = await run(async () =>
      mutate.invoke({
        expectedRevision: await revision(),
        idempotencyKey: randomUUID(),
        mutation: {
          action: "create",
          typeId: deal,
          fields: [
            { fieldId: id("deal.name"), value: { kind: "text", value: randomUUID() } },
            ...values.map(([key, value]) => ({ fieldId: typeof key === "string" ? id(key) : key.id, value })),
          ],
          ...(assignedUserIds ? { assignedUserIds } : {}),
        },
      }),
    );
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, data: { status: "completed" } });
    if (!result.ok || result.data.status !== "completed") throw new Error("Fixture creation failed");
    const ref = result.data.refs.find((candidate) => candidate.typeId === deal);
    if (!ref) throw new Error("The created deal is missing");
    return ref;
  };
  const query = async (input: Partial<RecordMeasure> & Pick<RecordMeasure, "groupBy">, as = admin) =>
    run(
      () =>
        measure.invoke(
          RecordMeasureSchema.parse({
            source: { typeId: deal },
            aggregation: "count",
            valueFieldId: null,
            ...input,
          }),
        ),
      as,
    );
  const buckets = async (input: Partial<RecordMeasure> & Pick<RecordMeasure, "groupBy">, as = admin) => {
    const result = await query(input, as);
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("The measure failed");
    return result.data;
  };
  return {
    ...seed,
    admin,
    member,
    repo,
    id,
    deal,
    model,
    closeDate,
    closedAt,
    amount,
    score,
    owner,
    policy,
    run,
    revision,
    createDeal,
    query,
    buckets,
    reader,
    widgets,
    measure,
    mutate,
  };
}

const date = (value: string): RecordScalar => ({ kind: "date", value });
const instant = (value: string): RecordScalar => ({ kind: "dateTime", value });
const eur = (value: string): RecordScalar => ({ kind: "decimal", value, currency: "EUR" });

function text(value: RecordMeasureResult["groups"][number]["label"]) {
  return value.state === "value" && "value" in value.value ? value.value.value : value.state;
}

function series(result: RecordMeasureResult) {
  return result.groups.map((group) => [text(group.label), group.count, text(group.result)]);
}

afterAll(async () => {
  if (companies.length) await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: { in: companies } } }));
});

describeDatabase("time-bucketed record measures", () => {
  it("orders number groups numerically, not by their text", async () => {
    const f = await fixture();
    for (const value of ["9", "10", "9", "100"])
      await f.createDeal([[f.score, { kind: "decimal", value, currency: null }]]);
    const grouped = await f.buckets({ groupBy: { path: [], fieldId: f.score.id } as never });
    expect(grouped.groups.map((group) => [text(group.label), group.count])).toEqual([
      ["9", 2],
      ["10", 1],
      ["100", 1],
    ]);
  }, 180_000);

  it("sorts a member field by the member's name, not by the user id", async () => {
    const f = await fixture();
    const people = await runWithoutTenant(() =>
      Promise.all(
        [
          { prefix: "00000000", firstName: "Zoe" },
          { prefix: "ffffffff", firstName: "Anna" },
        ].map(({ prefix, firstName }) =>
          prisma.user.create({
            data: {
              id: `${prefix}${randomUUID().slice(8)}`,
              companyId: f.company.id,
              roleId: f.memberRole.id,
              firstName,
              lastName: "Owner",
              email: `${randomUUID()}@example.test`,
              status: "active",
            },
          }),
        ),
      ),
    );
    const [zoe, anna] = people;
    const zoeDeal = await f.createDeal([[f.owner, { kind: "member", value: zoe.id }]]);
    const annaDeal = await f.createDeal([[f.owner, { kind: "member", value: anna.id }]]);
    const query = new QueryRecordsInteractor(f.repo, f.policy);
    const order = async (direction: "asc" | "desc") => {
      const result = await f.run(() =>
        query.invoke({ typeId: f.deal, sort: [{ fieldId: f.owner.id, direction }], pageSize: 100 } as never),
      );
      if (!result.ok) throw new Error(JSON.stringify(result.error.issues));
      return result.data.records
        .map((record) => record.ref.recordId)
        .filter((recordId) => [zoeDeal.recordId, annaDeal.recordId].includes(recordId));
    };
    expect(await order("asc")).toEqual([annaDeal.recordId, zoeDeal.recordId]);
    expect(await order("desc")).toEqual([zoeDeal.recordId, annaDeal.recordId]);
  }, 180_000);

  it("buckets date fields by day, ISO week, month, quarter and year in chronological order", async () => {
    const f = await fixture();
    for (const value of [
      "2026-01-05",
      "2026-01-11",
      "2026-01-12",
      "2026-02-28",
      "2026-04-01",
      "2026-12-28",
      "2027-01-01",
    ])
      await f.createDeal([[f.closeDate, date(value)]]);
    await f.createDeal([]);
    const group = (dateInterval: string, timeZone?: string) =>
      f.buckets({
        groupBy: { path: [], fieldId: f.closeDate.id, dateInterval, ...(timeZone ? { timeZone } : {}) } as never,
      });

    const day = await group("day");
    expect(series(day)).toEqual([
      ["2026-01-05", 1, "1"],
      ["2026-01-11", 1, "1"],
      ["2026-01-12", 1, "1"],
      ["2026-02-28", 1, "1"],
      ["2026-04-01", 1, "1"],
      ["2026-12-28", 1, "1"],
      ["2027-01-01", 1, "1"],
      ["missing", 1, "1"],
    ]);
    expect(day.total).toMatchObject({ count: 8, result: { state: "value", value: { value: "8" } } });
    expect(day.groups[0]).toMatchObject({
      fieldId: f.closeDate.id,
      record: null,
      label: { state: "value", value: { kind: "date", value: "2026-01-05" } },
    });
    expect(series(await group("week"))).toEqual([
      ["2026-01-05", 2, "2"],
      ["2026-01-12", 1, "1"],
      ["2026-02-23", 1, "1"],
      ["2026-03-30", 1, "1"],
      ["2026-12-28", 2, "2"],
      ["missing", 1, "1"],
    ]);
    expect(series(await group("month"))).toEqual([
      ["2026-01-01", 3, "3"],
      ["2026-02-01", 1, "1"],
      ["2026-04-01", 1, "1"],
      ["2026-12-01", 1, "1"],
      ["2027-01-01", 1, "1"],
      ["missing", 1, "1"],
    ]);
    expect(series(await group("quarter"))).toEqual([
      ["2026-01-01", 4, "4"],
      ["2026-04-01", 1, "1"],
      ["2026-10-01", 1, "1"],
      ["2027-01-01", 1, "1"],
      ["missing", 1, "1"],
    ]);
    expect(series(await group("year"))).toEqual([
      ["2026-01-01", 6, "6"],
      ["2027-01-01", 1, "1"],
      ["missing", 1, "1"],
    ]);
    expect(series(await group("month", "Pacific/Kiritimati"))).toEqual(series(await group("month")));
    expect(series(await group("day", "America/Los_Angeles"))).toEqual(series(day));
  }, 120_000);

  it("buckets dateTime values in the requested time zone across offsets, DST and the ISO year end", async () => {
    const f = await fixture();
    for (const value of [
      "2026-03-28T23:30:00Z",
      "2026-03-29T21:59:00Z",
      "2026-03-29T22:30:00Z",
      "2026-03-31T22:30:00Z",
      "2026-06-30T23:30:00-05:00",
      "2027-01-03T23:30:00Z",
    ])
      await f.createDeal([[f.closedAt, instant(value)]]);
    const group = (dateInterval: string, timeZone?: string) =>
      f.buckets({
        groupBy: { path: [], fieldId: f.closedAt.id, dateInterval, ...(timeZone ? { timeZone } : {}) } as never,
      });

    expect(series(await group("day", "UTC"))).toEqual([
      ["2026-03-28", 1, "1"],
      ["2026-03-29", 2, "2"],
      ["2026-03-31", 1, "1"],
      ["2026-07-01", 1, "1"],
      ["2027-01-03", 1, "1"],
    ]);
    expect(series(await group("day"))).toEqual(series(await group("day", "UTC")));
    expect(series(await group("day", "Europe/Berlin"))).toEqual([
      ["2026-03-29", 2, "2"],
      ["2026-03-30", 1, "1"],
      ["2026-04-01", 1, "1"],
      ["2026-07-01", 1, "1"],
      ["2027-01-04", 1, "1"],
    ]);
    expect(series(await group("month", "UTC"))).toEqual([
      ["2026-03-01", 4, "4"],
      ["2026-07-01", 1, "1"],
      ["2027-01-01", 1, "1"],
    ]);
    expect(series(await group("month", "Europe/Berlin"))).toEqual([
      ["2026-03-01", 3, "3"],
      ["2026-04-01", 1, "1"],
      ["2026-07-01", 1, "1"],
      ["2027-01-01", 1, "1"],
    ]);
    expect(series(await group("month", "America/New_York"))).toEqual([
      ["2026-03-01", 4, "4"],
      ["2026-07-01", 1, "1"],
      ["2027-01-01", 1, "1"],
    ]);
    expect(series(await group("month", "America/Chicago"))).toEqual([
      ["2026-03-01", 4, "4"],
      ["2026-06-01", 1, "1"],
      ["2027-01-01", 1, "1"],
    ]);
    expect(series(await group("week", "UTC")).map(([start]) => start)).toEqual([
      "2026-03-23",
      "2026-03-30",
      "2026-06-29",
      "2026-12-28",
    ]);
    expect(series(await group("week", "Europe/Berlin")).map(([start]) => start)).toEqual([
      "2026-03-23",
      "2026-03-30",
      "2026-06-29",
      "2027-01-04",
    ]);
    expect(series(await group("year", "Pacific/Kiritimati"))).toEqual([
      ["2026-01-01", 5, "5"],
      ["2027-01-01", 1, "1"],
    ]);
  }, 120_000);

  it("keeps exact decimals and currency for sum and average and reports empty inputs as missing", async () => {
    const f = await fixture();
    await f.createDeal([
      [f.closeDate, date("2026-05-02")],
      [f.amount, eur("0.1")],
      [f.score, { kind: "decimal", value: "12345678901234567890.123456789", currency: null }],
    ]);
    await f.createDeal([
      [f.closeDate, date("2026-05-30")],
      [f.amount, eur("0.2")],
      [f.score, { kind: "decimal", value: "0.000000001", currency: null }],
    ]);
    await f.createDeal([[f.closeDate, date("2026-07-15")]]);
    await f.createDeal([[f.amount, eur("5")]]);
    const groupBy: RecordMeasure["groupBy"] = { path: [], fieldId: f.closeDate.id, dateInterval: "month" };

    const sum = await f.buckets({ aggregation: "sum", valueFieldId: f.amount.id, groupBy });
    expect(sum.groups.map((group) => [group.label, group.result])).toEqual([
      [
        { state: "value", value: { kind: "date", value: "2026-05-01" } },
        { state: "value", value: { kind: "decimal", value: "0.3", currency: "EUR" } },
      ],
      [{ state: "value", value: { kind: "date", value: "2026-07-01" } }, { state: "missing" }],
      [{ state: "missing" }, { state: "value", value: { kind: "decimal", value: "5", currency: "EUR" } }],
    ]);
    expect(sum.total.result).toEqual({ state: "value", value: { kind: "decimal", value: "5.3", currency: "EUR" } });
    const average = await f.buckets({ aggregation: "average", valueFieldId: f.amount.id, groupBy });
    expect(average.groups[0].result).toEqual({
      state: "value",
      value: { kind: "decimal", value: "0.15", currency: "EUR" },
    });
    expect(average.groups[1].result).toEqual({ state: "missing" });
    const exact = await f.buckets({ aggregation: "sum", valueFieldId: f.score.id, groupBy });
    expect(exact.groups[0].result).toEqual({
      state: "value",
      value: { kind: "decimal", value: "12345678901234567890.12345679", currency: null },
    });
    const count = await f.buckets({ groupBy });
    expect(series(count)).toEqual([
      ["2026-05-01", 2, "2"],
      ["2026-07-01", 1, "1"],
      ["missing", 1, "1"],
    ]);
    for (const aggregation of ["min", "max"] as const) {
      const extreme = await f.buckets({ aggregation, valueFieldId: f.amount.id, groupBy });
      expect(extreme.groups[0].result).toMatchObject({
        state: "value",
        value: { value: aggregation === "min" ? "0.1" : "0.2", currency: "EUR" },
      });
    }
  }, 120_000);

  it("buckets system timestamps and groups by assignee with full attribution", async () => {
    const f = await fixture();
    const shared = await f.createDeal([[f.amount, eur("10")]], [f.admin.id, f.member.id]);
    await f.createDeal([[f.amount, eur("20")]], [f.admin.id]);
    await f.createDeal([[f.amount, eur("40")]], []);
    await runWithoutTenant(() =>
      prisma.crmRecord.update({
        where: { companyId_typeId_id: { companyId: f.company.id, typeId: shared.typeId, id: shared.recordId } },
        data: { createdAt: new Date("2025-12-31T23:30:00Z") },
      }),
    );
    const now = new Date();
    const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
    const created = await f.buckets({
      groupBy: { path: [], fieldId: "system:createdAt", dateInterval: "month", timeZone: "UTC" },
    });
    expect(created.groups.map((group) => [group.fieldId, text(group.label), group.count])).toEqual([
      ["system:createdAt", "2025-12-01", 1],
      ["system:createdAt", thisMonth, 2],
    ]);
    const year = (timeZone: string) =>
      f.buckets({ groupBy: { path: [], fieldId: "system:createdAt", dateInterval: "year", timeZone } });
    const currentYear = (timeZone: string) => `${zonedDate(now, timeZone).slice(0, 4)}-01-01`;
    expect(series(await year("UTC"))).toEqual([
      ["2025-01-01", 1, "1"],
      [currentYear("UTC"), 2, "2"],
    ]);
    expect(series(await year("Europe/Berlin"))).toEqual(
      currentYear("Europe/Berlin") === "2026-01-01"
        ? [["2026-01-01", 3, "3"]]
        : [
            ["2026-01-01", 1, "1"],
            [currentYear("Europe/Berlin"), 2, "2"],
          ],
    );
    const updated = await f.buckets({ groupBy: { path: [], fieldId: "system:updatedAt", dateInterval: "day" } });
    expect(updated.total.count).toBe(3);
    expect(updated.groups.every((group) => group.label.state === "value" && group.label.value.kind === "date")).toBe(
      true,
    );

    const assignees = await f.buckets({
      aggregation: "sum",
      valueFieldId: f.amount.id,
      groupBy: { path: [], fieldId: "system:assignedTo" },
    });
    const byLabel = new Map(assignees.groups.map((group) => [text(group.label), [group.count, text(group.result)]]));
    expect(byLabel.get(f.admin.id)).toEqual([2, "30"]);
    expect(byLabel.get(f.member.id)).toEqual([1, "10"]);
    expect(byLabel.get("missing")).toEqual([1, "40"]);
    expect(assignees.total).toMatchObject({ count: 3, result: { state: "value", value: { value: "70" } } });
    expect(assignees.groups[0]).toMatchObject({ fieldId: "system:assignedTo", label: { value: { kind: "member" } } });
    const preview = await f.run(() =>
      f.reader.preview(
        RecordMeasureSchema.parse({
          source: { typeId: f.deal },
          aggregation: "count",
          valueFieldId: null,
          groupBy: { path: [], fieldId: "system:assignedTo" },
        }),
      ),
    );
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.data.groupOptions).toEqual(
        expect.arrayContaining([
          { id: f.admin.id, label: "Ada Test", color: null },
          { id: f.member.id, label: "Mia Test", color: null },
        ]),
      );
    }
  }, 120_000);

  it("applies record access and restricted inputs exactly like ungrouped measures", async () => {
    const f = await fixture();
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.deal, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    await f.createDeal(
      [
        [f.closeDate, date("2026-01-10")],
        [f.amount, eur("1")],
      ],
      [f.member.id],
    );
    await f.createDeal([
      [f.closeDate, date("2026-01-20")],
      [f.amount, eur("2")],
    ]);
    await f.createDeal([
      [f.closeDate, date("2026-02-10")],
      [f.amount, eur("4")],
    ]);
    const groupBy: RecordMeasure["groupBy"] = { path: [], fieldId: f.closeDate.id, dateInterval: "month" };
    const own = await f.buckets({ aggregation: "sum", valueFieldId: f.amount.id, groupBy }, f.member);
    expect(series(own)).toEqual([["2026-01-01", 1, "1"]]);
    expect(own.total).toMatchObject({ count: 1, result: { state: "value", value: { value: "1" } } });
    const all = await f.buckets({ aggregation: "sum", valueFieldId: f.amount.id, groupBy });
    expect(series(all)).toEqual([
      ["2026-01-01", 2, "3"],
      ["2026-02-01", 1, "4"],
    ]);

    const restricted = await fixture();
    await restricted.run(() =>
      runInTransaction(() =>
        restricted.repo.setGrants(restricted.deal, [{ roleId: restricted.memberRole.id, actions: ["readAll"] }]),
      ),
    );
    const deal = await restricted.createDeal([[restricted.closeDate, date("2026-03-03")]]);
    await restricted.createDeal([[restricted.closeDate, date("2026-04-04")]]);
    const service = await restricted.run(async () => {
      const result = await new MutateRecordInteractor(
        restricted.repo,
        new RecordAccessPolicy(
          new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
          restricted.repo,
        ),
        new RecordWriteService(
          restricted.repo,
          new RecordAccessPolicy(
            new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
            restricted.repo,
          ),
          new RecordCalculationService(restricted.repo),
        ),
        { dispatch: () => Promise.resolve() },
        new RecordTrashService(restricted.repo, new RecordCalculationService(restricted.repo)),
      ).invoke({
        expectedRevision: await restricted.revision(),
        idempotencyKey: randomUUID(),
        mutation: {
          action: "create",
          typeId: restricted.id("service"),
          fields: [
            { fieldId: restricted.id("service.name"), value: { kind: "text", value: "Private" } },
            { fieldId: restricted.id("service.amount"), value: eur("10") },
          ],
        },
      });
      if (!result.ok || result.data.status !== "completed") throw new Error("Service creation failed");
      const created = result.data.refs.find((ref) => ref.typeId === restricted.id("service"));
      if (!created) throw new Error("Service missing");
      const line = await new MutateRecordInteractor(
        restricted.repo,
        new RecordAccessPolicy(
          new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
          restricted.repo,
        ),
        new RecordWriteService(
          restricted.repo,
          new RecordAccessPolicy(
            new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
            restricted.repo,
          ),
          new RecordCalculationService(restricted.repo),
        ),
        { dispatch: () => Promise.resolve() },
        new RecordTrashService(restricted.repo, new RecordCalculationService(restricted.repo)),
      ).invoke({
        expectedRevision: await restricted.revision(),
        idempotencyKey: randomUUID(),
        mutation: {
          action: "create",
          typeId: restricted.id("lineItem"),
          fields: [{ fieldId: restricted.id("lineItem.name"), value: { kind: "text", value: "Private" } }],
          links: [
            { relationId: restricted.id("lineItem.deal"), direction: "outgoing", record: deal },
            { relationId: restricted.id("lineItem.service"), direction: "outgoing", record: created },
          ],
        },
      });
      expect(line, JSON.stringify(line)).toMatchObject({ ok: true, data: { status: "completed" } });
      return created;
    });
    expect(service.typeId).toBe(restricted.id("service"));
    const input = {
      aggregation: "sum" as const,
      valueFieldId: restricted.id("deal.totalValue"),
      groupBy: { path: [], fieldId: restricted.closeDate.id, dateInterval: "month" } as RecordMeasure["groupBy"],
    };
    const visible = await restricted.buckets(input);
    expect(series(visible)).toEqual([
      ["2026-03-01", 1, "10"],
      ["2026-04-01", 1, "0"],
    ]);
    const hidden = await restricted.buckets(input, restricted.member);
    expect(hidden.groups.map((group) => [group.label, group.count, group.result.state])).toEqual([
      [{ state: "value", value: { kind: "date", value: "2026-03-01" } }, 1, "restricted"],
      [{ state: "value", value: { kind: "date", value: "2026-04-01" } }, 1, "value"],
    ]);
    expect(hidden.total.result).toEqual({ state: "restricted" });
    expect(JSON.stringify(hidden)).not.toContain('"10"');
  }, 120_000);

  it("rejects intervals and time zones that do not fit the grouping with structured errors", async () => {
    const f = await fixture();
    await f.createDeal([[f.closeDate, date("2026-01-01")]]);
    const failure = async (groupBy: object) => {
      const result = await f.query({ groupBy } as never);
      expect(result.ok, JSON.stringify(result)).toBe(false);
      return result.ok ? null : JSON.stringify(result.error);
    };
    for (const fieldId of [f.id("deal.stage"), f.amount.id, null, "system:assignedTo"]) {
      const error = await failure({ path: [], fieldId, dateInterval: "month" });
      expect(error).toContain(CustomErrorCode.recordMeasureDateIntervalInvalid);
      expect(error).toContain("dateInterval");
    }
    const zone = await failure({ path: [], fieldId: f.closeDate.id, timeZone: "Europe/Berlin" });
    expect(zone).toContain(CustomErrorCode.recordMeasureDateIntervalInvalid);
    expect(zone).toContain("timeZone");
    for (const timeZone of ["Mars/Olympus", "+01:00", "UTC; DROP TABLE"]) {
      expect(
        RecordMeasureSchema.safeParse({
          source: { typeId: f.deal },
          aggregation: "count",
          valueFieldId: null,
          groupBy: { path: [], fieldId: f.closeDate.id, dateInterval: "day", timeZone },
        }).success,
      ).toBe(false);
    }
    for (let day = 1; day <= 5; day += 1) await f.createDeal([[f.closeDate, date(`2026-02-0${day}`)]]);
    const budget = await f.query({
      groupBy: { path: [], fieldId: f.closeDate.id, dateInterval: "day" },
      groupLimit: 5,
    });
    expect(budget.ok).toBe(false);
    if (!budget.ok) expect(JSON.stringify(budget.error)).toContain(CustomErrorCode.recordCalculationBudget);
  }, 120_000);

  it("persists only display types that fit the measure", async () => {
    const f = await fixture();
    await f.createDeal([
      [f.closeDate, date("2026-01-01")],
      ["deal.stage", { kind: "select", value: f.id("deal.stage.won") }],
    ]);
    const save = async (displayType: DisplayType, groupBy: RecordMeasure["groupBy"]) =>
      f.run(async () =>
        f.widgets.invoke({
          expectedRevision: await f.revision(),
          idempotencyKey: randomUUID(),
          name: `${displayType} widget`,
          isTemplate: false,
          measure: RecordMeasureSchema.parse({
            source: { typeId: f.deal },
            aggregation: "count",
            valueFieldId: null,
            groupBy,
          }),
          displayOptions: { displayType },
        }),
      );
    const byStage: RecordMeasure["groupBy"] = { path: [], fieldId: f.id("deal.stage") };
    const byMonth: RecordMeasure["groupBy"] = { path: [], fieldId: f.closeDate.id, dateInterval: "month" };
    const accepted: Array<[DisplayType, RecordMeasure["groupBy"]]> = [
      [DisplayType.number, null],
      [DisplayType.areaChart, byMonth],
      [DisplayType.rankedTable, byStage],
      [DisplayType.rankedTable, byMonth],
      [DisplayType.funnelChart, byStage],
      [DisplayType.verticalBarChart, byMonth],
    ];
    for (const [displayType, groupBy] of accepted) {
      const saved = await save(displayType, groupBy);
      expect(saved, displayType).toMatchObject({
        ok: true,
        data: { displayOptions: { displayType }, status: "ready" },
      });
      if (displayType === DisplayType.funnelChart && saved.ok) {
        expect(saved.data.groupOptions).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: f.id("deal.stage.won"), probability: "100" }),
            expect.objectContaining({ id: f.id("deal.stage.lost"), probability: "0" }),
          ]),
        );
      }
    }
    const rejected: Array<[DisplayType, RecordMeasure["groupBy"]]> = [
      [DisplayType.number, byStage],
      [DisplayType.areaChart, byStage],
      [DisplayType.areaChart, null],
      [DisplayType.rankedTable, null],
      [DisplayType.funnelChart, byMonth],
      [DisplayType.funnelChart, { path: [], fieldId: f.closeDate.id }],
      [DisplayType.funnelChart, { path: [], fieldId: null }],
      [DisplayType.funnelChart, { path: [], fieldId: "system:assignedTo" }],
    ];
    for (const [displayType, groupBy] of rejected) {
      const result = await save(displayType, groupBy);
      expect(result.ok, `${displayType} ${JSON.stringify(groupBy)}`).toBe(false);
      if (!result.ok) expect(JSON.stringify(result.error)).toContain(CustomErrorCode.widgetDisplayTypeUnsupported);
    }
    const stored = await runWithoutTenant(() =>
      prisma.widget.findMany({ where: { companyId: f.company.id }, select: { displayOptions: true } }),
    );
    expect(stored).toHaveLength(accepted.length);
  }, 120_000);

  it("saves a widget's grid position in the same write and refuses overlapping positions", async () => {
    const f = await fixture();
    const save = async (name: string, extra: Record<string, unknown> = {}) =>
      f.run(async () =>
        f.widgets.invoke({
          expectedRevision: await f.revision(),
          idempotencyKey: randomUUID(),
          name,
          isTemplate: false,
          measure: RecordMeasureSchema.parse({
            source: { typeId: f.deal },
            aggregation: "count",
            valueFieldId: null,
            groupBy: null,
          }),
          displayOptions: { displayType: DisplayType.number },
          ...extra,
        } as Parameters<typeof f.widgets.invoke>[0]),
      );
    const first = await save("Auto placed");
    expect(first.ok && first.data.layout?.lg).toMatchObject({ x: 0, y: 0, w: 3, h: 2 });
    const second = await save("Auto placed beside");
    expect(second.ok && second.data.layout?.lg).toMatchObject({ x: 3, y: 0, w: 3, h: 2 });
    const placed = await save("Requested", { layout: { x: 0, y: 2, w: 12, h: 2 } });
    expect(placed.ok && placed.data.layout?.lg).toEqual({
      i: placed.ok ? placed.data.id : "",
      x: 0,
      y: 2,
      w: 12,
      h: 2,
    });
    const overlap = await save("Overlap", { layout: { x: 2, y: 1, w: 4, h: 3 } });
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(JSON.stringify(overlap.error)).toContain(CustomErrorCode.widgetLayoutOverlap);

    if (!first.ok) return;
    const rename = await f.run(async () =>
      f.widgets.invoke({
        id: first.data.id,
        expectedVersion: first.data.version,
        expectedRevision: await f.revision(),
        idempotencyKey: randomUUID(),
        name: "Renamed",
        isTemplate: false,
        measure: first.data.measure,
        displayOptions: first.data.displayOptions,
      }),
    );
    expect(rename.ok && rename.data.layout?.lg).toMatchObject({ x: 0, y: 0, w: 3, h: 2 });
    if (!rename.ok) return;
    const moved = await f.run(async () =>
      f.widgets.invoke({
        id: first.data.id,
        expectedVersion: rename.data.version,
        expectedRevision: await f.revision(),
        idempotencyKey: randomUUID(),
        name: "Renamed",
        isTemplate: false,
        measure: first.data.measure,
        displayOptions: first.data.displayOptions,
        layout: { x: 6, y: 0, w: 6, h: 2 },
      }),
    );
    expect(moved.ok && moved.data.layout?.lg).toMatchObject({ x: 6, y: 0, w: 6, h: 2 });
    const stored = await runWithoutTenant(() => prisma.widget.count({ where: { companyId: f.company.id } }));
    expect(stored).toBe(3);
  }, 120_000);

  it("keeps widgets and their grid positions per dashboard view", async () => {
    const f = await fixture();
    const view = (name: string) =>
      runWithoutTenant(() =>
        prisma.dataView.create({
          data: { companyId: f.company.id, userId: f.admin.id, surfaceKey: SURFACE.dashboard, name },
        }),
      );
    const sales = await view("Sales");
    const support = await view("Support");
    const save = async (name: string, extra: Record<string, unknown> = {}) =>
      f.run(async () =>
        f.widgets.invoke({
          expectedRevision: await f.revision(),
          idempotencyKey: randomUUID(),
          name,
          isTemplate: false,
          measure: RecordMeasureSchema.parse({
            source: { typeId: f.deal },
            aggregation: "count",
            valueFieldId: null,
            groupBy: null,
          }),
          displayOptions: { displayType: DisplayType.number },
          ...extra,
        } as Parameters<typeof f.widgets.invoke>[0]),
      );
    const main = await save("Main");
    expect(main.ok && main.data).toMatchObject({ viewId: null, layout: { lg: { x: 0, y: 0 } } });
    const onSales = await save("Sales total", { viewId: sales.id });
    expect(onSales.ok && onSales.data).toMatchObject({ viewId: sales.id, layout: { lg: { x: 0, y: 0 } } });
    const missing = await save("Elsewhere", { viewId: randomUUID() });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(JSON.stringify(missing.error)).toContain(CustomErrorCode.dataViewNotFound);

    await runWithoutTenant(() =>
      prisma.p13n.create({
        data: {
          companyId: f.company.id,
          userId: f.admin.id,
          p13nId: SURFACE.dashboard,
          activeViewKey: support.id,
          columnOrder: [],
          hiddenColumns: [],
        },
      }),
    );
    const current = await save("Current view");
    expect(current.ok && current.data.viewId).toBe(support.id);

    if (!onSales.ok) return;
    const moved = await f.run(async () =>
      f.widgets.invoke({
        id: onSales.data.id,
        expectedVersion: onSales.data.version,
        expectedRevision: await f.revision(),
        idempotencyKey: randomUUID(),
        name: "Sales total",
        isTemplate: false,
        measure: onSales.data.measure,
        displayOptions: onSales.data.displayOptions,
        viewId: support.id,
      }),
    );
    expect(moved.ok && moved.data).toMatchObject({ viewId: support.id, layout: { lg: { x: 3, y: 0 } } });

    const foreign = await runWithoutTenant(() =>
      prisma.dataView.create({
        data: { companyId: f.company.id, userId: f.member.id, surfaceKey: SURFACE.dashboard, name: "Mia's" },
      }),
    );
    const otherSurface = await runWithoutTenant(() =>
      prisma.dataView.create({
        data: { companyId: f.company.id, userId: f.admin.id, surfaceKey: SURFACE.routines, name: "Routines" },
      }),
    );
    for (const target of [foreign.id, otherSurface.id]) {
      const refused = await save("Not mine", { viewId: target });
      expect(refused.ok, target).toBe(false);
      if (!refused.ok) expect(JSON.stringify(refused.error)).toContain(CustomErrorCode.dataViewNotFound);
    }
    if (!moved.ok) return;
    const back = await f.run(async () =>
      f.widgets.invoke({
        id: moved.data.id,
        expectedVersion: moved.data.version,
        expectedRevision: await f.revision(),
        idempotencyKey: randomUUID(),
        name: "Sales total",
        isTemplate: true,
        measure: moved.data.measure,
        displayOptions: moved.data.displayOptions,
        viewId: null,
      }),
    );
    expect(back.ok && back.data).toMatchObject({ viewId: null, layout: { lg: { x: 3, y: 0 } } });
    if (!back.ok) return;
    const shared = await f.run(() => new PrismaWidgetRepo().findReadableRecordWidget("chart", back.data.id), f.member);
    expect(shared?.viewId).toBeNull();
    await f.run(async () =>
      f.widgets.invoke({
        id: back.data.id,
        expectedVersion: back.data.version,
        expectedRevision: await f.revision(),
        idempotencyKey: randomUUID(),
        name: "Sales total",
        isTemplate: true,
        measure: back.data.measure,
        displayOptions: back.data.displayOptions,
        viewId: support.id,
      }),
    );
    const sharedOnView = await f.run(
      () => new PrismaWidgetRepo().findReadableRecordWidget("chart", back.data.id),
      f.member,
    );
    expect(sharedOnView?.viewId).toBeNull();

    const read = (viewId?: string, allViews?: boolean) =>
      unwrapValidated(
        f.run(() =>
          new GetWidgetsInteractor(new PrismaWidgetRepo(), createTestDataViewRepo(), getWidgetDtoReader()).invoke({
            viewId,
            allViews,
          }),
        ),
      );
    const supportView = await read(support.id);
    expect(supportView).toMatchObject({ p13nId: SURFACE.dashboard, activeViewKey: support.id });
    expect(supportView.items.map((widget) => widget.name).sort()).toEqual(["Current view", "Sales total"]);
    expect((await read(ALL_VIEW_KEY)).items.map((widget) => widget.name)).toEqual(["Main"]);
    expect((await read(undefined, true)).items).toHaveLength(3);

    await runWithoutTenant(() => prisma.dataView.delete({ where: { id: support.id } }));
    expect((await read(ALL_VIEW_KEY)).items.map((widget) => widget.name).sort()).toEqual([
      "Current view",
      "Main",
      "Sales total",
    ]);
  }, 120_000);
});

describeDatabase("chart contributing records", () => {
  it("returns exact date buckets, decimals, missing groups and the ungrouped total with current permissions", async () => {
    const f = await fixture();
    const first = await f.createDeal(
      [
        [f.closedAt, instant("2026-03-31T22:30:00Z")],
        [f.score, { kind: "decimal", value: "9.00", currency: null }],
      ],
      [f.member.id],
    );
    const second = await f.createDeal([
      [f.closedAt, instant("2026-04-15T10:00:00Z")],
      [f.score, { kind: "decimal", value: "9", currency: null }],
    ]);
    const previous = await f.createDeal([
      [f.closedAt, instant("2026-03-15T10:00:00Z")],
      [f.score, { kind: "decimal", value: "10", currency: null }],
    ]);
    const missing = await f.createDeal([]);
    const query = new QueryRecordsInteractor(f.repo, f.policy);
    const inspect = async (measure: RecordMeasure, group: RecordContributionGroup | null, as = f.admin) => {
      const filter = recordContributionFilter({ measure, group, title: "Revenue", groupLabel: null });
      const translated = presentationQuery(f.deal, f.model.fields, { filters: [filter] });
      const result = await f.run(() => query.invoke(RecordQuerySchema.parse(translated)), as);
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
      if (!result.ok) throw new Error("Contribution query failed");
      return result.data.records.map((record) => record.ref.recordId).sort();
    };
    const timed = RecordMeasureSchema.parse({
      source: { typeId: f.deal },
      aggregation: "count",
      valueFieldId: null,
      groupBy: { path: [], fieldId: f.closedAt.id, dateInterval: "month", timeZone: "Europe/Berlin" },
    });
    const april = {
      record: null,
      label: { state: "value" as const, value: { kind: "date" as const, value: "2026-04-01" } },
    };
    expect(await inspect(timed, april)).toEqual([first.recordId, second.recordId].sort());
    expect(await inspect(timed, { record: null, label: { state: "missing" } })).toEqual([missing.recordId]);
    expect(await inspect(timed, null)).toEqual(
      [first, second, previous, missing].map((record) => record.recordId).sort(),
    );
    expect(
      await inspect(
        { ...timed, groupBy: { path: [], fieldId: f.score.id } },
        { record: null, label: { state: "value", value: { kind: "decimal", value: "9", currency: null } } },
      ),
    ).toEqual([first.recordId, second.recordId].sort());
    await f.run(() =>
      runInTransaction(() => f.repo.setGrants(f.deal, [{ roleId: f.memberRole.id, actions: ["readOwn"] }])),
    );
    expect(await inspect(timed, april, f.member)).toEqual([first.recordId]);
  }, 180_000);
});

describeDatabase("relationship chart drill-down", () => {
  it("returns each contributing source record once while allowing full attribution to several related groups", async () => {
    const f = await fixture();
    const organization = f.id("organization");
    const relation = f.model.relationships.find(
      (relation) =>
        (relation.sourceTypeId === f.deal && relation.targetTypeId === organization) ||
        (relation.targetTypeId === f.deal && relation.sourceTypeId === organization),
    );
    if (!relation) throw new Error("The CRM preset needs a deal/organization relationship");
    const direction = relation.sourceTypeId === f.deal ? ("outgoing" as const) : ("incoming" as const);
    async function createOrganization(name: string) {
      const result = await f.run(async () =>
        f.mutate.invoke({
          expectedRevision: await f.revision(),
          idempotencyKey: randomUUID(),
          mutation: {
            action: "create",
            typeId: organization,
            fields: [{ fieldId: f.id("organization.name"), value: { kind: "text", value: name } }],
          },
        }),
      );
      if (!result.ok || result.data.status !== "completed") throw new Error("Organization fixture failed");
      const ref = result.data.refs.find((ref) => ref.typeId === organization);
      if (!ref) throw new Error("Organization reference missing");
      return ref;
    }
    const left = await createOrganization("Left");
    const right = await createOrganization("Right");
    const shared = await f.createDeal([]);
    const single = await f.createDeal([]);
    for (const [deal, group] of [
      [shared, left],
      [shared, right],
      [single, right],
    ]) {
      const result = await f.run(async () =>
        f.mutate.invoke({
          expectedRevision: await f.revision(),
          idempotencyKey: randomUUID(),
          mutation: {
            action: "link",
            relationId: relation.id,
            source: direction === "outgoing" ? deal : group,
            target: direction === "outgoing" ? group : deal,
          },
        }),
      );
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    }
    const measure = RecordMeasureSchema.parse({
      source: { typeId: f.deal },
      aggregation: "count",
      valueFieldId: null,
      groupBy: { path: [{ relationId: relation.id, direction }], fieldId: null },
    });
    const aggregates = await f.run(() => f.measure.invoke(measure));
    if (!aggregates.ok) throw new Error("Relationship measure failed");
    const query = new QueryRecordsInteractor(f.repo, f.policy);
    for (const group of aggregates.data.groups) {
      const result = await f.run(() =>
        query.invoke(
          RecordQuerySchema.parse({
            typeId: f.deal,
            contribution: {
              measure,
              group: { record: group.record, label: group.label },
              title: "By organization",
              groupLabel: null,
            },
          }),
        ),
      );
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
      if (!result.ok) continue;
      expect(result.data.total).toBe(group.count);
      expect(result.data.records.map((record) => record.ref.recordId).sort()).toEqual(
        group.record?.recordId === left.recordId ? [shared.recordId] : [shared.recordId, single.recordId].sort(),
      );
    }
  }, 180_000);
});
