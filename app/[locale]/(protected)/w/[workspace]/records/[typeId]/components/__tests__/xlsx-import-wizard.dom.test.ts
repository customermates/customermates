import type { Root } from "react-dom/client";
import type { ImportRecordsInput } from "@/features/data-transfer/record-transfer.schema";
import type { AppLocale } from "@/i18n/locale-registry";
import type { XlsxWizardPorts } from "../xlsx-import-wizard.store";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IntlStore } from "@/core/stores/intl.store";
import {
  COMPANY,
  companyName,
  CONTACT,
  CONTACT_COMPANY,
  contactFields,
  contactModel,
  fields,
  labels,
  model,
  PROJECT,
  PROJECT_COMPANY,
} from "@/features/data-transfer/import/xlsx/__tests__/xlsx-fixture";
import { XLSX_SKIP_KEY } from "@/features/data-transfer/import/xlsx/xlsx-mapping";
import { reasonsOfInvalidControls } from "@/tests/helpers/invalid-controls";

const harness = vi.hoisted(() => ({ intlStore: null as unknown }));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations:
    () =>
    (key: string, values: Record<string, string | number | undefined> = {}) => {
      if (key === "CreatePalette.quoted") return `“${values.text}”`;
      const { value, fields, columns, names, name, count, list, timeZone, country } = values;
      const shown = value ?? fields ?? columns ?? names ?? name ?? count;
      return [key, shown, list, timeZone, country].filter((part) => part !== undefined).join(":");
    },
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ intlStore: harness.intlStore }) }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));

import { XlsxImportWizard } from "../xlsx-import-wizard";
import { XlsxImportWizardStore } from "../xlsx-import-wizard.store";

let container: HTMLDivElement;
let root: Root;

const keyOf = new Map(Object.values(fields).map(({ id, label }) => [label, `field:${id}`]));

function render(store: XlsxImportWizardStore, locale: AppLocale = "en") {
  const intlStore = new IntlStore({ userStore: { user: null }, localeStore: { locale } } as never);
  intlStore.markClientHydrated();
  harness.intlStore = intlStore;
  act(() => root.render(createElement(XlsxImportWizard, { store })));
}

async function mapping(
  locale: AppLocale,
  rows: string[],
  header = "Name;Budget;Start date;Active;Notes",
  ports: Partial<XlsxWizardPorts> = {},
) {
  const store = new XlsxImportWizardStore(model, PROJECT, labels, ports as XlsxWizardPorts, locale);
  const csv = [header, ...rows].join("\n");
  await store.load("projects.csv", Promise.resolve(new TextEncoder().encode(csv).buffer as ArrayBuffer));
  await store.advance(String);
  expect(store.mapping).toEqual(header.split(";").map((label) => keyOf.get(label)));
  return store;
}

async function preview(...[locale, ...file]: Parameters<typeof mapping>) {
  const store = await mapping(locale, ...file);
  await store.advance(String);
  render(store, locale);
  return tableCells();
}

function tableCells() {
  return [...container.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].slice(1).map((cell) => cell.textContent?.replace(/\s/gu, " ")),
  );
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("the columns of a spreadsheet import", () => {
  it("says at both columns that go to the same field what is wrong", async () => {
    const store = await mapping("en", ["Atlas;12.500;03/04/2026;yes;Hello"]);
    render(store);
    expect(reasonsOfInvalidControls(container)).toEqual([]);

    act(() => store.setTarget(4, `field:${fields.name.id}`));

    const duplicate = "DataTransfer.xlsxImport.duplicate";
    expect([...container.querySelectorAll('[aria-invalid="true"]')].map(({ id }) => id)).toEqual([
      "xlsx-import-target-0",
      "xlsx-import-target-4",
    ]);
    expect(reasonsOfInvalidControls(container)).toEqual([duplicate, duplicate]);
  });
});

