import type { RecordFieldView, RecordRef, RecordScalar } from "@/features/records/record-model.schema";
import type { RecordIdentityInput } from "@/features/records/record-identity.schema";
import type { SpreadsheetDateOrder, SpreadsheetLocale } from "@/features/data-transfer/spreadsheet/spreadsheet.schema";
import type { XlsxCell } from "./xlsx-workbook";

import {
  columnDateOrder,
  columnNumberLocale,
  matchOptionKey,
  parseDateTimeText,
  parseSpreadsheetCurrency,
} from "@/features/data-transfer/spreadsheet/spreadsheet-values";
import { channelClass } from "@/features/records/record-identity-provider";
import { inferChannelProviders, normalizeChannelValue } from "@/features/records/channel-value";
import { scalarMatchesType } from "@/features/records/record-model-validation";
import {
  addressFromText,
  cleanAddressPart,
  RECORD_ADDRESS_PART_LIMITS,
  type RecordAddressPart,
} from "@/features/records/record-address-value";
import { countryCodeFromText } from "@/features/addresses/address-country-name";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";
import { DAY_MS } from "@/core/utils/date";

import { normalizeXlsxHeader } from "./xlsx-mapping";
import { sameClockTime } from "./xlsx-time-zone";
import { xlsxCellText } from "./xlsx-workbook";

export type XlsxIssueCode =
  | "required"
  | "invalidNumber"
  | "currencyMismatch"
  | "invalidDate"
  | "invalidBoolean"
  | "invalidUrl"
  | "invalidChannel"
  | "invalidPhone"
  | "invalidValue"
  | "unknownOption"
  | "unknownMember"
  | "ambiguousMember"
  | "unknownRecord"
  | "ambiguousRecord"
  | "singleRecord"
  | "alreadyLinked"
  | "recordNotCreated"
  | "tooManyValues"
  | "invalidRecordId"
  | "noMatch"
  | "ambiguousMatch"
  | "duplicateMatch"
  | "missingMatchValue"
  | "restricted"
  | "lookupUnavailable"
  | "fileNotImportable"
  | "unknownCountry";

type XlsxParsed<T> = { ok: true; value: T } | { ok: false; code: XlsxIssueCode; value?: string };

export type XlsxNotation = {
  numbers: SpreadsheetLocale | null;
  dates: SpreadsheetDateOrder | null;
  timeZone: string;
};

export type XlsxMember = { id: string; email: string; name: string };

export type XlsxRecordIndex = {
  byTitle: Map<string, RecordRef[]>;
  byId: Map<string, RecordRef>;
  complete: boolean;
  notCreated?: Map<string, string>;
};

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ISO_TIME_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}[T ].*(?:Z|[+-]\d{2}:?\d{2})$/i;

const NUMBER_CELL_DECIMALS = 10;

