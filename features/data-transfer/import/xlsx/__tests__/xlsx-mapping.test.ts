import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { APP_LOCALES } from "@/i18n/locale-registry";

import {
  autoMapXlsxColumns,
  duplicateXlsxTargets,
  normalizeXlsxHeader,
  xlsxRecordIdColumn,
  xlsxTargetOptions,
  XLSX_CHANNELS_KEY,
  XLSX_SKIP_KEY,
} from "../xlsx-mapping";
import {
  addressField,
  COMPANY,
  CONTACT,
  CONTACT_COMPANY,
  contactFields,
  contactModel,
  fields,
  labels,
  model,
  PERSON,
  personFields,
  personModel,
  PROJECT,
  PROJECT_COMPANY,
} from "./xlsx-fixture";

const options = xlsxTargetOptions(model, PROJECT, labels);

const RECORD_ID = "60000000-0000-4000-8000-000000000001";

const sheetRows = (...rows: string[][]) => rows.map((cells, index) => ({ sheetRow: index + 2, cells }));

describe("xlsx record ID column", () => {
  it.each(APP_LOCALES)("knows the heading of an export in %s", (locale) => {
    const messages = JSON.parse(readFileSync(join(process.cwd(), "i18n/locales", `${locale}.json`), "utf8"));
    for (const heading of [messages.RecordModel.recordId, messages.DataTransfer.xlsxImport.recordId])
      expect(xlsxRecordIdColumn(["Name", heading], sheetRows(["Atlas", RECORD_ID]))).toBe(1);
  });

  it("counts only when it holds record IDs of this product", () => {
    expect(xlsxRecordIdColumn(["Record ID"], sheetRows(["90001"], ["90002"]))).toBe(-1);
    expect(xlsxRecordIdColumn(["Record ID"], sheetRows([""]))).toBe(-1);
    expect(xlsxRecordIdColumn(["Reference"], sheetRows([RECORD_ID]))).toBe(-1);
    expect(xlsxRecordIdColumn(["Record ID"], sheetRows([""], [RECORD_ID.toUpperCase()]))).toBe(0);
    expect(xlsxRecordIdColumn(["ID"], sheetRows([RECORD_ID]))).toBe(0);
    expect(xlsxRecordIdColumn(["ID", "Record ID"], sheetRows([RECORD_ID, RECORD_ID]))).toBe(1);
  });

  it("skips the IDs of another system unless a field has the name of the column", () => {
    const rows = sheetRows(["90001", "Atlas"]);
    expect(autoMapXlsxColumns(["Record ID", "Name"], options, rows)).toEqual([
      XLSX_SKIP_KEY,
      `field:${fields.name.id}`,
    ]);
    const ownId = { ...fields.hours, id: "20000000-0000-4000-8000-000000009998", label: "ID" };
    const withOwnId = xlsxTargetOptions({ ...model, fields: [...model.fields, ownId] }, PROJECT, labels);
    expect(autoMapXlsxColumns(["ID", "Name"], withOwnId, rows)).toEqual([
      `field:${ownId.id}`,
      `field:${fields.name.id}`,
    ]);
  });
});