describe("spreadsheet import preview", () => {
  it("shows amounts and dates as they will be stored, in the person's language", async () => {
    const rows = ["Atlas;12.500;03/04/2026;ja;Hello", "Borealis;0,5;;;"];
    expect(await preview("de", ["Atlas;12.500;03/04/2026;ja;Hello"])).toEqual([
      ["Atlas", "12.500,00 €", "3. Apr. 2026", "RecordModel.yes", "Hello"],
    ]);
    expect(await preview("en", ["Atlas;12.500;03/04/2026;yes;Hello"])).toEqual([
      ["Atlas", "€12,500.00", "Mar 4, 2026", "RecordModel.yes", "Hello"],
    ]);
    expect(await preview("en", rows)).toEqual([
      ["Atlas", "€12,500.00", "Mar 4, 2026", "RecordModel.yes", "Hello"],
      ["Borealis", "€0.50", "", "", ""],
    ]);
  });

  it("keeps the original text next to the problem of a cell that cannot be read", async () => {
    const [first] = await preview("de", ["Atlas;1.234,50;;;", "Borealis;1,234.50;;;"]);
    expect(first[1]).toBe("1.234,50DataTransfer.xlsxImport.issues.invalidNumber:1.234,50");
  });

  it("says that an option or a member does not exist instead of taking a similar one", async () => {
    const members = [{ id: "30000000-0000-4000-8000-000000000001", email: "ada@example.test", name: "Ada Lovelace" }];
    const listMembers = () => Promise.resolve({ members, totalPages: 1 });
    const rows = ["Atlas;in bearbeitung;ada lovelace", "Borealis;In-Bearbeitung;Ada-Lovelace"];
    const [first, second] = await preview("en", rows, "Name;Status;Lead", { listMembers });
    expect(first.join(" ")).not.toContain("DataTransfer.xlsxImport.issues");
    expect(second).toEqual([
      "Borealis",
      "In-BearbeitungDataTransfer.xlsxImport.issues.unknownOption:In-Bearbeitung",
      "Ada-LovelaceDataTransfer.xlsxImport.issues.unknownMember:Ada-Lovelace",
    ]);
  });

  it.each([
    ["Name;Kickoff;Visit", ["timeZone:Kickoff and Visit:Europe/Berlin"]],
    [
      "Name;Kickoff (America/New_York);Visit",
      ["timeZone:Kickoff:America/New_York timeZoneShown:Europe/Berlin", "timeZone:Visit:Europe/Berlin"],
    ],
    ["Name;Start date;Notes", []],
  ])("names the time zone of the times under %s", async (header, sentences) => {
    const visit = { ...fields.kickoff, id: "20000000-0000-4000-8000-000000000900", label: "Visit" };
    const dated = { ...model, fields: [...model.fields, visit] };
    const store = new XlsxImportWizardStore(dated, PROJECT, labels, {} as never, "en", null, "Europe/Berlin");
    const csv = `${header}\nAtlas;2026-07-01 14:30;2026-07-01 18:00`;
    await store.load("projects.csv", Promise.resolve(new TextEncoder().encode(csv).buffer as ArrayBuffer));
    await store.advance(String);
    await store.advance(String);
    render(store);
    const texts = [...container.querySelectorAll("p")].map((element) => element.textContent ?? "");
    expect(
      texts.filter((text) => text.includes("timeZone")).map((text) => text.replaceAll("DataTransfer.xlsxImport.", "")),
    ).toEqual(sentences);
  });
});

async function mapColumns(
  header: string,
  rows: string,
  ports: Partial<XlsxWizardPorts> = {},
  country: string | null = null,
) {
  const store = new XlsxImportWizardStore(contactModel(), CONTACT, labels, ports as XlsxWizardPorts, "en", country);
  const csv = new TextEncoder().encode(`${header}\n${rows}`).buffer as ArrayBuffer;
  await store.load("contacts.csv", Promise.resolve(csv));
  await store.advance(String);
  return store;
}

const nameKey = `field:${contactFields.name.id}`;

const advance = (store: XlsxImportWizardStore) => act(() => store.advance(String));

