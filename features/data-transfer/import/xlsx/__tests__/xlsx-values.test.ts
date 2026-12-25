import { describe, expect, it } from "vitest";

import type { RecordFieldView, RecordRef } from "@/features/records/record-model.schema";
import type { SpreadsheetLocale } from "@/features/data-transfer/spreadsheet/spreadsheet.schema";
import type { XlsxLeftOutLink, XlsxMember, XlsxRecordIndex } from "../xlsx-values";
import type { XlsxCell } from "../xlsx-workbook";

import {
  excelSerialDate,
  parseXlsxBoolean,
  parseXlsxChannelsCell,
  parseXlsxDate,
  parseXlsxDecimal,
  parseXlsxFieldCell as parseCellInNotation,
  parseXlsxMembersCell,
  parseXlsxRecordId,
  parseXlsxRelationshipCell,
  xlsxColumnNotation,
} from "../xlsx-values";
import { FORMATTING_LOCALES } from "@/i18n/locale-registry";
import { COMPANY, fields } from "./xlsx-fixture";

const COMMA_LOCALES = FORMATTING_LOCALES.filter((locale) => locale !== "en");

const parseXlsxFieldCell = (
  cell: XlsxCell,
  field: RecordFieldView,
  listed: XlsxMember[] | null = null,
  timeZone = "UTC",
) => parseCellInNotation(cell, field, listed, { ...xlsxColumnNotation([cell], field, "en"), timeZone });

function column(cells: XlsxCell[], field: RecordFieldView, locale: SpreadsheetLocale) {
  const notation = { ...xlsxColumnNotation(cells, field, locale), timeZone: "UTC" };
  return cells.map((cell) => {
    const parsed = parseCellInNotation(cell, field, null, notation);
    if (!parsed.ok) return `${parsed.code}: ${parsed.value}`;
    return parsed.value && "value" in parsed.value ? parsed.value.value : parsed.value;
  });
}

const budgetIn = (currency: string): RecordFieldView => ({ ...fields.budget, format: { currency } });

const members = [
  { id: "30000000-0000-4000-8000-000000000001", email: "ada@example.test", name: "Ada Lovelace" },
  { id: "30000000-0000-4000-8000-000000000002", email: "bob@example.test", name: "Bob Stone" },
  { id: "30000000-0000-4000-8000-000000000003", email: "bob2@example.test", name: "Bob Stone" },
];

const acme = { typeId: COMPANY, recordId: "40000000-0000-4000-8000-000000000001" };
const globex = { typeId: COMPANY, recordId: "40000000-0000-4000-8000-000000000002" };
const twin = { typeId: COMPANY, recordId: "40000000-0000-4000-8000-000000000003" };
const index: XlsxRecordIndex = {
  byTitle: new Map([
    ["acme gmbh", [acme]],
    ["globex", [globex, twin]],
  ]),
  byId: new Map([acme, globex, twin].map((ref) => [ref.recordId, ref])),
  complete: true,
};