const PHONE_NUMBER = /^\(?\+?[\d\s\-–().\/]{6,}(?:(?:ext|x|#)[\s.]*\d+)?$/i;

const PHONE_COUNTRY_CODE = /^\(?(?:\+|00)/;

const PHONE_WITHOUT_PLUS = new Map([["de", /^49(?:[\s\-–.\/]*\d){9,}$/]]);

const TRUE_WORDS = ["true", "yes", "y", "1", "x", "ja", "j", "oui", "si", "wahr", "vrai", "vero", "verdadero"];

const FALSE_WORDS = ["false", "no", "n", "0", "nein", "non", "falsch", "faux", "falso"];

function ok<T>(value: T): XlsxParsed<T> {
  return { ok: true, value };
}

function issue<T>(code: XlsxIssueCode, value?: string): XlsxParsed<T> {
  return value === undefined ? { ok: false, code } : { ok: false, code, value };
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

function utcDate(date: Date): string {
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function excelSerialDate(serial: number): Date | null {
  const yearAlone = Number.isInteger(serial) && serial >= 1900 && serial <= 2100;
  if (yearAlone || !Number.isFinite(serial) || serial < 1 || serial >= 2_958_466) return null;
  return new Date(EXCEL_EPOCH_MS + Math.round(serial * DAY_MS));
}

export function xlsxColumnNotation(
  cells: readonly XlsxCell[],
  field: RecordFieldView,
  locale: SpreadsheetLocale,
): Omit<XlsxNotation, "timeZone"> {
  const texts = cells.filter((cell) => typeof cell === "string");
  switch (field.valueType) {
    case "number":
      return { numbers: columnNumberLocale(texts, locale), dates: null };
    case "currency":
      return { numbers: columnNumberLocale(texts, locale, field.format), dates: null };
    case "date":
    case "dateTime":
    case "dateRange":
    case "dateTimeRange":
      return { numbers: null, dates: columnDateOrder(texts, locale) };
    default:
      return { numbers: null, dates: null };
  }
}

export function parseXlsxDate(cell: XlsxCell, order: XlsxNotation["dates"]): Date | null {
  if (cell instanceof Date) return cell;
  if (typeof cell === "number") return excelSerialDate(cell);
  const text = xlsxCellText(cell)
    .replace(/ UTC$/, "")
    .replace(/(\.\d{6})\d+/, "$1")
    .replace(/^(\d{4}-\d{2}-\d{2}) (?=.*(?:Z|[+-]\d{2}:?\d{2})$)/, "$1T");
  if (/^\d+(?:\.\d+)?$/.test(text)) return excelSerialDate(Number(text));
  const dayFirst = /^\d{1,2}\./.test(text);
  if (!order && !dayFirst && !/^\d{4}/.test(text)) return null;
  const parsed = parseDateTimeText(text, DEFAULT_LOCALE, "UTC", dayFirst ? "dmy" : (order ?? undefined));
  const date = parsed === null ? null : new Date(parsed);
  return date && date.getUTCFullYear() >= 100 ? date : null;
}

export function parseXlsxDecimal(
  cell: XlsxCell,
  locale: XlsxNotation["numbers"],
): { value: string; currency: string | null } | null {
  if (cell instanceof Date) return null;
  if (!locale && typeof cell === "string" && /\d[.,]\d/.test(cell)) return null;
  const rounded = typeof cell === "number" ? Number(cell.toFixed(NUMBER_CELL_DECIMALS)) : cell;
  const parsed = parseSpreadsheetCurrency(rounded, locale ?? DEFAULT_LOCALE);
  return parsed && { ...parsed, value: parsed.value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") };
}

export function parseXlsxBoolean(cell: XlsxCell): boolean | null {
  if (typeof cell === "boolean") return cell;
  if (typeof cell === "number") return cell === 1 ? true : cell === 0 ? false : null;
  const text = normalizeXlsxHeader(xlsxCellText(cell));
  if (TRUE_WORDS.includes(text) || xlsxCellText(cell) === "✓") return true;
  if (FALSE_WORDS.includes(text)) return false;
  return null;
}

function splitXlsxList(text: string, separators: RegExp = /[\n;,]/): string[] {
  return text
    .split(separators)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function plainTextDocument(text: string): string {
  const paragraphs = text.replace(/\r\n?/g, "\n").split("\n");
  return JSON.stringify({
    type: "doc",
    content: paragraphs.map((paragraph) =>
      paragraph ? { type: "paragraph", content: [{ type: "text", text: paragraph }] } : { type: "paragraph" },
    ),
  });
}

function textScalar(text: string, field: RecordFieldView): XlsxParsed<string> {
  if (scalarMatchesType({ kind: "text", value: text }, field.valueType)) return ok(text);
  if (field.valueType === "url") return issue("invalidUrl", text);
  return issue("invalidValue", text);
}

function optionId(text: string, field: RecordFieldView): string | null {
  const key = matchOptionKey(text);
  const match =
    field.options.find((option) => option.label === text || option.id === text) ??
    field.options.find((option) => matchOptionKey(option.label) === key);
  return match?.id ?? null;
}

function dateScalar(
  cell: XlsxCell,
  kind: "date" | "dateTime",
  { dates, timeZone }: Pick<XlsxNotation, "dates" | "timeZone">,
): XlsxParsed<string> {
  const parsed = parseXlsxDate(cell, dates);
  if (!parsed) return issue("invalidDate", xlsxCellText(cell));
  const text = typeof cell === "string" ? cell.trim() : "";
  const namesOffset = ISO_TIME_WITH_OFFSET.test(text);
  if (kind === "date") return ok(namesOffset ? text.slice(0, 10) : utcDate(parsed));
  const isInstant = namesOffset || text.endsWith(" UTC");
  return ok((isInstant ? parsed : sameClockTime(parsed, "UTC", timeZone)).toISOString());
}

export function parseRecordAddressPart(cell: XlsxCell, part: RecordAddressPart): XlsxParsed<string | null> {
  const text = xlsxCellText(cell).trim();
  if (!text) return ok(null);
  if (part !== "countryCode") return ok(cleanAddressPart(text, RECORD_ADDRESS_PART_LIMITS[part]));
  const code = countryCodeFromText(text);
  return code ? ok(code) : issue("unknownCountry", text);
}

export function parseXlsxRangePart(
  cell: XlsxCell,
  field: RecordFieldView,
  notation: XlsxNotation,
): XlsxParsed<string | null> {
  if (!xlsxCellText(cell)) return ok(null);
  return dateScalar(cell, field.valueType === "dateRange" ? "date" : "dateTime", notation);
}

function rangeScalar(cell: XlsxCell, kind: "date" | "dateTime", notation: XlsxNotation): XlsxParsed<RecordScalar> {
  const text = xlsxCellText(cell);
  const parts = text.split(/\s+(?:\/|–|-|to|bis)\s+|\s*\/\s*(?=\d{4}-)/).map((part) => part.trim());
  if (parts.length !== 2) return issue("invalidDate", text);
  const [start, end] = parts.map((part) => (part ? dateScalar(part, kind, notation) : ok("")));
  if (!start.ok || !end.ok) return issue("invalidDate", text);
  return ok({ kind: "range", start: start.value || null, end: end.value || null });
}

function parseXlsxMember(text: string, members: XlsxMember[]): XlsxParsed<string> {
  const lower = text.trim().toLocaleLowerCase("en");
  const byEmail = members.filter((member) => member.email.toLocaleLowerCase("en") === lower);
  if (byEmail.length === 1) return ok(byEmail[0].id);
  const key = matchOptionKey(text);
  const byName = members.filter((member) => matchOptionKey(member.name) === key || member.id === text);
  if (byName.length === 1) return ok(byName[0].id);
  return issue(byName.length > 1 ? "ambiguousMember" : "unknownMember", text);
}

export function parseXlsxFieldCell(
  cell: XlsxCell,
  field: RecordFieldView,
  members: XlsxMember[] | null,
  notation: XlsxNotation,
): XlsxParsed<RecordScalar | null> {
  const text = xlsxCellText(cell);
  if (cell === null || (typeof cell === "string" && !text)) return ok(null);
  switch (field.valueType) {
    case "number":
    case "currency": {
      const parsed = parseXlsxDecimal(cell, notation.numbers);
      if (!parsed) return issue("invalidNumber", text);
      if (field.valueType === "number") return ok({ kind: "decimal", value: parsed.value, currency: null });
      const currency = field.format?.currency ?? parsed.currency;
      if (!currency) return issue("invalidNumber", text);
      if (parsed.currency && parsed.currency !== currency) return issue("currencyMismatch", text);
      return ok({ kind: "decimal", value: parsed.value, currency });
    }
    case "boolean": {
      const value = parseXlsxBoolean(cell);
      return value === null ? issue("invalidBoolean", text) : ok({ kind: "boolean", value });
    }
    case "date":
    case "dateTime": {
      const parsed = dateScalar(cell, field.valueType, notation);
      return parsed.ok ? ok({ kind: field.valueType, value: parsed.value }) : parsed;
    }
    case "dateRange":
    case "dateTimeRange":
      return rangeScalar(cell, field.valueType === "dateRange" ? "date" : "dateTime", notation);
    case "select": {
      if (!field.multiple) {
        const id = optionId(text, field);
        return id ? ok({ kind: "select", value: id }) : issue("unknownOption", text);
      }
      const ids: string[] = [];
      for (const part of splitXlsxList(text)) {
        const id = optionId(part, field);
        if (!id) return issue("unknownOption", part);
        if (!ids.includes(id)) ids.push(id);
      }
      return ids.length > 100
        ? issue("tooManyValues", text)
        : ok(ids.length ? { kind: "selectList", value: ids } : null);
    }
    case "member": {
      if (!members) return issue("lookupUnavailable", text);
      const parsed = parseXlsxMember(text, members);
      return parsed.ok ? ok({ kind: "member", value: parsed.value }) : parsed;
    }
    case "richText":
      return ok({ kind: "richText", documentJson: plainTextDocument(text) });
    case "address": {
      const address = addressFromText(text);
      return ok(address && { kind: "address", value: address });
    }
    case "file":
      return issue("fileNotImportable", text);
    case "text":
    case "url": {
      if (!field.multiple) {
        const parsed = textScalar(text, field);
        return parsed.ok ? ok({ kind: "text", value: parsed.value }) : parsed;
      }
      const values: string[] = [];
      for (const part of splitXlsxList(text, field.valueType === "text" ? /\n|,\s/ : /[\n;,]/)) {
        const parsed = textScalar(part, field);
        if (!parsed.ok) return parsed;
        values.push(parsed.value);
      }
      return values.length > 100
        ? issue("tooManyValues", text)
        : ok(values.length ? { kind: "textList", value: values } : null);
    }
    default:
      return issue("invalidValue", text);
  }
}

type XlsxLeftOutPhone = { value: string; country?: string };

type XlsxChannels = {
  identities: RecordIdentityInput[];
  shown: string;
  leftOut: XlsxLeftOutPhone[];
  phonesWithoutCountry: number;
};

export function parseXlsxChannelsCell(cell: XlsxCell, region: string | null): XlsxParsed<XlsxChannels> {
  const text = xlsxCellText(cell);
  const identities: RecordIdentityInput[] = [];
  const shown: string[] = [];
  const leftOut: XlsxLeftOutPhone[] = [];
  let phonesWithoutCountry = 0;
  for (const part of splitXlsxList(text)) {
    const isPhone = PHONE_NUMBER.test(part);
    const needsCountry = isPhone && !PHONE_COUNTRY_CODE.test(part);
    if (needsCountry) phonesWithoutCountry += 1;
    const providers = isPhone ? (["phone"] as const) : inferChannelProviders(part, region);
    const lostPlus = PHONE_WITHOUT_PLUS.get(region ?? "")?.test(part);
    const written = lostPlus ? `+${part}` : part.replace(/^\(\+/, "+(");
    const value = providers.length === 1 ? normalizeChannelValue(providers[0], written, region) : null;
    if (!value) {
      if (!isPhone) return issue("invalidChannel", part);
      leftOut.push({ value: part, ...(needsCountry && region ? { country: region } : {}) });
      continue;
    }
    const provider = providers[0];
    shown.push(isPhone ? value : part);
    if (
      !identities.some(
        (identity) => identity.value === value && channelClass(identity.provider) === channelClass(provider),
      )
    )
      identities.push({ provider, value });
  }
  return identities.length > 100
    ? issue("tooManyValues", text)
    : ok({ identities, shown: shown.join(", "), leftOut, phonesWithoutCountry });
}

export type XlsxLeftOutLink = { code: XlsxIssueCode; value: string; reason?: string; newName?: true };

export function distinctXlsxNames(names: string[]): string[] {
  const distinct = new Map<string, string>();
  for (const name of names) {
    const key = matchOptionKey(name);
    if (!distinct.has(key)) distinct.set(key, name);
  }
  return [...distinct.values()];
}

export function parseXlsxRelationshipCell(
  cell: XlsxCell,
  index: XlsxRecordIndex | null,
  single: boolean,
): XlsxParsed<{ targets: RecordRef[]; leftOut: XlsxLeftOutLink[] }> {
  const text = xlsxCellText(cell);
  if (!text) return ok({ targets: [], leftOut: [] });
  if (!index) return issue("lookupUnavailable", text);
  const targets: RecordRef[] = [];
  const leftOut: XlsxLeftOutLink[] = [];
  const recordsOf = (name: string): RecordRef[] => {
    const byId = UUID.test(name) ? index.byId.get(name.toLowerCase()) : undefined;
    return byId ? [byId] : (index.byTitle.get(matchOptionKey(name)) ?? []);
  };
  const link = (name: string, newName: boolean) => {
    const records = recordsOf(name);
    const reason = index.notCreated?.get(matchOptionKey(name));
    if (records.length === 1) {
      if (!targets.some((target) => target.recordId === records[0].recordId)) targets.push(records[0]);
    } else if (records.length > 1) leftOut.push({ code: "ambiguousRecord", value: name });
    else if (reason !== undefined) leftOut.push({ code: "recordNotCreated", value: name, reason });
    else if (!index.complete) leftOut.push({ code: "lookupUnavailable", value: name });
    else leftOut.push({ code: "unknownRecord", value: name, ...(newName && !UUID.test(name) ? { newName } : {}) });
  };
  const names = distinctXlsxNames(splitXlsxList(text, /[\n;]/));
  for (const name of single ? names.slice(0, 1) : names) {
    const parts = single || recordsOf(name).length ? [] : distinctXlsxNames(splitXlsxList(name, /,/));
    if (parts.some((part) => recordsOf(part).length)) for (const part of parts) link(part, false);
    else link(name, true);
  }
  if (single) leftOut.push(...names.slice(1).map((value) => ({ code: "singleRecord" as const, value })));
  return ok({ targets, leftOut });
}

export function parseXlsxMembersCell(cell: XlsxCell, members: XlsxMember[] | null): XlsxParsed<string[]> {
  const text = xlsxCellText(cell);
  if (!text) return ok([]);
  if (!members) return issue("lookupUnavailable", text);
  const ids: string[] = [];
  for (const part of splitXlsxList(text)) {
    const parsed = parseXlsxMember(part, members);
    if (!parsed.ok) return parsed;
    if (!ids.includes(parsed.value)) ids.push(parsed.value);
  }
  return ok(ids);
}

export function parseXlsxRecordId(cell: XlsxCell): XlsxParsed<string | null> {
  const text = xlsxCellText(cell);
  if (!text) return ok(null);
  return UUID.test(text) ? ok(text.toLowerCase()) : issue("invalidRecordId", text);
}
