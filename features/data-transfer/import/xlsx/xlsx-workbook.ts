import { readCsvRows } from "@/features/data-transfer/spreadsheet/spreadsheet-csv";
import { isLegacyWorkbook, isZipArchive } from "@/features/data-transfer/spreadsheet/spreadsheet-signature";
import { withoutFormulaGuard } from "@/features/data-transfer/spreadsheet/spreadsheet-values";

export type XlsxCell = string | number | boolean | Date | null;

export type XlsxRow = { sheetRow: number; cells: XlsxCell[] };

export type XlsxSheet = { name: string; headers: string[]; rows: XlsxRow[] };

export type XlsxWorkbook = { sheets: XlsxSheet[] };

export type XlsxFileProblem = "tooLarge" | "tooManyColumns" | "tooManyRows" | "empty" | "unreadable";

const XLSX_MAX_FILE_BYTES = 10 * 1024 * 1024;

const XLSX_MAX_ROWS = 5_000;

const XLSX_MAX_COLUMNS = 200;

type RichTextRun = { text?: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function xlsxCellValue(raw: unknown): XlsxCell {
  if (raw === undefined || raw === null) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") return withoutFormulaGuard(raw);
  if (!isRecord(raw) || "error" in raw) return null;
  if ("result" in raw) return xlsxCellValue(raw.result);
  if ("text" in raw && "hyperlink" in raw) return xlsxCellValue(raw.text);
  if ("richText" in raw && Array.isArray(raw.richText)) {
    return withoutFormulaGuard(
      (raw.richText as RichTextRun[]).map((run) => (typeof run?.text === "string" ? run.text : "")).join(""),
    );
  }
  return null;
}

export function xlsxCellText(cell: XlsxCell): string {
  if (cell === null) return "";
  if (cell instanceof Date) return cell.toISOString();
  return String(cell).trim();
}

export function isSpreadsheetFileName(name: string): boolean {
  return /\.(xlsx|xls|csv)$/i.test(name.trim());
}

type ReadableSheet = {
  name: string;
  state: "visible" | "hidden" | "veryHidden";
  rowCount: number;
  getRow: (index: number) => { values: unknown };
};

function rowCells(sheet: ReadableSheet, index: number): { cells: XlsxCell[]; blank: boolean; tooWide: boolean } {
  const values = sheet.getRow(index).values;
  const all = Array.isArray(values) ? values.slice(1).map(xlsxCellValue) : [];
  const isBlank = (cell: XlsxCell) => xlsxCellText(cell) === "";
  return {
    cells: all.slice(0, XLSX_MAX_COLUMNS),
    blank: all.every(isBlank),
    tooWide: !all.slice(XLSX_MAX_COLUMNS).every(isBlank),
  };
}

function readSheet(sheet: ReadableSheet): XlsxSheet | "tooManyColumns" | "tooManyRows" {
  const filled: XlsxRow[] = [];
  let width = 0;
  for (let index = 1; index <= sheet.rowCount; index += 1) {
    const { cells, blank, tooWide } = rowCells(sheet, index);
    if (blank) continue;
    if (tooWide) return "tooManyColumns";
    if (filled.length > XLSX_MAX_ROWS) return "tooManyRows";
    width = Math.max(width, cells.length);
    filled.push({ sheetRow: index, cells });
  }
  const [headings, ...rows] = filled.map(({ sheetRow, cells }) => ({
    sheetRow,
    cells: Array.from({ length: width }, (_, index) => cells[index] ?? null),
  }));
  return { name: sheet.name, headers: headings?.cells.map(xlsxCellText) ?? [], rows };
}

type WorkbookResult = { ok: true; workbook: XlsxWorkbook } | { ok: false; problem: XlsxFileProblem };

function collectSheets(readable: ReadableSheet[]): WorkbookResult {
  const ranked: { sheet: XlsxSheet; rank: number }[] = [];
  for (const sheet of readable) {
    const read = readSheet(sheet);
    if (typeof read === "string") return { ok: false, problem: read };
    if (!read.headers.some(Boolean) || read.rows.length === 0) continue;
    const startsBlank = rowCells(sheet, 1).blank;
    ranked.push({ sheet: read, rank: (sheet.state === "visible" ? 0 : 2) + (startsBlank ? 1 : 0) });
  }
  const sheets = ranked.sort((one, other) => one.rank - other.rank).map(({ sheet }) => sheet);
  return sheets.length ? { ok: true, workbook: { sheets } } : { ok: false, problem: "empty" };
}

function rowsSheet(name: string, rows: unknown[][], hidden = false): ReadableSheet {
  return {
    name,
    state: hidden ? "hidden" : "visible",
    rowCount: rows.length,
    getRow: (index) => ({ values: [undefined, ...(rows[index - 1] ?? [])] }),
  };
}

function readCsvWorkbook(bytes: Uint8Array, name: string): WorkbookResult {
  const csv = readCsvRows(bytes, XLSX_MAX_ROWS * 10);
  if (!csv) return { ok: false, problem: "unreadable" };
  if (csv.truncated) return { ok: false, problem: "tooManyRows" };
  const rows = csv.rows.map((row) => row.cells.map((cell) => cell || null));
  return collectSheets([rowsSheet(name.trim().replace(/\.[^.]+$/, "") || "Sheet", rows)]);
}

async function readLegacyWorkbook(bytes: Uint8Array): Promise<WorkbookResult> {
  const { readXlsBook } = await import("@/features/data-transfer/spreadsheet/spreadsheet-xls-book");
  const sheets = readXlsBook(bytes);
  if (!sheets) return { ok: false, problem: "unreadable" };
  return collectSheets(sheets.map(({ name, rows, hidden }) => rowsSheet(name, rows, hidden)));
}

export async function readSpreadsheetWorkbook(name: string, buffer: ArrayBuffer): Promise<WorkbookResult> {
  if (buffer.byteLength > XLSX_MAX_FILE_BYTES) return { ok: false, problem: "tooLarge" };
  const bytes = new Uint8Array(buffer);
  if (isZipArchive(bytes)) return readXlsxWorkbook(buffer);
  if (isLegacyWorkbook(bytes) || /\.xls$/i.test(name.trim())) return readLegacyWorkbook(bytes);
  return readCsvWorkbook(bytes, name);
}

export async function readXlsxWorkbook(buffer: ArrayBuffer): Promise<WorkbookResult> {
  if (buffer.byteLength > XLSX_MAX_FILE_BYTES) return { ok: false, problem: "tooLarge" };
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    return { ok: false, problem: "unreadable" };
  }
  return collectSheets(workbook.worksheets);
}