describe("xlsx value parsing", () => {
  it("reads dates from date cells, Excel serial numbers and common text formats", () => {
    expect(excelSerialDate(45658)?.toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect(parseXlsxFieldCell(new Date(Date.UTC(2026, 9, 12)), fields.start, null)).toEqual({
      ok: true,
      value: { kind: "date", value: "2026-10-12" },
    });
    expect(parseXlsxFieldCell(45658, fields.start, null)).toEqual({
      ok: true,
      value: { kind: "date", value: "2025-01-01" },
    });
    for (const text of ["2026-10-12", "12.10.2026", "10/12/2026", "13/10/2026"]) {
      expect(
        parseXlsxDate(text, text === "13/10/2026" ? "dmy" : "mdy")
          ?.toISOString()
          .slice(0, 10),
      ).toBe(text === "13/10/2026" ? "2026-10-13" : "2026-10-12");
    }
    expect(parseXlsxDate("2026-10-12 09:30+02:00", "dmy")?.toISOString()).toBe("2026-10-12T07:30:00.000Z");
    expect(parseXlsxDate("12.10.2026 09:30", "mdy")?.toISOString()).toBe("2026-10-12T09:30:00.000Z");
    expect(parseXlsxDate("45658", "mdy")?.toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect(parseXlsxFieldCell("2026-10-12 09:30 UTC", fields.kickoff, null)).toEqual({
      ok: true,
      value: { kind: "dateTime", value: "2026-10-12T09:30:00.000Z" },
    });
    expect(parseXlsxFieldCell("2026-10-12T09:30:00+02:00", fields.kickoff, null)).toEqual({
      ok: true,
      value: { kind: "dateTime", value: "2026-10-12T07:30:00.000Z" },
    });
    expect(parseXlsxFieldCell("31.02.2026", fields.start, null)).toEqual({
      ok: false,
      code: "invalidDate",
      value: "31.02.2026",
    });
    expect(parseXlsxFieldCell("2026-01-01 / 2026-01-31", fields.period, null)).toEqual({
      ok: true,
      value: { kind: "range", start: "2026-01-01", end: "2026-01-31" },
    });
  });

  it.each<[XlsxCell, string]>([
    [new Date("2026-07-01T14:30:00.000Z"), "2026-07-01T12:30:00.000Z"],
    [46204.604166666664, "2026-07-01T12:30:00.000Z"],
    ["2026-07-01 14:30", "2026-07-01T12:30:00.000Z"],
    ["01.12.2026 14:30", "2026-12-01T13:30:00.000Z"],
    [new Date("2026-07-01T00:00:00.000Z"), "2026-06-30T22:00:00.000Z"],
    ["2026-12-01", "2026-11-30T23:00:00.000Z"],
    ["2026-07-01T14:30:00Z", "2026-07-01T14:30:00.000Z"],
    ["2026-07-01 14:30 UTC", "2026-07-01T14:30:00.000Z"],
    ["2026-07-01T14:30:00-04:00", "2026-07-01T18:30:00.000Z"],
  ])("reads the time %j in the time zone of its column unless it names its own", (cell, value) => {
    expect(parseXlsxFieldCell(cell, fields.kickoff, null, "Europe/Berlin")).toEqual({
      ok: true,
      value: { kind: "dateTime", value },
    });
  });

  it.each<XlsxCell>([
    new Date("2026-10-12T00:00:00.000Z"),
    new Date("2026-10-12T23:59:00.000Z"),
    "2026-10-12",
    "2026-10-12 00:30 UTC",
    "2026-10-12T00:30:00+02:00",
    "2026-10-12 23:30:00.000-0500",
  ])("takes the day that %j shows, in every time zone", (cell) => {
    for (const timeZone of ["America/New_York", "UTC", "Pacific/Kiritimati"]) {
      expect(parseXlsxFieldCell(cell, fields.start, null, timeZone)).toEqual({
        ok: true,
        value: { kind: "date", value: "2026-10-12" },
      });
    }
  });

  it("reads numbers and money with either decimal convention and checks the currency", () => {
    expect(parseXlsxDecimal(1234.5, "de")).toEqual({ value: "1234.5", currency: null });
    expect(parseXlsxDecimal(0.1 + 0.2, "de")).toEqual({ value: "0.3", currency: null });
    expect(parseXlsxDecimal(-0, "de")).toEqual({ value: "0", currency: null });
    expect(parseXlsxDecimal("1,234.50", "en")).toEqual({ value: "1234.5", currency: null });
    expect(parseXlsxDecimal("1.234,50 €", "de")).toEqual({ value: "1234.5", currency: "EUR" });
    expect(parseXlsxDecimal("(12)", "en")).toEqual({ value: "-12", currency: null });
    expect(parseXlsxDecimal("(1.200 €)", "de")).toEqual({ value: "-1200", currency: "EUR" });
    expect(parseXlsxDecimal("-€5", "en")).toEqual({ value: "-5", currency: "EUR" });
    expect(parseXlsxDecimal("€ 1,000.00 EUR", "en")).toEqual({ value: "1000", currency: "EUR" });
    expect(parseXlsxDecimal("12,5", "de")).toEqual({ value: "12.5", currency: null });
    expect(parseXlsxDecimal("abc", "en")).toBeNull();
    expect(parseXlsxDecimal(new Date(0), "en")).toBeNull();
    expect(parseXlsxFieldCell("EUR 99.90", fields.budget, null)).toEqual({
      ok: true,
      value: { kind: "decimal", value: "99.9", currency: "EUR" },
    });
    expect(parseXlsxFieldCell("$5", fields.budget, null)).toEqual({ ok: false, code: "currencyMismatch", value: "$5" });
    expect(parseXlsxFieldCell(8, fields.hours, null)).toEqual({
      ok: true,
      value: { kind: "decimal", value: "8", currency: null },
    });
    expect(parseXlsxFieldCell("eight", fields.hours, null)).toMatchObject({ ok: false, code: "invalidNumber" });
  });

  it.each([
    ["1234.5", "1234.5"],
    ["1.234", "1234"],
    ["12.500", "12500"],
    ["12.500 €", "12500"],
    ["1.234,50", "1234.5"],
    ["1,234", "1234"],
    ["12,500", "12500"],
    ["1,234.50", "1234.5"],
    ["1.234.567", "1234567"],
    ["1,23,456", "123456"],
    ["12 500,00 €", "12500"],
    ["0,5", "0.5"],
    ["28.5", "28.5"],
    ["0.500", "0.5"],
    ["1234.500", "1234.5"],
  ])("reads the amount %s as %s in an import in every language", (text, value) => {
    for (const locale of FORMATTING_LOCALES) expect(column([text], fields.budget, locale), locale).toEqual([value]);
  });

  it.each([
    ["1234.5", "1234.5", "1234.5"],
    ["1.234", "1234", "1.234"],
    ["12.500", "12500", "12.5"],
    ["1.234,50", "1234.5", "1234.5"],
    ["1,234", "1.234", "1234"],
    ["12,500", "12.5", "12500"],
    ["1,234.50", "1234.5", "1234.5"],
    ["1.234.567", "1234567", "1234567"],
    ["0,5", "0.5", "0.5"],
    ["28.5", "28.5", "28.5"],
  ])(
    "reads the plain number %s as %s in German, French, Spanish and the like and as %s in English",
    (text, comma, point) => {
      for (const locale of COMMA_LOCALES) expect(column([text], fields.hours, locale), locale).toEqual([comma]);
      expect(column([text], fields.hours, "en")).toEqual([point]);
    },
  );

  it("lets one unambiguous cell decide how the whole column is read", () => {
    expect(column(["1.234", "2.500", "0,75"], fields.hours, "en")).toEqual(["1234", "2500", "0.75"]);
    expect(column(["1.234", "2.500", "0.75"], fields.hours, "de")).toEqual(["1.234", "2.5", "0.75"]);
    expect(column(["1,234", 7.25, null, "1,234,567"], fields.hours, "de")).toEqual(["1234", "7.25", null, "1234567"]);
  });

  it("keeps three decimals possible in the currencies that have them", () => {
    for (const currency of ["KWD", "BHD", "TND", "OMR", "JOD", "LYD"]) {
      expect(column(["12.500"], budgetIn(currency), "en"), currency).toEqual(["12.5"]);
      expect(column(["12.500"], budgetIn(currency), "de"), currency).toEqual(["12500"]);
      expect(column(["12.500", "1.250,750"], budgetIn(currency), "en"), currency).toEqual(["12500", "1250.75"]);
    }
    expect(column(["12.500"], budgetIn("JPY"), "en")).toEqual(["12500"]);
    const unitPrice = { ...fields.budget, format: { currency: "EUR", decimalPlaces: 3 } };
    expect(column(["1.234", "2.345"], unitPrice, "en")).toEqual(["1.234", "2.345"]);
    expect(column(["1.234", "2.345"], unitPrice, "de")).toEqual(["1234", "2345"]);
  });

  it("refuses the empty date of other systems and reads their long fractions of a second", () => {
    for (const text of ["0001-01-01", "0001-01-01 00:00:00", "01.01.0001 00:00:00", "0001-01-01T00:00:00Z"]) {
      expect(column([text], fields.start, "de"), text).toEqual([`invalidDate: ${text}`]);
      expect(column([text], fields.kickoff, "de"), text).toEqual([`invalidDate: ${text}`]);
    }
    expect(
      column(
        ["2026-01-05 09:30:15.0000000", "2026-01-05T09:30:15.1234567Z", "05.01.2026 09:30:15.1234567"],
        fields.kickoff,
        "en",
      ),
    ).toEqual(["2026-01-05T09:30:15.000Z", "2026-01-05T09:30:15.123Z", "2026-01-05T09:30:15.000Z"]);
  });

  it("refuses a date cell whose year has no four digits and goes on with the others", () => {
    const late = new Date(Date.UTC(12000, 1, 3));
    const early = new Date("0001-01-01T00:00:00Z");
    const last = new Date(Date.UTC(9999, 11, 31));
    for (const field of [fields.start, fields.kickoff]) {
      expect(column([late, early], field, "en"), field.label).toEqual([
        `invalidDate: ${late.toISOString()}`,
        `invalidDate: ${early.toISOString()}`,
      ]);
    }
    expect(column([last], fields.start, "en")).toEqual(["9999-12-31"]);
    expect(column([last], fields.kickoff, "en")).toEqual(["9999-12-31T00:00:00.000Z"]);
  });

  it("refuses the last hours of the year 9999 where they fall into the next year", () => {
    const lastMinute = new Date(Date.UTC(9999, 11, 31, 23, 59));
    expect(parseXlsxFieldCell(lastMinute, fields.kickoff, null, "Europe/Berlin")).toEqual({
      ok: true,
      value: { kind: "dateTime", value: "9999-12-31T22:59:00.000Z" },
    });
    expect(parseXlsxFieldCell(lastMinute, fields.kickoff, null, "America/New_York")).toEqual({
      ok: false,
      code: "invalidDate",
      value: lastMinute.toISOString(),
    });
  });

  it("reads a year of two digits as Excel does, from 1930 to 2029", () => {
    expect(column(["05.01.29", "31.12.30", "15.03.65", "05.01.26 09:30"], fields.start, "en")).toEqual([
      "2029-01-05",
      "1930-12-31",
      "1965-03-15",
      "2026-01-05",
    ]);
    expect(column(["12/31/29", "12/31/99"], fields.start, "de")).toEqual(["2029-12-31", "1999-12-31"]);
  });

  it("refuses a year alone instead of reading it as an Excel day number", () => {
    expect(column([1998, "2026", 45658, "45658", 1899], fields.start, "en")).toEqual([
      "invalidDate: 1998",
      "invalidDate: 2026",
      "2025-01-01",
      "2025-01-01",
      "1905-03-13",
    ]);
    expect(column([new Date(Date.UTC(1905, 5, 20))], fields.start, "en")).toEqual(["1905-06-20"]);
  });

  it("reports every cell with a separator when the cells of a column contradict each other", () => {
    expect(column(["1.234,50", "1,234.50", "12.500", "40", 1.5], fields.budget, "de")).toEqual([
      "invalidNumber: 1.234,50",
      "invalidNumber: 1,234.50",
      "invalidNumber: 12.500",
      "40",
      "1.5",
    ]);
    expect(column(["12.500", "12,500"], fields.budget, "en")).toEqual([
      "invalidNumber: 12.500",
      "invalidNumber: 12,500",
    ]);
  });

  it("reads a date column in the order one of its cells proves, otherwise in the person's language", () => {
    expect(column(["03/04/2026", "31/12/2026"], fields.start, "en")).toEqual(["2026-04-03", "2026-12-31"]);
    expect(column(["03/04/2026", "12/31/2026"], fields.start, "fr")).toEqual(["2026-03-04", "2026-12-31"]);
    expect(column(["03/04/2026"], fields.start, "en")).toEqual(["2026-03-04"]);
    for (const locale of COMMA_LOCALES)
      expect(column(["03/04/2026"], fields.start, locale), locale).toEqual(["2026-04-03"]);
    expect(column(["03.04.2026", "12/31/2026", "2026-05-06"], fields.start, "en")).toEqual([
      "2026-04-03",
      "2026-12-31",
      "2026-05-06",
    ]);
    expect(column(["31/12/2026", "12/31/2026", "03/04/2026", "2026-05-06"], fields.start, "en")).toEqual([
      "invalidDate: 31/12/2026",
      "invalidDate: 12/31/2026",
      "invalidDate: 03/04/2026",
      "2026-05-06",
    ]);
  });

  it("reads multiple choice only by the label as it is written, upper and lower case aside", () => {
    expect(parseXlsxFieldCell(" in bearbeitung ", fields.status, null)).toEqual({
      ok: true,
      value: { kind: "select", value: "in-progress" },
    });
    const languages = { ...fields.status, options: [{ id: "c", label: "C", color: null, attributes: [] }] };
    expect(parseXlsxFieldCell("c", languages, null)).toEqual({ ok: true, value: { kind: "select", value: "c" } });
    for (const text of ["C++", "C#", "Ç"])
      expect(parseXlsxFieldCell(text, languages, null)).toEqual({ ok: false, code: "unknownOption", value: text });
    expect(parseXlsxFieldCell("Alpha; beta, ALPHA", fields.tags, null)).toEqual({
      ok: true,
      value: { kind: "selectList", value: ["a", "b"] },
    });
    expect(parseXlsxFieldCell("Gamma", fields.tags, null)).toEqual({
      ok: false,
      code: "unknownOption",
      value: "Gamma",
    });
  });

  it("finds a choice whose own label holds a comma, alone and among others", () => {
    const option = (id: string, label: string) => ({ id, label, color: null, attributes: [] });
    const regions = {
      ...fields.tags,
      options: [option("sweden", "Sweden"), option("dach", "Germany, Austria; Switzerland"), option("de", "Germany")],
    };
    const read = (text: string) => parseXlsxFieldCell(text, regions, null);
    const chosen = (...ids: string[]) => ({ ok: true, value: { kind: "selectList", value: ids } });
    expect(read("Germany, Austria; Switzerland")).toEqual(chosen("dach"));
    expect(read("Sweden, germany,austria; switzerland; Germany")).toEqual(chosen("sweden", "dach", "de"));
    expect(read("Germany, Sweden,")).toEqual(chosen("de", "sweden"));
    expect(read("Germany, Austria")).toEqual({ ok: false, code: "unknownOption", value: "Austria" });
  });

  it("reads two choices where the cell could also name one, and takes the exact text of two that differ in case", () => {
    const option = (id: string, label: string) => ({ id, label, color: null, attributes: [] });
    const read = (text: string, ...labels: string[]) =>
      parseXlsxFieldCell(text, { ...fields.tags, options: labels.map((label) => option(label, label)) }, null);
    const chosen = (...ids: string[]) => ({ ok: true, value: { kind: "selectList", value: ids } });
    expect(read("Germany, Austria", "Germany", "Austria", "Germany, Austria")).toEqual(chosen("Germany", "Austria"));
    expect(read("Sales, EU", "Sales, EU", "sales, eu")).toEqual(chosen("Sales, EU"));
    expect(read("sales, eu", "Sales, EU", "sales, eu")).toEqual(chosen("sales, eu"));
  });

  it("reads booleans in several languages", () => {
    expect(parseXlsxBoolean(true)).toBe(true);
    expect(parseXlsxBoolean("Ja")).toBe(true);
    expect(parseXlsxBoolean("non")).toBe(false);
    expect(parseXlsxBoolean(0)).toBe(false);
    expect(parseXlsxFieldCell("maybe", fields.active, null)).toMatchObject({ ok: false, code: "invalidBoolean" });
  });

  it("reads yes and no in every language of the app, with or without signs around the word", () => {
    for (const text of ["Yes", "Sí", "Tak", "Sim", "WAAR", "PRAWDA", "VERDADEIRO", "on", "✔", "✓", "Ja ✓", "Sì!"])
      expect(parseXlsxBoolean(text), text).toBe(true);
    for (const text of ["No", "Nee", "Nie", "Não", "ONWAAR", "FAŁSZ", "off", "non.", "(não)"])
      expect(parseXlsxBoolean(text), text).toBe(false);
    for (const text of ["", "?", "2", "maybe", "yes or no"]) expect(parseXlsxBoolean(text), text).toBeNull();
  });

  it("validates web addresses and keeps text as it is", () => {
    expect(parseXlsxFieldCell("ada at example", fields.email, null)).toEqual({
      ok: true,
      value: { kind: "text", value: "ada at example" },
    });
    expect(parseXlsxFieldCell("https://example.test", fields.website, null)).toMatchObject({ ok: true });
    expect(parseXlsxFieldCell("example.test", fields.website, null)).toMatchObject({ ok: false, code: "invalidUrl" });
  });

  it("reads phone numbers, emails and profile links of a Channels column with the chosen country", () => {
    expect(parseXlsxChannelsCell("0621 123456; 0049 (170) 123-4567\nada@example.test, +49 621 123456", "de")).toEqual({
      ok: true,
      value: {
        identities: [
          { provider: "phone", value: "+49621123456" },
          { provider: "phone", value: "+491701234567" },
          { provider: "mail", value: "ada@example.test" },
        ],
        shown: "+49621123456, +491701234567, ada@example.test, +49621123456",
        leftOut: [],
        phonesWithoutCountry: 1,
      },
    });
    const link = "https://www.linkedin.com/in/ada";
    const nothing = { identities: [], shown: "", leftOut: [], phonesWithoutCountry: 0 };
    expect(parseXlsxChannelsCell(link, null)).toEqual({
      ok: true,
      value: { ...nothing, identities: [{ provider: "linkedin", value: "ada" }], shown: link },
    });
    expect(parseXlsxChannelsCell(null, "de")).toEqual({ ok: true, value: nothing });
    expect(parseXlsxChannelsCell("@ada", "de")).toEqual({ ok: false, code: "invalidChannel", value: "@ada" });
  });

  it.each([
    ["0621 123456", "de", "+49621123456"],
    ["020 7946 0000", "gb", "+442079460000"],
    ["(415) 555-0132", "us", "+14155550132"],
    [491711234567, "de", "+491711234567"],
    ["49 171 1234567", "de", "+491711234567"],
    ["04912 34567", "de", "+49491234567"],
    ["+49 171 1234567", "us", "+491711234567"],
    ["(+49) 171 1234567", "us", "+491711234567"],
    ["0049 171 1234567", null, "+491711234567"],
  ])("reads the phone number %s for the country %s", (cell, country, value) => {
    expect(parseXlsxChannelsCell(cell, country)).toMatchObject({
      value: { identities: [{ provider: "phone", value }], shown: value, leftOut: [] },
    });
  });

  it.each([
    ["0621 123456", null, [{ value: "0621 123456" }], 1],
    ["0621 123456", "us", [{ value: "0621 123456", country: "us" }], 1],
    ["0621 123456 ext. 7", "de", [{ value: "0621 123456 ext. 7", country: "de" }], 1],
    ["+49 621 123456 ext. 7", "de", [{ value: "+49 621 123456 ext. 7" }], 0],
  ])("leaves the phone number %s out for the country %s and names it", (cell, country, leftOut, count) => {
    expect(parseXlsxChannelsCell(`${cell}; ada@example.test`, country)).toEqual({
      ok: true,
      value: {
        identities: [{ provider: "mail", value: "ada@example.test" }],
        shown: "ada@example.test",
        leftOut,
        phonesWithoutCountry: count,
      },
    });
  });

  it("imports formatted text as plain paragraphs", () => {
    const parsed = parseXlsxFieldCell("First line\n**not bold**", fields.notes, null);
    expect(parsed.ok && parsed.value?.kind === "richText" && JSON.parse(parsed.value.documentJson)).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "First line" }] },
        { type: "paragraph", content: [{ type: "text", text: "**not bold**" }] },
      ],
    });
  });

  it("resolves members by email or name and reports unknown or ambiguous members", () => {
    expect(parseXlsxFieldCell("ADA@example.test", fields.lead, members)).toEqual({
      ok: true,
      value: { kind: "member", value: members[0].id },
    });
    expect(parseXlsxFieldCell("ada lovelace", fields.lead, members)).toMatchObject({ ok: true });
    expect(parseXlsxFieldCell("Bob Stone", fields.lead, members)).toMatchObject({ ok: false, code: "ambiguousMember" });
    for (const text of ["Eve", "Ada-Lovelace", "Adá Lovelace"])
      expect(parseXlsxFieldCell(text, fields.lead, members)).toMatchObject({ ok: false, code: "unknownMember" });
    expect(parseXlsxFieldCell("Eve", fields.lead, null)).toMatchObject({ ok: false, code: "lookupUnavailable" });
    expect(parseXlsxMembersCell("ada@example.test, bob2@example.test", members)).toEqual({
      ok: true,
      value: [members[0].id, members[2].id],
    });
  });

  it.each<[string, boolean, RecordRef[], XlsxLeftOutLink[]]>([
    ["", false, [], []],
    ["ACME GmbH", false, [acme], []],
    [`acme gmbh; ${globex.recordId}`, false, [acme, globex], []],
    ["Globex", false, [], [{ code: "ambiguousRecord", value: "Globex" }]],
    ["Initech", false, [], [{ code: "unknownRecord", value: "Initech", newName: true }]],
    ["Acme-GmbH", false, [], [{ code: "unknownRecord", value: "Acme-GmbH", newName: true }]],
    ["Ac.me GmbH", false, [], [{ code: "unknownRecord", value: "Ac.me GmbH", newName: true }]],
    ["Initech, Inc.", false, [], [{ code: "unknownRecord", value: "Initech, Inc.", newName: true }]],
    ["Acme GmbH, Initech", false, [acme], [{ code: "unknownRecord", value: "Initech" }]],
    ["Initech; INITECH", false, [], [{ code: "unknownRecord", value: "Initech", newName: true }]],
    [members[0].id, false, [], [{ code: "unknownRecord", value: members[0].id }]],
    ["Acme GmbH; ACME GmbH", true, [acme], []],
    ["Initech, Inc.", true, [], [{ code: "unknownRecord", value: "Initech, Inc.", newName: true }]],
    ["Acme GmbH; Initech", true, [acme], [{ code: "singleRecord", value: "Initech" }]],
  ])("reads the linked records of %j (only one of them: %s)", (text, single, targets, leftOut) => {
    expect(parseXlsxRelationshipCell(text, index, single)).toEqual({ ok: true, value: { targets, leftOut } });
  });

  it("does not call a linked record new when it could not see all of them", () => {
    expect(parseXlsxRelationshipCell("Initech", { ...index, complete: false }, false)).toEqual({
      ok: true,
      value: { targets: [], leftOut: [{ code: "lookupUnavailable", value: "Initech" }] },
    });
    expect(parseXlsxRelationshipCell("Initech", null, false)).toMatchObject({ ok: false, code: "lookupUnavailable" });
  });

  it("accepts only record IDs in the record ID column", () => {
    expect(parseXlsxRecordId(acme.recordId.toUpperCase())).toEqual({ ok: true, value: acme.recordId });
    expect(parseXlsxRecordId("42")).toEqual({ ok: false, code: "invalidRecordId", value: "42" });
  });

  it("treats empty cells as no value", () => {
    expect(parseXlsxFieldCell(null, fields.name, null)).toEqual({ ok: true, value: null });
    expect(parseXlsxFieldCell("   ", fields.budget, null)).toEqual({ ok: true, value: null });
  });
});