const describeNote = ({ code, value, reason }: { code: string; value?: string; reason?: string }) =>
  [code, value, reason].filter(Boolean).join(": ");

async function finish(store: XlsxImportWizardStore) {
  await advance(store);
  await act(() => store.advance(describeNote));
}

function acceptRecords({ document, mode }: ImportRecordsInput) {
  const count = document.records.length;
  const data = { linked: 0, schemaRevision: model.revision };
  return Promise.resolve({
    ok: true,
    data: mode === "create" ? { created: count, updated: 0, ...data } : { created: 0, updated: count, ...data },
  });
}

describe("spreadsheet import phone numbers", () => {
  const picker = () => container.querySelector<HTMLElement>("#xlsx-import-phone-country");

  async function previewNumbers(rows: string, country: string | null, header = "Name;Phone") {
    const importRecords = vi.fn(acceptRecords);
    const store = await mapColumns(header, rows, { importRecords } as never, country);
    render(store);
    await advance(store);
    return { store, importRecords };
  }

  it("shows every number as it will be stored for the country, which the person can change", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    const rows = "Ada;(415) 555-0132\nBob;0049 171 1234567, bob@example.test\nCleo;";
    const { store, importRecords } = await previewNumbers(rows, "de");
    expect(container.textContent).toContain("DataTransfer.xlsxImport.phoneCountry:1");
    expect(picker()?.textContent).toContain("Germany");
    expect(tableCells().map(([, phone]) => phone)).toEqual(["+494155550132", "+491711234567, bob@example.test", ""]);

    act(() => picker()?.click());
    const option = [...document.querySelectorAll<HTMLElement>("[cmdk-item]")].find((item) =>
      item.textContent?.includes("United States"),
    );
    act(() => option?.click());
    expect(picker()?.textContent).toContain("United States");
    expect(tableCells().map(([, phone]) => phone)).toEqual(["+14155550132", "+491711234567, bob@example.test", ""]);

    await finish(store);
    const [{ document: imported }] = importRecords.mock.calls[0];
    expect(imported.records.map(({ identities }) => identities?.map(({ value }) => value))).toEqual([
      ["+14155550132"],
      ["+491711234567", "bob@example.test"],
      undefined,
    ]);
    expect(store.summary).toMatchObject({ created: 3, failed: [], warned: [] });
  });

  it("asks for the country when it is not known", async () => {
    const { store } = await previewNumbers("Ada;030 23125000", null);
    expect(picker()?.textContent).toContain("Common.ariaLabels.selectOption");
    expect(tableCells()).toEqual([["Ada", "030 23125000"]]);
    expect(store.canAdvance).toBe(false);
    act(() => store.setPhoneCountry("de"));
    expect(tableCells()).toEqual([["Ada", "+493023125000"]]);
    expect(store.canAdvance).toBe(true);
  });

  it("brings in a row without the number that is not valid in the country and names it", async () => {
    const { store, importRecords } = await previewNumbers("Ada;030 23125000, ada@example.test", "us");
    const note = "DataTransfer.xlsxImport.issues.invalidPhoneIn:030 23125000:United States";
    expect(tableCells()).toEqual([["Ada", `ada@example.test${note}`]]);
    expect(container.textContent).toContain("DataTransfer.xlsxImport.previewHint:0");

    await finish(store);
    const [record] = importRecords.mock.calls[0][0].document.records;
    expect(record.identities?.map(({ value }) => value)).toEqual(["ada@example.test"]);
    expect(store.summary).toMatchObject({
      created: 1,
      failed: [],
      warned: [{ sheetRow: 2, reasons: ["invalidPhone: 030 23125000"] }],
    });
  });

  it.each([
    ["every number has a country code", "Name;Phone", "Ada;+49 30 23125000\nBob;0044 20 7946 0000"],
    ["no column holds phone numbers", "Name;Email", "Ada;ada@example.test"],
  ])("does not ask for a country when %s", async (_, header, rows) => {
    const { store } = await previewNumbers(rows, null, header);
    expect(picker()).toBeNull();
    expect(store.canAdvance).toBe(true);
  });
});

