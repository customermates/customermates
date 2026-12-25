import { PermissionService } from "@/core/base/permission.service";
import type { Action } from "@/generated/prisma";
import type { CalculatedValue, RecordModel, RecordScalar } from "@/features/records/record-model.schema";
import type { RecordMutation } from "@/features/records/record-query.schema";
import type { SpreadsheetLocale } from "@/features/data-transfer/spreadsheet/spreadsheet.schema";
import type { XlsxWizardPorts } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/xlsx-import-wizard.store";

import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";
import { labels } from "@/features/data-transfer/import/xlsx/__tests__/xlsx-fixture";
import { xlsxNameOnlyField } from "@/features/data-transfer/import/xlsx/xlsx-linked-records";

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
const { createTestRecordRepo } = await import("@/tests/helpers/record-repository");
const { RecordTrashService } = await import("@/features/records/record-trash.service");
const { PrismaUserRepo } = await import("@/features/user/prisma-user.repository");
const { RecordAccessPolicy } = await import("@/features/records/record-access");
const { RecordCalculationService } = await import("@/features/records/record-calculation.service");
const { RecordWriteService } = await import("@/features/records/record-write.service");
const { MutateRecordInteractor } = await import("@/features/records/mutate-record.interactor");
const { QueryRecordsInteractor } = await import("@/features/records/query-records.interactor");
const { GetRecordChoicesInteractor } = await import("@/features/records/get-record-choices.interactor");
const { GetRecordEditorInteractor } = await import("@/features/records/get-record-editor.interactor");
const { RecordDetailLayoutReader } = await import("@/features/records/record-detail-layout-reader");
const { EmbeddedSublistReader } = await import("@/features/records/embedded-sublist-reader");
const { PrismaP13nRepo } = await import("@/features/p13n/prisma-p13n.repository");
const { ImportRecordsInteractor } = await import("@/features/data-transfer/import/import-records.interactor");
const { createCrmPreset, presetId } = await import("@/features/records/crm-preset");
const { XlsxImportWizardStore } = await import(
  "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/xlsx-import-wizard.store"
);

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const companies: string[] = [];
const text = (value: string): RecordScalar => ({ kind: "text", value });