describe("xlsx column auto-mapping", () => {
  it("normalizes case, accents, spacing and punctuation", () => {
    expect(normalizeXlsxHeader("  Ünit-Préis (EUR) ")).toBe("unitpreiseur");
    expect(normalizeXlsxHeader("E_Mail.Adresse")).toBe("emailadresse");
  });

  it("offers writable fields, outgoing relationships, assignment and the record ID, never calculated fields", () => {
    const keys = options.map((option) => option.key);
    expect(keys).toContain(`field:${fields.name.id}`);
    expect(keys).toContain(`relationship:${PROJECT_COMPANY}`);
    expect(keys).toContain("assignedTo");
    expect(keys).toContain("recordId");
    expect(keys).not.toContain(`field:${fields.score.id}`);
  });

  it("matches labels case- and accent-insensitively and tolerates plural headers", () => {
    expect(autoMapXlsxColumns(["NAME", "státus", "Tag", "Start Date", "COMPANIES"], options)).toEqual([
      `field:${fields.name.id}`,
      `field:${fields.status.id}`,
      `field:${fields.tags.id}`,
      `field:${fields.start.id}`,
      `relationship:${PROJECT_COMPANY}`,
    ]);
  });

  it("uses synonyms from the previous importer", () => {
    const headers = ["Title", "Beschreibung", "Owner", "Customermates ID", "Firmen"];
    expect(autoMapXlsxColumns(headers, options, sheetRows(["Atlas", "", "", RECORD_ID, ""]))).toEqual([
      `field:${fields.name.id}`,
      `field:${fields.notes.id}`,
      "assignedTo",
      "recordId",
      `relationship:${PROJECT_COMPANY}`,
    ]);
  });

  it("knows the headings of a French export from before and after its labels changed", () => {
    for (const headers of [
      ["Attribué à", "ID de la fiche"],
      ["Assigné à", "ID de l’enregistrement"],
    ]) {
      const mapped = autoMapXlsxColumns(headers, options, sheetRows(["", RECORD_ID]));
      expect(mapped, headers.join()).toEqual(["assignedTo", "recordId"]);
    }
  });

  it("prefers an exact label over a synonym and never maps two columns to one target", () => {
    expect(autoMapXlsxColumns(["Title", "Name", "name"], options)).toEqual([
      XLSX_SKIP_KEY,
      `field:${fields.name.id}`,
      XLSX_SKIP_KEY,
    ]);
  });

  it("reads exported headers with a currency suffix and split date ranges", () => {
    const headers = ["Budget (EUR)", "Period (From)", "Period (Until)", "Record ID"];
    expect(autoMapXlsxColumns(headers, options, sheetRows(["9", "", "", RECORD_ID]))).toEqual([
      `field:${fields.budget.id}`,
      `field:${fields.period.id}:start`,
      `field:${fields.period.id}:end`,
      "recordId",
    ]);
  });

  it("skips unknown and empty headers", () => {
    expect(autoMapXlsxColumns(["Favourite colour", ""], options)).toEqual([XLSX_SKIP_KEY, XLSX_SKIP_KEY]);
  });

  it("reports targets chosen by more than one column", () => {
    expect(duplicateXlsxTargets(["a", XLSX_SKIP_KEY, "a", "b", XLSX_SKIP_KEY])).toEqual(["a"]);
  });

  it("maps phone and contact details columns to the contact details field, several columns at once", () => {
    expect(options.find((option) => option.key === XLSX_CHANNELS_KEY)).toEqual({
      key: XLSX_CHANNELS_KEY,
      label: "Contact details",
      target: { kind: "channels" },
    });
    expect(
      autoMapXlsxColumns(["Phone", "Mobile", "Telefonnummer", "Mobil", "Contact details", "Kontaktdaten"], options),
    ).toEqual(Array.from({ length: 6 }, () => XLSX_CHANNELS_KEY));
    expect(duplicateXlsxTargets([XLSX_CHANNELS_KEY, XLSX_CHANNELS_KEY])).toEqual([]);
  });

  it("maps email columns to the contact details field unless a field has the column's name", () => {
    const withoutEmail = xlsxTargetOptions(
      { ...model, fields: model.fields.filter((field) => field.id !== fields.email.id) },
      PROJECT,
      labels,
    );
    expect(autoMapXlsxColumns(["Email", "E-Mail-Adresse", "Courriel"], withoutEmail)).toEqual([
      XLSX_CHANNELS_KEY,
      XLSX_CHANNELS_KEY,
      XLSX_CHANNELS_KEY,
    ]);
    expect(autoMapXlsxColumns(["E-Mail"], options)).toEqual([`field:${fields.email.id}`]);
  });

  it("maps phone columns to a text field when the list has no live Channels field", () => {
    const phone = { ...fields.name, id: "20000000-0000-4000-8000-000000009999", label: "Phone", required: false };
    const trashed = model.fields.map((field) =>
      field.valueType === "channels" ? { ...field, archived: true } : field,
    );
    const plain = xlsxTargetOptions({ ...model, fields: [...trashed, phone] }, PROJECT, labels);
    expect(plain.some((option) => option.key === XLSX_CHANNELS_KEY)).toBe(false);
    expect(autoMapXlsxColumns(["Telefon", "Mobile"], plain)).toEqual([`field:${phone.id}`, XLSX_SKIP_KEY]);
  });

  it("offers each address part as a column target and maps common address headers to it", () => {
    const withAddress = { ...model, fields: [...model.fields, addressField] };
    const addressOptions = xlsxTargetOptions(withAddress, PROJECT, labels);
    expect(
      addressOptions
        .filter((option) => option.key.startsWith(`field:${addressField.id}`))
        .map((option) => option.label),
    ).toEqual([
      "Office",
      "Office (Street and number)",
      "Office (Address line 2)",
      "Office (Postal code)",
      "Office (City)",
      "Office (State or region)",
      "Office (Country)",
    ]);
    expect(
      autoMapXlsxColumns(["Office", "Straße", "PLZ", "Ort", "Land", "Office (Postal code)"], addressOptions),
    ).toEqual([
      `field:${addressField.id}`,
      `field:${addressField.id}:street`,
      XLSX_SKIP_KEY,
      `field:${addressField.id}:city`,
      `field:${addressField.id}:countryCode`,
      `field:${addressField.id}:postalCode`,
    ]);
    const twoAddresses = {
      ...withAddress,
      fields: [...withAddress.fields, { ...addressField, id: "second-address", label: "Home" }],
    };
    expect(autoMapXlsxColumns(["City"], xlsxTargetOptions(twoAddresses, PROJECT, labels))).toEqual([XLSX_SKIP_KEY]);
  });
});