describe("spreadsheet import columns", () => {
  it("joins a first and a last name that are both put into the name field by hand", async () => {
    const name = `field:${contactFields.name.id}`;
    const store = await mapColumns("First Name;Last Name;City", "Ada;Lovelace;London");
    for (const column of [0, 1]) store.setTarget(column, XLSX_SKIP_KEY);
    store.setTarget(1, name);
    expect(store.mapping).toEqual([XLSX_SKIP_KEY, name, XLSX_SKIP_KEY]);
    store.setTarget(0, name);
    expect(store.mapping).toEqual([`${name}:first`, `${name}:last`, XLSX_SKIP_KEY]);
    expect(store.duplicates).toEqual([]);

    store.setTarget(1, XLSX_SKIP_KEY);
    store.setTarget(0, name);
    store.setTarget(2, name);
    expect(store.duplicates).toEqual([name]);
  });

  const missing = "DataTransfer.xlsxImport.missingFields:Contact";
  const alert = () => container.querySelector('[role="alert"]')?.textContent;

  it("names a required field that no column fills in every step and does not start without it", async () => {
    const store = await mapColumns("Person;Email", "Ada Lovelace;ada@example.test");
    act(() => store.setTarget(0, XLSX_SKIP_KEY));
    render(store);
    expect(alert()).toBe(missing);
    await advance(store);
    expect(alert()).toBe(missing);
    expect(container.textContent).not.toContain("DataTransfer.xlsxImport.previewHint");
    await advance(store);
    expect(alert()).toBe(missing);
    expect(store.canAdvance).toBe(false);

    act(() => {
      store.back();
      store.back();
      store.setTarget(0, nameKey);
    });
    expect(alert()).toBeUndefined();
    await advance(store);
    expect(container.textContent).toContain("DataTransfer.xlsxImport.previewHint:0");
    await advance(store);
    expect(alert()).toBeUndefined();
    expect(store.canAdvance).toBe(true);
  });

  it("asks for required fields only when the rows become new records", async () => {
    const recordId = "50000000-0000-4000-8000-000000000001";
    const queryRecords = () =>
      Promise.resolve({ ok: true, data: { records: [{ ref: { typeId: CONTACT, recordId } }], total: 1 } });
    const store = await mapColumns("Record ID;Email", `${recordId};ada@example.test`, { queryRecords } as never);
    render(store);
    await advance(store);
    expect(alert()).toBeUndefined();
    expect(container.textContent).toContain("DataTransfer.xlsxImport.previewHint:0");
    await advance(store);
    expect([alert(), store.canAdvance]).toEqual([missing, false]);
    await act(() => store.setMode("update"));
    expect([alert(), store.canAdvance]).toEqual([undefined, true]);
  });

  it("shows an empty required cell as a problem of its row before the import", async () => {
    const store = await mapColumns("Name;Email", "Ada Lovelace;ada@example.test\n;bob@example.test");
    render(store);
    await advance(store);
    expect(container.textContent).toContain("DataTransfer.xlsxImport.previewHint:1");
    expect(tableCells()).toEqual([
      ["Ada Lovelace", "ada@example.test"],
      ["DataTransfer.xlsxImport.issues.required:Contact", "bob@example.test"],
    ]);
  });

  it("names the columns that are left out", async () => {
    const leftOut = () => container.querySelector('[data-testid="xlsx-import-left-out"]')?.textContent;
    const store = await mapColumns("Name;City;;Last contact;", "Ada Lovelace;London;VIP;2026-11-03;");
    render(store);
    const columns = "DataTransfer.xlsxImport.leftOut:City, DataTransfer.xlsxImport.column:C, and Last contact";
    expect(leftOut()).toBe(columns);
    await advance(store);
    expect(leftOut()).toBe(columns);

    const headers = Array.from({ length: 23 }, (_, index) => `Extra ${index + 1}`);
    render(await mapColumns(["Name", ...headers].join(";"), "Ada Lovelace"));
    expect(leftOut()).toMatch(/:Extra 1, .*, Extra 20 DataTransfer\.xlsxImport\.more:3$/u);
  });
});