async function fixture(prepare: (preset: RecordModel, id: (key: string) => string) => void = () => undefined) {
  const seed = await runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: {} });
    companies.push(company.id);
    const adminRole = await prisma.userRole.create({
      data: { companyId: company.id, name: "Administrator", isSystemRole: true },
    });
    const memberRole = await prisma.userRole.create({ data: { companyId: company.id, name: "Member" } });
    const [admin, member] = await Promise.all(
      [adminRole, memberRole].map((role, index) =>
        prisma.user.create({
          data: {
            companyId: company.id,
            roleId: role.id,
            firstName: index ? "Mia" : "Ada",
            lastName: index ? "Member" : "Admin",
            email: `${randomUUID()}@example.test`,
            status: "active",
          },
        }),
      ),
    );
    return { company, adminRole, memberRole, admin, member };
  });
  const admin = createMockUser({ ...seed.admin, role: { ...seed.adminRole, permissions: [] } });
  const member = createMockUser({ ...seed.member, role: { ...seed.memberRole, permissions: [] } });
  const repo = createTestRecordRepo();
  const policy = new RecordAccessPolicy(
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
    repo,
  );
  const writer = new RecordWriteService(repo, policy, new RecordCalculationService(repo));
  const mutate = new MutateRecordInteractor(
    repo,
    policy,
    writer,
    { dispatch: () => Promise.resolve() },
    new RecordTrashService(repo, new RecordCalculationService(repo)),
  );
  const query = new QueryRecordsInteractor(repo, policy);
  const importer = new ImportRecordsInteractor(repo, policy, writer);
  const choices = new GetRecordChoicesInteractor(repo, policy, query);
  const personalization = new PrismaP13nRepo();
  const editor = new GetRecordEditorInteractor(
    repo,
    policy,
    new RecordDetailLayoutReader(personalization),
    new EmbeddedSublistReader(query, personalization),
  );
  const id = (key: string) => presetId(seed.company.id, key);
  const preset = createCrmPreset(seed.company.id);
  prepare(preset, id);
  const allowMember = (key: string, actions: Action[]) =>
    repo.setGrants(id(key), [{ roleId: seed.memberRole.id, actions }]);
  await runWithTenant(admin, () =>
    runInTransaction(
      async () => {
        await repo.saveModel(preset, admin.id);
        await allowMember("deal", ["readAll"]);
        await allowMember("organization", ["readAll"]);
      },
      { timeout: 30000 },
    ),
  );
  const stored = await runWithTenant(admin, () => runInTransaction(() => repo.getModel()));
  const model = { ...stored, types: stored.types.filter((type) => type.id === id("deal")) };
  const create = async (mutation: Extract<RecordMutation, { action: "create" }>) => {
    const state = await runWithoutTenant(() =>
      prisma.recordSchemaState.findUniqueOrThrow({ where: { companyId: seed.company.id } }),
    );
    const result = await runWithTenant(admin, () =>
      mutate.invoke({ mutation, expectedRevision: state.revision, idempotencyKey: randomUUID() }),
    );
    if (!result.ok || result.data.status !== "completed") throw new Error(JSON.stringify(result));
    const ref = result.data.refs.find((candidate) => candidate.typeId === mutation.typeId);
    if (!ref) throw new Error("Fixture creation returned no reference");
    return ref;
  };
  const ports = (user: typeof admin): XlsxWizardPorts => ({
    queryRecords: async (input) => {
      const result = await runWithTenant(user, () => query.invoke(input));
      return result.ok ? { ok: true, data: result.data } : { ok: false };
    },
    listMembers: () =>
      Promise.resolve({
        members: [seed.admin, seed.member].map((user) => ({
          id: user.id,
          email: user.email,
          name: `${user.firstName} ${user.lastName}`,
        })),
        totalPages: 1,
      }),
    listChoices: async (typeId, page, pageSize) => {
      const result = await runWithTenant(user, () => choices.invoke({ typeId, page, pageSize }));
      return result.ok ? { ok: true, data: { records: result.data.records, total: result.data.total } } : { ok: false };
    },
    readList: async (typeId) => {
      const result = await runWithTenant(user, () => editor.invoke({ typeId }));
      if (!result.ok) return null;
      const { model: listModel, permittedActions } = result.data;
      return {
        label: listModel.types.find((type) => type.id === typeId)?.pluralLabel ?? "",
        nameFieldId: permittedActions.includes("create") ? xlsxNameOnlyField(listModel, typeId) : null,
      };
    },
    importRecords: async (input) => {
      const result = await runWithTenant(user, () => importer.invoke(input));
      return result.ok ? { ok: true, data: result.data } : { ok: false, message: result.error.message, fatal: false };
    },
  });
  const deals = () =>
    runWithoutTenant(() =>
      prisma.crmRecord.findMany({ where: { companyId: seed.company.id, typeId: id("deal") }, select: { id: true } }),
    );
  const grant = (key: string, actions: Action[]) =>
    runWithTenant(admin, () => runInTransaction(() => allowMember(key, actions)));
  return { seed, admin, member, id, model, full: stored, create, ports, query, deals, grant };
}

async function workbook(rows: unknown[][]): Promise<ArrayBuffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Deals");
  for (const row of rows) sheet.addRow(row);
  const written = await book.xlsx.writeBuffer();
  return new Uint8Array(written as ArrayBuffer).slice().buffer;
}

async function runWizard(
  store: InstanceType<typeof XlsxImportWizardStore>,
  file: ArrayBuffer,
  mode: "create" | "update" = "create",
  createsIn: string[] = [],
) {
  await store.load("deals.xlsx", Promise.resolve(file));
  await store.advance(String);
  await store.advance(String);
  for (const typeId of createsIn) store.setCreatesIn(typeId, true);
  await store.advance(String);
  await store.setMode(mode);
  await store.advance((issue) => `${issue.code}:${issue.value ?? ""}`);
  return store.summary;
}

afterAll(async () => {
  if (companies.length) await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: { in: companies } } }));
});