describe("xlsx name and company columns of a list of people", () => {
  const name = `field:${contactFields.name.id}`;
  const [first, last] = [`${name}:first`, `${name}:last`];
  const company = `relationship:${CONTACT_COMPANY}`;

  function mapContacts(headers: string[], cells: string[][] = [], list = contactModel()) {
    return autoMapXlsxColumns(headers, xlsxTargetOptions(list, CONTACT, labels, headers), sheetRows(...cells));
  }

  it.each([
    "Contact",
    "Person",
    "Client",
    "Customer",
    "Lead",
    "Company",
    "Organization",
    "Deal",
    "Opportunity",
    "Kontakt",
    "Kunde",
    "Firma",
    "Name",
  ])("recognises the name column of a list called %s", (label) => {
    const list = contactModel(label, "Partner");
    for (const header of ["Name", "Full name", "Vollständiger Name", label])
      expect(mapContacts([header], [], list)).toEqual([name]);
  });

  it("recognises a name column that says whose name it holds", () => {
    expect(mapContacts(["Contact name"])).toEqual([name]);
    expect(mapContacts(["Kundenname"], [], contactModel("Kunde"))).toEqual([name]);
    expect(mapContacts(["Nom du client"], [], contactModel("Client"))).toEqual([name]);
  });

  it.each([
    ["First name, Last name", [first, last]],
    ["Vorname, Nachname", [first, last]],
    ["Nom, Prénom", [last, first]],
    ["Nombre, Apellidos", [first, last]],
    ["Name, Vorname", [last, first]],
    ["Name, Surname", [first, last]],
    ["Vorname", [first]],
  ])("joins the name from the columns %s", (headers, mapping) => {
    expect(mapContacts(headers.split(", "))).toEqual(mapping);
  });

  it("keeps the whole name when the file repeats its halves", () => {
    expect(mapContacts(["Full name", "First name", "Last name"])).toEqual([name, XLSX_SKIP_KEY, XLSX_SKIP_KEY]);
    expect(mapContacts(["First name", "Last name", "Contact name"])).toEqual([XLSX_SKIP_KEY, XLSX_SKIP_KEY, name]);
    const headers = ["Name", "First name"];
    expect(mapContacts(headers, [["Ada Lovelace", "Ada"]])).toEqual([name, XLSX_SKIP_KEY]);
    expect(mapContacts(headers, [["Lovelace", "Ada"]])).toEqual([last, first]);
  });

  it("never takes phone numbers or email addresses for names", () => {
    expect(mapContacts(["Contact", "Name"], [["+49 40 5550001", "Ada Lovelace"]])).toEqual([XLSX_SKIP_KEY, name]);
    expect(mapContacts(["Contact"], [["ada@example.test"]])).toEqual([XLSX_SKIP_KEY]);
  });

  it.each([
    ["Company", "Company"],
    ["Associated Company", "Company"],
    ["Firma", "Company"],
    ["Zugeordnetes Unternehmen", "Company"],
    ["Company", "Client"],
    ["Company name", "Supplier"],
    ["Unternehmen", "Mandant"],
    ["Company", "Venue"],
  ])("links the column %s to the list %s", (header, label) => {
    const list = contactModel("Contact", label);
    expect(mapContacts(["Name", header], [], list)).toEqual([name, company]);
  });

  it("offers the halves of a name only where a name can come in two columns", () => {
    const halves = (headers: string[]) =>
      xlsxTargetOptions(model, COMPANY, labels, headers).filter((option) => option.target.kind === "namePart");
    expect(halves(["Name", "City"])).toEqual([]);
    expect(halves(["Vorname", "Nachname"]).map((option) => option.label)).toEqual([
      "Name (First name)",
      "Name (Last name)",
    ]);
  });

  it("reports a whole name beside one of its halves", () => {
    expect(duplicateXlsxTargets([name, first])).toEqual([name, first]);
    expect(duplicateXlsxTargets([first, last])).toEqual([]);
  });
});