describe("spreadsheet import into existing records", () => {
  it("names the rows it could not check when the list is longer than the import reads", async () => {
    const matchKey = `field:${fields.name.id}`;
    const queryRecords = ({ page }: { page: number }) =>
      Promise.resolve({
        ok: true,
        data: {
          records: [
            {
              ref: { typeId: PROJECT, recordId: `50000000-0000-4000-8000-0000000000${10 + page}` },
              version: 1,
              fields: [
                {
                  fieldId: fields.name.id,
                  result: { state: "value", value: { kind: "text", value: page === 1 ? "Atlas" : `Project ${page}` } },
                },
              ],
              assignedUserIds: [],
            },
          ],
          total: 20_500,
        },
      });
    const data = { created: 0, updated: 1, linked: 0, unlinked: 0, schemaRevision: model.revision };
    const importRecords = () => Promise.resolve({ ok: true, data });
    const store = new XlsxImportWizardStore(model, PROJECT, labels, { queryRecords, importRecords } as never, "en");
    const csv = "Name;Notes\nAtlas;Hello\nBorealis;Hello";
    const describeIssue = ({ code, value }: { code: string; value?: string }) => `${code}: ${value}`;
    await store.load("projects.csv", Promise.resolve(new TextEncoder().encode(csv).buffer as ArrayBuffer));
    await store.advance(describeIssue);
    await store.advance(describeIssue);
    await store.advance(describeIssue);
    await store.setMode("update");
    store.setMatchKey(matchKey);
    await store.advance(describeIssue);

    expect(store.summary).toEqual({
      created: 0,
      updated: 1,
      skipped: 0,
      failed: [{ sheetRow: 3, reasons: ["lookupUnavailable: Borealis"] }],
      warned: [],
    });
  });

  const recordIds = [1, 2].map((index) => `50000000-0000-4000-8000-00000000000${index}`);

  async function matchContacts(row: string, total = 1) {
    const name = { state: "value", value: { kind: "text", value: "Ada Lovelace" } };
    const queryRecords = vi.fn((_: unknown) =>
      Promise.resolve({
        ok: true,
        data: {
          records: [
            {
              ref: { typeId: CONTACT, recordId: recordIds[0] },
              version: 1,
              fields: [{ fieldId: contactFields.name.id, result: name }],
              assignedUserIds: [],
            },
          ],
          total,
        },
      }),
    );
    const importRecords = vi.fn((_: ImportRecordsInput) =>
      Promise.resolve({ ok: true, data: { created: 0, updated: 1, linked: 0, schemaRevision: model.revision } }),
    );
    const store = await mapColumns("Record ID;Name", row, { queryRecords, importRecords } as never);
    expect(store.mapping).toEqual(["recordId", nameKey]);
    render(store);
    await advance(store);
    await advance(store);
    await act(() => store.setMode("update"));
    return { store, queryRecords, importRecords, choices: store.matchChoices.map((choice) => choice.key) };
  }

  const foreign = "DataTransfer.xlsxImport.foreignRecordIds";

  it("matches by the record ID when the file holds an ID of this list", async () => {
    const { store, choices } = await matchContacts(`${recordIds[0].toUpperCase()};Ada King`);
    expect(choices).toEqual([nameKey, "recordId"]);
    expect(store.matchKey).toBe("recordId");
    expect(container.textContent).not.toContain(foreign);

    store.setMatchKey(nameKey);
    act(() => store.back());
    await advance(store);
    expect(store.matchKey).toBe(nameKey);
  });

  it("matches by the name when the record IDs belong to another program", async () => {
    const { store, queryRecords, importRecords, choices } = await matchContacts(`${recordIds[1]};Ada Lovelace`);
    expect(choices).toEqual([nameKey]);
    expect(store.matchKey).toBe(nameKey);
    expect(container.textContent).toContain(foreign);
    await advance(store);
    expect(store.summary).toMatchObject({ updated: 1, skipped: 0, failed: [] });
    expect(importRecords.mock.calls[0][0].document.records[0].ref.recordId).toBe(recordIds[0]);
    expect(queryRecords).toHaveBeenCalledOnce();
  });

  it("keeps the record ID when the list is longer than the import reads", async () => {
    const { store, choices } = await matchContacts(`${recordIds[1]};Ada Lovelace`, 20_500);
    expect(choices).toEqual([nameKey, "recordId"]);
    expect(store.matchKey).toBe("recordId");
    expect(container.textContent).not.toContain(foreign);
  });
});