describeDatabase("XLSX import through the generic record import", () => {
  it("creates and updates records with typed values, members and links, and refuses callers without access", async () => {
    const f = await fixture();
    const acme = await f.create({
      action: "create",
      typeId: f.id("organization"),
      fields: [{ fieldId: f.id("organization.name"), value: text("Acme GmbH") }],
    });
    const file = await workbook([
      ["Name", "Stage", "Organizations", "Notes", "Assigned to"],
      ["Atlas", "qualified", "ACME GmbH", "First line\nSecond line", f.seed.admin.email],
      ["Borealis", "Won", "", "", ""],
      ["Cyclone", "Unknown", "Initech", "", ""],
    ]);

    const refused = new XlsxImportWizardStore(f.model, f.id("deal"), labels, f.ports(f.member), "en");
    const denied = await runWizard(refused, file);
    expect(denied?.created).toBe(0);
    expect(denied?.failed.map((failure) => failure.sheetRow)).toEqual([2, 3, 4]);
    expect(await f.deals()).toEqual([]);

    const store = new XlsxImportWizardStore(f.model, f.id("deal"), labels, f.ports(f.admin), "en");
    const summary = await runWizard(store, file);
    expect(store.mapping).toEqual([
      `field:${f.id("deal.name")}`,
      `field:${f.id("deal.stage")}`,
      `relationship:${f.id("deal.organizations")}`,
      `field:${f.id("deal.notes")}`,
      "assignedTo",
    ]);
    expect(summary).toEqual({
      created: 2,
      updated: 0,
      skipped: 0,
      failed: [{ sheetRow: 4, reasons: ["unknownOption:Unknown"] }],
      warned: [],
    });

    const result = await runWithTenant(f.admin, () =>
      f.query.invoke({
        typeId: f.id("deal"),
        filters: [],
        relationships: [],
        sort: [{ fieldId: f.id("deal.name"), direction: "asc" }],
        page: 1,
        pageSize: 25,
      }),
    );
    if (!result.ok) throw new Error("Deals could not be read");
    const [atlas, borealis] = result.data.records;
    const value = (record: typeof atlas, key: string) =>
      record.fields.find((field) => field.fieldId === f.id(key))?.result;
    expect(value(atlas, "deal.name")).toEqual({ state: "value", value: text("Atlas") });
    expect(value(atlas, "deal.stage")).toEqual({
      state: "value",
      value: { kind: "select", value: f.id("deal.stage.qualified") },
    });
    expect(value(borealis, "deal.stage")).toEqual({
      state: "value",
      value: { kind: "select", value: f.id("deal.stage.won") },
    });
    const notes = value(atlas, "deal.notes");
    expect(notes?.state === "value" && notes.value.kind === "richText" && notes.value.documentJson).toContain(
      "Second line",
    );
    expect(atlas.assignedUserIds).toEqual([f.seed.admin.id]);
    const links = await runWithoutTenant(() =>
      prisma.recordLink.findMany({
        where: { companyId: f.seed.company.id, relationId: f.id("deal.organizations") },
        select: { sourceId: true, targetId: true },
      }),
    );
    expect(links).toEqual([{ sourceId: atlas.ref.recordId, targetId: acme.recordId }]);

    const update = new XlsxImportWizardStore(f.model, f.id("deal"), labels, f.ports(f.admin), "en");
    const updated = await runWizard(
      update,
      await workbook([
        ["Name", "Stage"],
        ["atlas", "Won"],
        ["Zephyr", "Lost"],
      ]),
      "update",
    );
    expect(update.matchKey).toBe(`field:${f.id("deal.name")}`);
    expect(updated).toEqual({ created: 0, updated: 1, skipped: 1, failed: [], warned: [] });
    expect(await f.deals()).toHaveLength(2);
    const after = await runWithTenant(f.admin, () =>
      f.query.invoke({
        typeId: f.id("deal"),
        filters: [],
        relationships: [],
        sort: [{ fieldId: f.id("deal.name"), direction: "asc" }],
        page: 1,
        pageSize: 25,
      }),
    );
    if (!after.ok) throw new Error("Deals could not be read");
    expect(value(after.data.records[0], "deal.stage")).toEqual({
      state: "value",
      value: { kind: "select", value: f.id("deal.stage.won") },
    });
    expect(value(after.data.records[0], "deal.notes")).toEqual(value(atlas, "deal.notes"));
  }, 120_000);

  it("creates each organization a file names once, only for a person who may create it, and keeps stored links", async () => {
    const f = await fixture((preset, id) => {
      const relation = preset.relationships.find((candidate) => candidate.id === id("deal.organizations"));
      if (relation) relation.sourceCardinality = "one";
    });
    const organization = f.id("organization");
    const relationId = f.id("deal.organizations");
    await f.create({
      action: "create",
      typeId: organization,
      fields: [{ fieldId: f.id("organization.name"), value: text("Acme GmbH") }],
    });
    await f.grant("deal", ["readAll", "create", "update"]);
    const read = async (key: string) => {
      const result = await runWithTenant(f.admin, () =>
        f.query.invoke({
          typeId: f.id(key),
          filters: [],
          relationships: [],
          sort: [{ fieldId: f.id(`${key}.name`), direction: "asc" }],
          page: 1,
          pageSize: 25,
          includeRelationships: key === "deal" ? [{ relationId, direction: "outgoing", limit: 5 }] : undefined,
        }),
      );
      if (!result.ok) throw new Error(`${key} could not be read`);
      const nameOf = (value: CalculatedValue | undefined) =>
        value?.state === "value" && value.value.kind === "text" ? value.value.value : null;
      return result.data.records.map((record) =>
        [
          nameOf(record.fields.find((field) => field.fieldId === f.id(`${key}.name`))?.result),
          ...record.relationships.flatMap((related) => related.records.map((linked) => nameOf(linked.title))),
        ].join(" > "),
      );
    };
    const run = async (user: typeof f.admin, rows: string[][], mode: "create" | "update" = "create") => {
      const store = new XlsxImportWizardStore(f.model, f.id("deal"), labels, f.ports(user), "en");
      const file = await workbook([["Name", "Organizations"], ...rows]);
      return { store, summary: await runWizard(store, file, mode, [organization]) };
    };

    const refused = await run(f.member, [
      ["Atlas", "Initech"],
      ["Borealis", "acme gmbh"],
    ]);
    expect(refused.store.unknownRecords).toEqual([
      { typeId: organization, names: ["Initech"], label: "Organizations", creatable: false, create: true },
    ]);
    expect(refused.summary).toMatchObject({
      created: 2,
      failed: [],
      warned: [{ sheetRow: 2, reasons: ["unknownRecord:Initech"] }],
    });
    expect(await read("organization")).toEqual(["Acme GmbH"]);

    const allowed = await run(f.admin, [
      ["Cyclone", "Initech"],
      ["Dorado", " INITECH "],
      ["Eclipse", "Umbrella"],
    ]);
    expect(allowed.summary).toMatchObject({ created: 3, failed: [], warned: [] });
    expect(allowed.store.createdInLists).toEqual([{ label: "Organizations", count: 2 }]);
    expect(await read("organization")).toEqual(["Acme GmbH", "Initech", "Umbrella"]);

    const updated = await run(
      f.admin,
      [
        ["Atlas", "Hooli"],
        ["Borealis", "Vandelay"],
        ["Cyclone", "Umbrella"],
        ["Dorado", "Initech"],
      ],
      "update",
    );
    expect(updated.summary).toMatchObject({
      created: 0,
      failed: [],
      warned: [
        { sheetRow: 3, reasons: ["alreadyLinked:Vandelay"] },
        { sheetRow: 4, reasons: ["alreadyLinked:Umbrella"] },
      ],
    });
    expect(await read("organization")).toEqual(["Acme GmbH", "Hooli", "Initech", "Umbrella"]);
    expect(await read("deal")).toEqual([
      "Atlas > Hooli",
      "Borealis > Acme GmbH",
      "Cyclone > Initech",
      "Dorado > Initech",
      "Eclipse > Umbrella",
    ]);
  }, 120_000);

  it("imports phone columns into Channels in the importer's country and keeps a record's other channels", async () => {
    const f = await fixture();
    const contact = f.id("contact");
    const ada = await f.create({
      action: "create",
      typeId: contact,
      fields: [{ fieldId: f.id("contact.firstName"), value: text("Ada") }],
      identities: [{ provider: "mail", value: "ada@example.test" }],
    });
    const channels = async (recordId: string) =>
      (
        await runWithoutTenant(() =>
          prisma.recordIdentityLink.findMany({
            where: { companyId: f.seed.company.id, typeId: contact, recordId },
            include: { identity: true },
          }),
        )
      )
        .map(({ identity }) => `${identity.provider}:${identity.value}`)
        .sort();

    const created = new XlsxImportWizardStore(f.full, contact, labels, f.ports(f.admin), "de", "de");
    expect(
      await runWizard(
        created,
        await workbook([
          ["First name", "Telefon", "Mobile"],
          ["Grace", "0621 123456", "0049 170 1234567; 0621 123456"],
          ["Linus", "12", ""],
        ]),
      ),
    ).toEqual({
      created: 1,
      updated: 0,
      skipped: 0,
      failed: [{ sheetRow: 3, reasons: ["invalidChannel:12"] }],
      warned: [],
    });
    expect(created.mapping).toEqual([`field:${f.id("contact.firstName")}`, "channels", "channels"]);
    const grace = await runWithoutTenant(() =>
      prisma.recordValue.findFirstOrThrow({
        where: { companyId: f.seed.company.id, fieldId: f.id("contact.firstName"), textValue: "Grace" },
      }),
    );
    expect(await channels(grace.recordId)).toEqual(["phone:+491701234567", "phone:+49621123456"]);

    const updated = new XlsxImportWizardStore(f.full, contact, labels, f.ports(f.admin), "de", "de");
    expect(
      await runWizard(
        updated,
        await workbook([
          ["Record ID", "Phone"],
          [ada.recordId, "0621 123456"],
        ]),
        "update",
      ),
    ).toEqual({ created: 0, updated: 1, skipped: 0, failed: [], warned: [] });
    expect(await channels(ada.recordId)).toEqual(["mail:ada@example.test", "phone:+49621123456"]);
  }, 120_000);

  it("stores the amounts of a CSV file with thousands separators at their full size", async () => {
    const f = await fixture();
    const price = f.id("service.amount");
    const imported = async (locale: SpreadsheetLocale, name: string, amounts: string[]) => {
      const csv = ["Name;Price", ...amounts.map((amount, index) => `${name} ${index};${amount}`)].join("\n");
      const store = new XlsxImportWizardStore(f.full, f.id("service"), labels, f.ports(f.admin), locale);
      await store.load(`${name}.csv`, Promise.resolve(new TextEncoder().encode(csv).buffer as ArrayBuffer));
      await store.advance(String);
      expect(store.mapping).toEqual([`field:${f.id("service.name")}`, `field:${price}`]);
      await store.advance(String);
      const previewed = store.previewRows.map((row) => row.values[1]?.value);
      await store.advance(String);
      await store.advance((issue) => `${issue.code}:${issue.value ?? ""}`);
      const result = await runWithTenant(f.admin, () =>
        f.query.invoke({
          typeId: f.id("service"),
          filters: [{ fieldId: f.id("service.name"), operator: "startsWith", value: text(name) }],
          relationships: [],
          sort: [{ fieldId: f.id("service.name"), direction: "asc" }],
          page: 1,
          pageSize: 25,
        }),
      );
      if (!result.ok) throw new Error("Services could not be read");
      const stored = result.data.records.map(
        (record) => record.fields.find((field) => field.fieldId === price)?.result,
      );
      return { failed: store.summary?.failed, previewed, stored };
    };
    const amount = (value: string): RecordScalar => ({ kind: "decimal", value, currency: "EUR" });

    for (const [locale, name, amounts] of [
      ["de", "Dotted", ["12.500 €", "12.500", "1.234.567"]],
      ["en", "Foreign", ["12.500 €", "12.500", "1.234.567"]],
      ["de", "Comma", ["12,500", "€12,500.00", "1,234,567"]],
    ] as const) {
      const values = ["12500", "12500", "1234567"].map(amount);
      expect(await imported(locale, name, [...amounts]), name).toEqual({
        failed: [],
        previewed: values,
        stored: values.map((value) => ({ state: "value", value })),
      });
    }
    expect(await imported("de", "Mixed", ["1.234,50", "1,234.50", "40"])).toEqual({
      failed: [
        { sheetRow: 2, reasons: ["invalidNumber:1.234,50"] },
        { sheetRow: 3, reasons: ["invalidNumber:1,234.50"] },
      ],
      previewed: [undefined, undefined, amount("40")],
      stored: [{ state: "value", value: amount("40") }],
    });
  }, 120_000);
});