describe("xlsx full-name split", () => {
  const split = `nameParts:${personFields.first.id}:${personFields.last.id}`;
  const personOptions = xlsxTargetOptions(personModel, PERSON, labels);

  it("offers first and last name together only when a list keeps them apart", () => {
    expect(personOptions.find((option) => option.key === split)).toEqual({
      key: split,
      label: "First name + Last name",
      target: { kind: "nameParts", firstFieldId: personFields.first.id, lastFieldId: personFields.last.id },
    });
    expect(options.some((option) => option.target.kind === "nameParts")).toBe(false);
  });

  it("maps a full-name column onto both name fields when the name itself is calculated", () => {
    expect(autoMapXlsxColumns(["Full name", "Email"], personOptions)).toEqual([
      split,
      `field:${personFields.email.id}`,
    ]);
    expect(autoMapXlsxColumns(["Name"], personOptions)).toEqual([split]);
    expect(autoMapXlsxColumns(["Vollständiger Name"], personOptions)).toEqual([split]);
  });

  it("prefers a writable name field for a full-name column", () => {
    const writableName = {
      ...personModel,
      fields: personModel.fields.map((field) =>
        field.id === personFields.name.id ? { ...field, behavior: { kind: "input" as const } } : field,
      ),
    };
    expect(autoMapXlsxColumns(["Full name"], xlsxTargetOptions(writableName, PERSON, labels))).toEqual([
      `field:${personFields.name.id}`,
    ]);
  });

  it("splits a full-name column rather than filling a title field", () => {
    const title = { ...personFields.first, id: "20000000-0000-4000-8000-000000000990", label: "Title" };
    const withTitle = { ...personModel, fields: [...personModel.fields, title] };
    const titleOptions = xlsxTargetOptions(withTitle, PERSON, labels);
    expect(autoMapXlsxColumns(["Full name"], titleOptions)).toEqual([split]);
    expect(autoMapXlsxColumns(["Name", "Title"], titleOptions)).toEqual([split, `field:${title.id}`]);

    const writableName = {
      ...withTitle,
      fields: withTitle.fields.map((field) =>
        field.id === personFields.name.id ? { ...field, behavior: { kind: "input" as const } } : field,
      ),
    };
    expect(autoMapXlsxColumns(["Full name"], xlsxTargetOptions(writableName, PERSON, labels))).toEqual([
      `field:${personFields.name.id}`,
    ]);
  });

  it("never splits into a name field another column already fills", () => {
    expect(autoMapXlsxColumns(["Full name", "First name"], personOptions)).toEqual([
      XLSX_SKIP_KEY,
      `field:${personFields.first.id}`,
    ]);
    expect(
      duplicateXlsxTargets([split, `field:${personFields.first.id}`, XLSX_SKIP_KEY, `field:${personFields.email.id}`]),
    ).toEqual([split, `field:${personFields.first.id}`]);
  });
});