describe("spreadsheet import links", () => {
  function companyPorts(names: string[], nameFieldId: string | null = companyName.id) {
    const records = names.map((value, index) => ({
      ref: { typeId: COMPANY, recordId: `40000000-0000-4000-8000-00000000000${index + 1}` },
      title: { state: "value", value: { kind: "text", value } },
    }));
    return {
      listChoices: () => Promise.resolve({ ok: true, data: { records, total: records.length } }),
      readList: () => Promise.resolve({ label: "Companies", nameFieldId }),
      importRecords: vi.fn(acceptRecords),
    };
  }

  const checkbox = () => container.querySelector<HTMLButtonElement>("#xlsx-import-create-companies");
  const shownNames = () => container.querySelector("#xlsx-import-create-companies-names")?.textContent;
  const unknown = "“Initech” and “Umbrella”:Companies";
  const rows = "Ada;Initech\nBob; INITECH\nCleo;acme\nDan;Umbrella\nEve;";

  async function previewCompanies(ports: ReturnType<typeof companyPorts>, table = rows) {
    const store = await mapColumns("Name;Company", table, ports as never);
    expect(store.mapping).toEqual([nameKey, `relationship:${CONTACT_COMPANY}`]);
    render(store);
    await advance(store);
    return store;
  }

  it("links a row only to the record whose title is written the same", async () => {
    const ports = companyPorts(["Phase 11", "C GmbH", "C++ GmbH"]);
    const store = new XlsxImportWizardStore(model, PROJECT, labels, ports as never, "en");
    const csv = "Name;Companies\nAtlas;Phase 1.1\nBorealis;c++ gmbh";
    await store.load("projects.csv", Promise.resolve(new TextEncoder().encode(csv).buffer as ArrayBuffer));
    await store.advance(String);
    expect(store.mapping).toEqual([`field:${fields.name.id}`, `relationship:${PROJECT_COMPANY}`]);
    await store.advance(String);

    expect(
      store.previewRows.map(({ issues, notes }) => [issues, notes.map(({ code, value }) => ({ code, value }))]),
    ).toEqual([
      [[], [{ code: "unknownRecord", value: "Phase 1.1" }]],
      [[], []],
    ]);
  });

  it("brings in rows with an unknown company and names the links that stay empty", async () => {
    const ports = companyPorts(["Acme"]);
    const store = await previewCompanies(ports);
    expect(container.textContent).toContain("DataTransfer.xlsxImport.previewHint:0");
    expect(container.textContent).toContain("DataTransfer.xlsxImport.createIn:2:Companies");
    expect(checkbox()?.getAttribute("aria-checked")).toBe("false");
    expect(shownNames()).toBe(`DataTransfer.xlsxImport.notInList:${unknown} DataTransfer.xlsxImport.linksStayEmpty`);
    const note = "DataTransfer.xlsxImport.issues.unknownRecord";
    expect(tableCells()).toEqual([
      ["Ada", `Initech${note}:Initech`],
      ["Bob", `INITECH${note}:INITECH`],
      ["Cleo", "acme"],
      ["Dan", `Umbrella${note}:Umbrella`],
      ["Eve", ""],
    ]);

    await finish(store);
    expect(ports.importRecords).toHaveBeenCalledOnce();
    expect(store.summary).toEqual({
      created: 5,
      updated: 0,
      skipped: 0,
      failed: [],
      warned: [
        { sheetRow: 2, reasons: ["unknownRecord: Initech"] },
        { sheetRow: 3, reasons: ["unknownRecord: INITECH"] },
        { sheetRow: 5, reasons: ["unknownRecord: Umbrella"] },
      ],
    });
    expect(container.textContent).not.toContain("DataTransfer.xlsxImport.createdIn");
    expect(container.querySelector('[data-testid="xlsx-import-warnings"]')?.textContent).toContain("Umbrella");
  });

  it("creates each unknown company once when the person asks for it and links the rows to it", async () => {
    const ports = companyPorts(["Acme"]);
    const store = await previewCompanies(ports);
    act(() => checkbox()?.click());
    expect(checkbox()?.getAttribute("aria-checked")).toBe("true");
    expect(shownNames()).toBe(`DataTransfer.xlsxImport.notInList:${unknown}`);
    expect(tableCells().map(([, company]) => company)).toEqual(["Initech", "INITECH", "acme", "Umbrella", ""]);

    await finish(store);
    const [companies, contacts] = ports.importRecords.mock.calls.map(([{ document }]) => document);
    expect(ports.importRecords).toHaveBeenCalledTimes(2);
    expect([companies.typeId, contacts.typeId]).toEqual([COMPANY, CONTACT]);
    expect(companies.records.map(({ fields: [name] }) => name)).toEqual(
      ["Initech", "Umbrella"].map((value) => ({
        fieldId: companyName.id,
        result: { state: "value", value: { kind: "text", value } },
      })),
    );
    const [initech, umbrella] = companies.records.map(({ ref }) => ref.recordId);
    const acme = "40000000-0000-4000-8000-000000000001";
    const [ada, bob, cleo, dan] = contacts.records.map(({ ref }) => ref.recordId);
    expect(contacts.links.map(({ source, target }) => [source.recordId, target.recordId])).toEqual([
      [ada, initech],
      [bob, initech],
      [cleo, acme],
      [dan, umbrella],
    ]);
    expect(store.summary).toEqual({ created: 5, updated: 0, skipped: 0, failed: [], warned: [] });
    expect([store.processed, store.total]).toEqual([7, 7]);
    const lines = [...container.querySelectorAll('[data-testid="xlsx-import-summary"] li')];
    expect(lines.slice(0, 2).map((line) => line.textContent)).toEqual([
      "DataTransfer.xlsxImport.created:5",
      "DataTransfer.xlsxImport.createdIn:2:Companies",
    ]);
  });

  it("shows where a new name begins and ends when it has a comma in it", async () => {
    await previewCompanies(companyPorts(["Acme"]), 'Ada;"Initech, Inc."\nBob;Umbrella');
    expect(container.textContent).toContain("DataTransfer.xlsxImport.createIn:2:Companies");
    expect(shownNames()).toContain("“Initech, Inc.” and “Umbrella”");
  });

  it("does not offer to create companies when their list does not allow it", async () => {
    const ports = companyPorts(["Acme"], null);
    const store = await previewCompanies(ports);
    expect(checkbox()).toBeNull();
    expect(container.textContent).not.toContain("DataTransfer.xlsxImport.createIn");
    expect(shownNames()).toBe(`DataTransfer.xlsxImport.notInList:${unknown} DataTransfer.xlsxImport.linksStayEmpty`);
    store.setCreatesIn(COMPANY, true);
    await finish(store);
    expect(ports.importRecords).toHaveBeenCalledOnce();
    expect(store.summary?.warned).toHaveLength(3);
  });

  it("imports nothing more when the companies could not be created because the lists changed", async () => {
    const importRecords = vi.fn(() => Promise.resolve({ ok: false, message: "Lists changed.", fatal: true }));
    const store = await previewCompanies({ ...companyPorts(["Acme"]), importRecords } as never);
    act(() => checkbox()?.click());
    await finish(store);
    expect(importRecords).toHaveBeenCalledOnce();
    expect(store.summary?.created).toBe(0);
    expect(store.summary?.failed.map(({ reasons }) => reasons)).toEqual(Array(5).fill(["Lists changed."]));
  });

  it("links the rows to the companies it could create and names the one that was refused", async () => {
    const refusal = { ok: false, message: "This name is too long.", fatal: false };
    const importRecords = vi.fn((request: ImportRecordsInput) =>
      JSON.stringify(request.document.records).includes("Umbrella") ? Promise.resolve(refusal) : acceptRecords(request),
    );
    const store = await previewCompanies({ ...companyPorts(["Acme"]), importRecords } as never);
    act(() => checkbox()?.click());
    await finish(store);
    const [[{ document: imported }]] = importRecords.mock.calls.slice(-1);
    const { typeId, records, links } = imported;
    expect([typeId, records.length]).toEqual([CONTACT, 5]);
    expect(links.map(({ source }) => source.recordId)).toEqual(records.slice(0, 3).map(({ ref }) => ref.recordId));
    expect(store.createdInLists).toEqual([{ label: "Companies", count: 1 }]);
    expect(store.summary).toEqual({
      created: 5,
      updated: 0,
      skipped: 0,
      failed: [],
      warned: [{ sheetRow: 5, reasons: ["recordNotCreated: Umbrella: This name is too long."] }],
    });
  });

  it("imports no row when creating the companies stops half way and counts those it created", async () => {
    const importRecords = vi
      .fn<(request: ImportRecordsInput) => Promise<unknown>>()
      .mockImplementationOnce(acceptRecords)
      .mockResolvedValue({ ok: false, message: "The limit of the plan is reached.", fatal: true });
    const table = Array.from({ length: 101 }, (_, index) => `Person ${index};Company ${index}`).join("\n");
    const store = await previewCompanies({ ...companyPorts(["Acme"]), importRecords } as never, table);
    act(() => checkbox()?.click());
    await finish(store);
    expect(importRecords.mock.calls.map(([{ document }]) => [document.typeId, document.records.length])).toEqual([
      [COMPANY, 100],
      [COMPANY, 1],
    ]);
    expect([store.summary?.created, store.summary?.failed.length]).toEqual([0, 101]);
    expect(store.summary?.stopped).toBe("The limit of the plan is reached.");
    expect(container.querySelector('[data-testid="xlsx-import-summary"]')?.textContent).toContain(
      "DataTransfer.xlsxImport.createdIn:100:Companies",
    );
  });

  it("reads the companies of existing records and keeps them", async () => {
    const recordId = "50000000-0000-4000-8000-000000000001";
    const relationship = {
      relationId: CONTACT_COMPANY,
      direction: "outgoing",
      records: [{ ref: { typeId: COMPANY, recordId: "40000000-0000-4000-8000-000000000001" } }],
    };
    const queryRecords = vi.fn((_: unknown) =>
      Promise.resolve({
        ok: true,
        data: {
          records: [
            {
              ref: { typeId: CONTACT, recordId },
              version: 1,
              fields: [
                { fieldId: contactFields.name.id, result: { state: "value", value: { kind: "text", value: "Ada" } } },
              ],
              assignedUserIds: [],
              relationships: [relationship],
            },
          ],
          total: 1,
        },
      }),
    );
    const ports = companyPorts(["Acme", "Globex"]);
    const store = await mapColumns("Name;Company", "Ada;Globex", { ...ports, queryRecords } as never);
    await store.advance(String);
    await store.advance(String);
    await store.setMode("update");
    await store.advance(describeNote);
    expect(queryRecords.mock.calls).toEqual([
      [
        expect.objectContaining({
          includeRelationships: [{ relationId: CONTACT_COMPANY, direction: "outgoing", limit: 1 }],
        }),
      ],
    ]);
    expect(ports.importRecords.mock.calls.map(([{ document }]) => document.links)).toEqual([[]]);
    expect(store.summary?.warned).toEqual([{ sheetRow: 2, reasons: ["alreadyLinked: Globex"] }]);
  });
});
