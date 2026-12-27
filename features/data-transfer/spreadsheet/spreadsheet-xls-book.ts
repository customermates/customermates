import * as XLSX from "xlsx";

import { isLegacyWorkbook } from "./spreadsheet-signature";

export type XlsSheet = { name: string; hidden: boolean; rows: unknown[][] };

function sheetRows(sheet: XLSX.WorkSheet | undefined): unknown[][] {
  if (!sheet) return [];
  const firstRow = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s.r : 0;
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: true,
    UTC: true,
  });
  return [...Array.from({ length: firstRow }, () => []), ...rows];
}

export function readXlsBook(bytes: Uint8Array): XlsSheet[] | null {
  let book: XLSX.WorkBook;
  try {
    if (isLegacyWorkbook(bytes)) XLSX.CFB.read(bytes, { type: "array" });
    book = XLSX.read(bytes, { type: "array", cellDates: true, dense: true });
  } catch {
    return null;
  }
  return book.SheetNames.map((name, index) => ({
    name,
    hidden: Boolean(book.Workbook?.Sheets?.[index]?.Hidden),
    rows: sheetRows(book.Sheets[name]),
  }));
}
