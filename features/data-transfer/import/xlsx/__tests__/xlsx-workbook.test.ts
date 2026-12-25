import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";

import { neutralizeFormula } from "@/features/data-transfer/export/record-workbook";
import macFixtures from "@/tests/fixtures/spreadsheet-import/mac-2026-11-02/manifest.json";

import { isSpreadsheetFileName, readSpreadsheetWorkbook, readXlsxWorkbook, xlsxCellValue } from "../xlsx-workbook";

async function buffer(build: (workbook: ExcelJS.Workbook) => void): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  const written = await workbook.xlsx.writeBuffer();
  return new Uint8Array(written as ArrayBuffer).slice().buffer;
}

type WrittenSheet = { name: string; rows: unknown[][]; hidden?: 0 | 1 | 2 };

function written(sheets: WrittenSheet[], bookType: "csv" | "xlsx" | "biff8"): ArrayBuffer {
  const book = XLSX.utils.book_new();
  for (const { name, rows } of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  book.Workbook = { Sheets: sheets.map(({ hidden = 0 }) => ({ Hidden: hidden })) };
  return new Uint8Array(XLSX.write(book, { bookType, type: "array" }) as ArrayBuffer).slice().buffer;
}

describe("xlsx workbook reading", () => {
  it("reads every sheet with a header row and skips empty rows", async () => {
    const result = await readXlsxWorkbook(
      await buffer((workbook) => {
        const projects = workbook.addWorksheet("Projects");
        projects.addRow(["Name", "Start", "Budget", "Link", "Total"]);
        projects.addRow([
          { richText: [{ text: "At" }, { text: "las" }] },
          new Date(Date.UTC(2026, 0, 2)),
          1200.5,
          { text: "Site", hyperlink: "https://example.test" },
          { formula: "C2*2", result: 2401 },
        ]);
        projects.addRow([]);
        projects.addRow(["'=SUM(1)"]);
        workbook.addWorksheet("Empty");
        const other = workbook.addWorksheet("Other");
        other.addRow(["Only"]);
        other.addRow(["value"]);
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.workbook.sheets.map((sheet) => sheet.name)).toEqual(["Projects", "Other"]);
    const [projects] = result.workbook.sheets;
    expect(projects.headers).toEqual(["Name", "Start", "Budget", "Link", "Total"]);
    expect(projects.rows.map((row) => row.sheetRow)).toEqual([2, 4]);
    expect(projects.rows[0].cells).toEqual(["Atlas", new Date(Date.UTC(2026, 0, 2)), 1200.5, "Site", 2401]);
    expect(projects.rows[1].cells).toEqual(["=SUM(1)", null, null, null, null]);
  });

  it("reads every text back as the Excel export was given it", async () => {
    const texts = ["=1+1", "+49 621 123456", "- called\n- wants an offer", "@ada", "'quoted'", "plain"];
    const result = await readXlsxWorkbook(
      await buffer((workbook) => {
        const list = workbook.addWorksheet("List");
        list.addRow(["Note"]);
        for (const text of texts) list.addRow([neutralizeFormula(text)]);
      }),
    );
    expect(result.ok && result.workbook.sheets[0].rows.map((row) => row.cells[0])).toEqual(texts);
  });

  it("rejects unreadable and empty workbooks", async () => {
    expect(await readXlsxWorkbook(new TextEncoder().encode("not a zip").buffer)).toEqual({
      ok: false,
      problem: "unreadable",
    });
    expect(await readXlsxWorkbook(await buffer((workbook) => workbook.addWorksheet("Blank")))).toEqual({
      ok: false,
      problem: "empty",
    });
  });

  it("recognizes workbook file names and cell error values", () => {
    expect(isSpreadsheetFileName("Leads.XLSX")).toBe(true);
    expect(isSpreadsheetFileName("Kontakte.csv")).toBe(true);
    expect(isSpreadsheetFileName("Kontakte.xls")).toBe(true);
    expect(isSpreadsheetFileName("leads.json")).toBe(false);
    expect(xlsxCellValue({ error: "#REF!" })).toBeNull();
  });

  const fixture = (file: string) => new Uint8Array(readFileSync(`tests/fixtures/spreadsheet-import/${file}`)).buffer;

  it.each(macFixtures)("reads exact Mac regression $id ($file) in Node and the browser reader", async (entry) => {
    const bytes = fixture(`mac-2026-11-02/files/${entry.file}`);
    expect(createHash("sha256").update(new Uint8Array(bytes)).digest("hex")).toBe(entry.sha256);
    const result = await readSpreadsheetWorkbook(entry.file, bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const sheet = result.workbook.sheets.find((candidate) => candidate.name === "Kontakte");
    expect(sheet?.headers).toEqual(["Vorname", "Nachname", "E-Mail", "Firma"]);
    expect(sheet?.rows.map((row) => row.cells)).toEqual(entry.data);
    const sourceRows = entry.id === "C10" || entry.id === "C25" ? [2, 4] : [2, 3];
    expect(sheet?.rows.map((row) => row.sheetRow)).toEqual(sourceRows);

    const require = createRequire(import.meta.url);
    const { browser } = require("exceljs/package.json") as { browser: string };
    const BrowserExcelJS = require(`exceljs/${browser}`) as typeof ExcelJS;
    const workbook = new BrowserExcelJS.Workbook();
    await workbook.xlsx.load(bytes);
    const contacts = workbook.getWorksheet("Kontakte");
    expect(sourceRows.map((row) => (contacts?.getRow(row).values as unknown[]).slice(1))).toEqual(entry.data);
  });

  it.each(["contacts", "blank-rows", "multiple-sheets", "unicode"])(
    "reads prefixed %s XML with the separately packaged browser reader",
    async (scenario) => {
      const require = createRequire(import.meta.url);
      const { browser } = require("exceljs/package.json") as { browser: string };
      const BrowserExcelJS = require(`exceljs/${browser}`) as typeof ExcelJS;
      const workbook = new BrowserExcelJS.Workbook();
      await workbook.xlsx.load(fixture(`namespace-${scenario}-prefixed.xlsx`));
      expect(workbook.worksheets[0].name).toBe("Kontakte");
      expect(workbook.worksheets[0].getCell("A2").value).toBe(
        scenario === "blank-rows" ? null : scenario === "unicode" ? "李 🧑🏽‍💻" : "Jürgen",
      );
      expect(workbook.worksheets[0].getCell(scenario === "blank-rows" ? "B5" : "B2").value).toBe(
        scenario === "unicode" ? "山田 e\u0301" : scenario === "blank-rows" ? "Strauß" : "Müller",
      );
    },
  );

  it.each(["contacts", "blank-rows", "multiple-sheets", "unicode"])(
    "reads identical %s workbooks with default and prefixed XML namespaces",
    async (scenario) => {
      const read = (namespace: string) => {
        const name = `namespace-${scenario}-${namespace}.xlsx`;
        return readSpreadsheetWorkbook(name, fixture(name));
      };
      const original = await read("default");
      const prefixed = await read("prefixed");
      expect(original.ok).toBe(true);
      expect(prefixed).toEqual(original);
      if (!prefixed.ok) return;
      const [sheet] = prefixed.workbook.sheets;
      expect(sheet.name).toBe("Kontakte");
      expect(sheet.headers).toEqual(["Vorname", "Nachname", "E-Mail", "Firma"]);
      expect(sheet.rows.map((row) => row.cells.slice(0, 2))).toEqual(
        scenario === "unicode"
          ? [["李 🧑🏽‍💻", "山田 e\u0301"]]
          : [
              ["Jürgen", "Müller"],
              ["Ölaf", "Strauß"],
            ],
      );
      expect(sheet.rows.map((row) => row.sheetRow)).toEqual(
        scenario === "blank-rows" ? [3, 5] : scenario === "unicode" ? [2] : [2, 3],
      );
      if (scenario === "multiple-sheets") {
        expect(prefixed.workbook.sheets[1]).toEqual({
          name: "Types",
          headers: ["Name", "Amount", "Since", "Active", "Double"],
          rows: [
            {
              sheetRow: 2,
              cells: ["x:literal & <tag>", 12.5, new Date("2026-01-02T00:00:00Z"), true, 25],
            },
          ],
        });
      }
    },
  );

  it("reads date cells that hold a written date instead of a day number, in Node and the browser reader", async () => {
    const day = (value: string) => ({ t: "d", v: new Date(value), z: "yyyy-mm-dd" });
    const book = XLSX.utils.book_new();
    const cells = [
      day("2026-03-04T00:00:00Z"),
      day("1965-03-15T09:30:00Z"),
      { ...day("2026-05-06T00:00:00Z"), f: "A2+63" },
      { t: "s", v: "open", f: 'IF(A2>A3,"open",A2)', z: "yyyy-mm-dd" },
    ];
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Start"], ...cells.map((cell) => [cell])]), "List");
    const bytes = new Uint8Array(
      XLSX.write(book, { bookType: "xlsx", type: "array", cellDates: true }) as ArrayBuffer,
    ).slice().buffer;
    const values = cells.map((cell) => [cell.v]);

    const result = await readSpreadsheetWorkbook("list.xlsx", bytes);
    expect(result.ok && result.workbook.sheets[0].rows.map((row) => row.cells)).toEqual(values);

    const require = createRequire(import.meta.url);
    const { browser } = require("exceljs/package.json") as { browser: string };
    const BrowserExcelJS = require(`exceljs/${browser}`) as typeof ExcelJS;
    const workbook = new BrowserExcelJS.Workbook();
    await workbook.xlsx.load(bytes);
    const rows = cells.map((_, index) => workbook.worksheets[0].getRow(index + 2).values as unknown[]);
    expect(rows.map((row) => row.slice(1).map(xlsxCellValue))).toEqual(values);
  });

  const contacts = [
    ["Jürgen", "Müller", "juergen.mueller@example.test", "+49 170 1111111", "Bäckerei Größl", "Grüße aus Köln"],
    ["Ölaf", "Strauß", "oelaf@example.test", "+49 170 2222222", "Äpfel & Söhne", "Straße 5, München"],
  ];

  it.each([
    "comma-utf8.csv",
    "comma-utf8-bom.csv",
    "comma-utf8-lf.csv",
    "semicolon-utf8.csv",
    "semicolon-utf8-bom.csv",
    "semicolon-macroman.csv",
    "semicolon-cp1252.csv",
    "libreoffice.xlsx",
    "legacy-biff8.xls",
    "excel95-biff5.xls",
    "xml-2003.xls",
    "html-table.xls",
  ])("reads the German contacts of %s", async (file) => {
    const result = await readSpreadsheetWorkbook(file, fixture(file));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [sheet] = result.workbook.sheets;
    expect(sheet.headers).toEqual(["Vorname", "Nachname", "E-Mail", "Telefon", "Firma", "Notiz"]);
    expect(sheet.rows.map((row) => row.cells)).toEqual(contacts);
    expect(sheet.rows.map((row) => row.sheetRow)).toEqual([2, 3]);
  });

  it("reads a workbook saved by Excel 95", async () => {
    const result = await readSpreadsheetWorkbook("excel95-genuine.xls", fixture("excel95-genuine.xls"));
    expect(result.ok && result.workbook.sheets.map((sheet) => sheet.name)).toEqual(["Feuil1"]);
    expect(result.ok && result.workbook.sheets[0].rows[1].cells.slice(1, 3)).toEqual([1, 1]);
  });

  it("reads a workbook saved by Excel 16 for Mac", async () => {
    const result = await readSpreadsheetWorkbook("excel-mac-16.xlsx", fixture("excel-mac-16.xlsx"));
    expect(result.ok && result.workbook.sheets).toEqual([
      {
        name: "File",
        headers: ["Title", "Country", "Position"],
        rows: [
          { sheetRow: 2, cells: ["Title1", "USA", "QA"] },
          { sheetRow: 3, cells: ["Title2", "Europe", "Development"] },
        ],
      },
    ]);
  });

  it("takes a CSV file up to the row limit, with blank lines, and refuses one row more", async () => {
    const csv = (rows: number, blankLines = 0) => {
      const blanks = Array.from({ length: blankLines }, () => "");
      const values = Array.from({ length: rows }, (_, index) => `Row ${index}`);
      return new TextEncoder().encode(["Name", ...blanks, ...values].join("\n")).buffer;
    };
    const full = await readSpreadsheetWorkbook("full.csv", csv(5000, 100));
    expect(full.ok && full.workbook.sheets[0].rows.length).toBe(5000);
    expect(await readSpreadsheetWorkbook("over.csv", csv(5001))).toEqual({ ok: false, problem: "tooManyRows" });
    expect(await readSpreadsheetWorkbook("far-over.csv", csv(60000))).toEqual({ ok: false, problem: "tooManyRows" });
  });

  it("takes a sheet up to the column limit, with blank columns behind it, and refuses a value beyond it", async () => {
    const row = (columns: number, blanks = 0) => [
      ...Array.from({ length: columns }, (_, index) => `Value ${index + 1}`),
      ...Array.from({ length: blanks }, () => ""),
    ];
    const csv = (rows: string[][]) =>
      readSpreadsheetWorkbook(
        "list.csv",
        new TextEncoder().encode(rows.map((cells) => cells.join(";")).join("\n")).buffer,
      );
    const xlsx = async (rows: string[][]) =>
      readSpreadsheetWorkbook(
        "list.xlsx",
        await buffer((workbook) => {
          const sheet = workbook.addWorksheet("list");
          for (const cells of rows) sheet.addRow(cells);
        }),
      );
    for (const read of [csv, xlsx]) {
      const full = await read([row(200, 30), row(200, 30)]);
      expect(full.ok && full.workbook.sheets[0].headers).toEqual(row(200));
      expect(full.ok && full.workbook.sheets[0].rows[0].cells).toEqual(row(200));
      expect(await read([row(201), row(1)])).toEqual({ ok: false, problem: "tooManyColumns" });
      expect(await read([row(3), row(3), row(201)])).toEqual({ ok: false, problem: "tooManyColumns" });
    }
  });

  it.each([
    ["list.csv", "csv"],
    ["list.xlsx", "xlsx"],
    ["list.xls", "biff8"],
  ] as const)("takes the first row of %s that is not blank as the headings", async (file, bookType) => {
    const result = await readSpreadsheetWorkbook(
      file,
      written([{ name: "list", rows: [[], [null, " "], ["Name", "City"], [], ["Atlas", "Köln"]] }], bookType),
    );
    expect(result.ok && result.workbook.sheets).toEqual([
      { name: "list", headers: ["Name", "City"], rows: [{ sheetRow: 5, cells: ["Atlas", "Köln"] }] },
    ]);
  });

  it.each([
    ["list.xlsx", "xlsx"],
    ["list.xls", "biff8"],
  ] as const)("offers the sheets of %s that can be seen before the hidden ones", async (file, bookType) => {
    const sheet = (name: string, hidden: 0 | 1 | 2) => ({ name, hidden, rows: [["Name"], [name]] });
    const result = await readSpreadsheetWorkbook(
      file,
      written([sheet("Lists", 1), sheet("Contacts", 0), sheet("Settings", 2), sheet("Companies", 0)], bookType),
    );
    expect(result.ok && result.workbook.sheets.map((read) => read.name)).toEqual([
      "Contacts",
      "Companies",
      "Lists",
      "Settings",
    ]);
  });

  it("offers a list with headings in the first row before a cover that begins with a blank row", async () => {
    const cover = { name: "Cover", rows: [[], ["Export of our contacts"], ["Made on 4 March"]] };
    const list = {
      name: "Contacts",
      rows: [
        ["Name", "City"],
        ["Atlas", "Köln"],
      ],
    };
    const result = await readSpreadsheetWorkbook("list.xlsx", written([cover, list], "xlsx"));
    expect(result.ok && result.workbook.sheets.map((read) => read.name)).toEqual(["Contacts", "Cover"]);
  });

  it("reads a written date with a space or an hour alone, and leaves as text what is no plain date", async () => {
    const texts = [
      "2026-03-04 09:30:00",
      "2026-03-04T09",
      "2026-03-04Z",
      "2026-02-30",
      "2026-03-04T23:30:00-05:00",
      "2026-03-04 at nine",
      "09:30 or later",
    ];
    const zip = XLSX.CFB.read(
      new Uint8Array(written([{ name: "List", rows: [["Start"], ...texts.map(() => [0])] }], "xlsx")),
      {
        type: "buffer",
      },
    );
    const sheet = XLSX.CFB.find(zip, "/xl/worksheets/sheet1.xml");
    if (!sheet) throw new Error("the file holds no sheet");
    const cells = texts.map(
      (text, index) => `<row r="${index + 2}"><c r="A${index + 2}" t="d"><v>${text}</v></c></row>`,
    );
    const xml = new TextDecoder().decode(Uint8Array.from(sheet.content));
    sheet.content = Buffer.from(xml.replace(/<row r="2".*<\/row>/s, cells.join("")));
    const bytes = XLSX.CFB.write(zip, { type: "buffer", fileType: "zip" }) as Uint8Array;

    const result = await readSpreadsheetWorkbook("list.xlsx", new Uint8Array(bytes).slice().buffer);
    expect(result.ok && result.workbook.sheets[0].rows.map((row) => row.cells[0])).toEqual([
      new Date("2026-03-04T09:30:00Z"),
      new Date("2026-03-04T09:00:00Z"),
      new Date("2026-03-04T00:00:00Z"),
      ...texts.slice(3),
    ]);
  });

  it("names a CSV sheet after its file and rejects an empty one", async () => {
    const csv = new TextEncoder().encode("Name;Notes\nAtlas;\n").buffer;
    const result = await readSpreadsheetWorkbook("Leads.csv", csv);
    expect(result.ok && result.workbook.sheets[0]).toMatchObject({ name: "Leads", rows: [{ cells: ["Atlas", null] }] });
    expect(await readSpreadsheetWorkbook("Leads.csv", new TextEncoder().encode("Name\n").buffer)).toEqual({
      ok: false,
      problem: "empty",
    });
  });

  it("keeps the separators, quotation marks and line breaks inside a quoted CSV cell", async () => {
    const csv = 'Name,Notes,Amount\r\n"Müller, Anna","She said ""hi""\nthen left",12\r\nBob,,3\r\n';
    const result = await readSpreadsheetWorkbook("contacts.csv", new TextEncoder().encode(csv).buffer);
    expect(result.ok && result.workbook.sheets).toEqual([
      {
        name: "contacts",
        headers: ["Name", "Notes", "Amount"],
        rows: [
          { sheetRow: 2, cells: ["Müller, Anna", 'She said "hi"\nthen left', "12"] },
          { sheetRow: 3, cells: ["Bob", null, "3"] },
        ],
      },
    ]);
  });

  it("reads a tab separated UTF-16 file and a CSV file that names its separator", async () => {
    const utf16 = Uint16Array.from("\uFEFFName\tCity\nJürgen\tKöln\n", (character) => character.charCodeAt(0)).buffer;
    const tabs = await readSpreadsheetWorkbook("unicode.csv", utf16);
    expect(tabs.ok && tabs.workbook.sheets[0]).toMatchObject({
      headers: ["Name", "City"],
      rows: [{ cells: ["Jürgen", "Köln"] }],
    });
    const named = await readSpreadsheetWorkbook("named.csv", new TextEncoder().encode("sep=|\nA|B\nx,y|z\n").buffer);
    expect(named.ok && named.workbook.sheets[0]).toMatchObject({
      headers: ["A", "B"],
      rows: [{ cells: ["x,y", "z"] }],
    });
  });

  it("refuses a CSV file whose bytes are not text", async () => {
    expect(await readSpreadsheetWorkbook("Leads.csv", Uint8Array.of(0x00, 0x01, 0x02, 0x00).buffer)).toEqual({
      ok: false,
      problem: "unreadable",
    });
  });

  it("reads every sheet of an Excel 97-2003 workbook with its dates, numbers and booleans", async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet(
        [
          ["Name", "Start", "Budget", "Active"],
          ["Atlas", new Date(Date.UTC(2026, 0, 2)), 1200.5, true],
          [],
          ["Borealis", null, 7, false],
        ],
        { cellDates: true, UTC: true },
      ),
      "Projects",
    );
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([]), "Empty");
    const bytes = XLSX.write(book, { bookType: "biff8", type: "array" }) as ArrayBuffer;
    const result = await readSpreadsheetWorkbook("projects.XLS", bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.workbook.sheets.map((sheet) => sheet.name)).toEqual(["Projects"]);
    const [projects] = result.workbook.sheets;
    expect(projects.headers).toEqual(["Name", "Start", "Budget", "Active"]);
    expect(projects.rows).toEqual([
      { sheetRow: 2, cells: ["Atlas", new Date(Date.UTC(2026, 0, 2)), 1200.5, true] },
      { sheetRow: 4, cells: ["Borealis", null, 7, false] },
    ]);
    expect(await readSpreadsheetWorkbook("renamed.xlsx", fixture("legacy-biff8.xls"))).toMatchObject({ ok: true });
    const broken = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]).buffer;
    expect(await readSpreadsheetWorkbook("broken.xls", broken)).toEqual({ ok: false, problem: "unreadable" });
  });
});
