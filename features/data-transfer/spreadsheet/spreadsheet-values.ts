import { z } from "zod";

import type { RecordField } from "@/features/records/record-model.schema";

import { calendarDateOrNull, isCalendarDate } from "@/features/record-calendar/calendar-date";
import { offsetText, zonedOffsetMinutes } from "@/features/record-calendar/zoned-time";
import { derivedFractionDigits } from "@/features/records/derived-value-format";
import { DEFAULT_LOCALE, FORMATTING_LOCALES, formattingTagFor } from "@/i18n/locale-registry";
import { MINUTE_MS } from "@/core/utils/date";

import type { SpreadsheetCell, SpreadsheetDateOrder, SpreadsheetLocale } from "./spreadsheet.schema";

const GROUPING_CHARACTERS = /[\s  '’]/g;
const CURRENCY_SYMBOLS: ReadonlyArray<readonly [string, string]> = [
  ["€", "EUR"],
  ["$", "USD"],
  ["£", "GBP"],
  ["¥", "JPY"],
  ["₹", "INR"],
  ["Fr.", "CHF"],
];
const SEPARATORS = [
  [",", "."],
  [".", ","],
] as const;
const SPLIT_DATE_PATTERN = /(?<![\d/-])(\d{1,2})([/-])(\d{1,2})\2(?:\d{4}|\d{2})(?!\d)/g;
const CURRENCY_CODE = /(?<![A-Za-z])[A-Z]{3}(?![A-Za-z])/;
const TRUE_WORDS = new Set([
  "true",
  "yes",
  "y",
  "1",
  "x",
  "✓",
  "✔",
  "on",
  "ja",
  "j",
  "wahr",
  "sí",
  "si",
  "verdadero",
  "oui",
  "vrai",
  "sì",
  "vero",
  "waar",
  "tak",
  "prawda",
  "sim",
  "verdadeiro",
]);
const FALSE_WORDS = new Set([
  "false",
  "no",
  "n",
  "0",
  "off",
  "nein",
  "falsch",
  "falso",
  "non",
  "faux",
  "nee",
  "onwaar",
  "nie",
  "fałsz",
  "não",
  "nao",
]);
const DATE_PATTERN = /^(\d{1,4})([./-])(\d{1,2})\2(\d{1,4})\.?$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?\s*([ap]\.?m\.?)?$/i;
const OFFSET_PATTERN = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const NAME_PARTICLES = new Set([
  "da",
  "das",
  "de",
  "del",
  "della",
  "den",
  "der",
  "des",
  "di",
  "dos",
  "du",
  "la",
  "le",
  "ten",
  "ter",
  "van",
  "von",
  "zu",
]);
const NAME_TITLES = new Set(["dr", "prof", "mr", "mrs", "ms", "herr", "frau"]);
const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);
const GUARDED_FORMULA_START = /^'[=+\-@\t\r]/u;

type PersonName = { first: string; last: string };
type PersonNamePart = keyof PersonName;

export function withoutFormulaGuard(text: string): string {
  return GUARDED_FORMULA_START.test(text) ? text.slice(1) : text;
}

export function cellIsEmpty(cell: SpreadsheetCell): boolean {
  return cell === null || (typeof cell === "string" && cell.trim() === "");
}

export function cellText(cell: SpreadsheetCell): string {
  if (cell === null) return "";
  if (typeof cell === "number") return numberToDecimal(cell) ?? String(cell);
  return String(cell).trim();
}

function canonicalDecimal(sign: string, integer: string, fraction: string): string | null {
  if (!/^\d+$/.test(integer) || (fraction && !/^\d+$/.test(fraction))) return null;
  const whole = integer.replace(/^0+(?=\d)/, "");
  const value = fraction ? `${whole}.${fraction}` : whole;
  return sign === "-" && /[1-9]/.test(value) ? `-${value}` : value;
}

export function numberToDecimal(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  const text = /e/i.test(String(value))
    ? value.toLocaleString(formattingTagFor(DEFAULT_LOCALE), { useGrouping: false, maximumFractionDigits: 20 })
    : String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  return match ? canonicalDecimal(match[1], match[2], match[3] ?? "") : null;
}

type NumberConvention = { decimal: string; grouping: string };

const numberConventions = new Map<SpreadsheetLocale, NumberConvention>();

function numberConvention(locale: SpreadsheetLocale): NumberConvention {
  const cached = numberConventions.get(locale);
  if (cached) return cached;
  const parts = new Intl.NumberFormat(formattingTagFor(locale)).formatToParts(1234567.5);
  const decimal = parts.find((part) => part.type === "decimal")?.value ?? ".";
  const group = parts.find((part) => part.type === "group")?.value ?? "";
  const convention = { decimal, grouping: group && !/\s/.test(group) ? group : decimal === "," ? "." : "," };
  numberConventions.set(locale, convention);
  return convention;
}

function isGrouped(text: string, grouping: string): boolean {
  const groups = text.split(grouping);
  const last = groups.at(-1) ?? "";
  if (groups.length < 2 || !/^[1-9]\d{0,2}$/.test(groups[0]) || !/^\d{3}$/.test(last)) return false;
  const middle = groups.slice(1, -1);
  if (middle.every((group) => /^\d{3}$/.test(group))) return true;
  return grouping === "," && groups[0].length < 3 && middle.every((group) => /^\d{2}$/.test(group));
}

export function parseDecimalText(input: string, locale: SpreadsheetLocale): string | null {
  const text = input.replace(GROUPING_CHARACTERS, "");
  const match = /^([+-]?)([\d.,]+)$/.exec(text);
  if (!match) return null;
  const [, sign, body] = match;
  const { decimal, grouping } = numberConvention(locale);
  if (body.includes(decimal)) {
    const [integer, fraction, extra] = body.split(decimal);
    if (extra !== undefined || !fraction) return null;
    if (integer.includes(grouping) && !isGrouped(integer, grouping)) return null;
    return canonicalDecimal(sign, integer.split(grouping).join(""), fraction);
  }
  if (!body.includes(grouping)) return canonicalDecimal(sign, body, "");
  if (isGrouped(body, grouping)) return canonicalDecimal(sign, body.split(grouping).join(""), "");
  const parts = body.split(grouping);
  return parts.length === 2 ? canonicalDecimal(sign, parts[0], parts[1]) : null;
}

export function parseSpreadsheetNumber(cell: SpreadsheetCell, locale: SpreadsheetLocale): string | null {
  if (typeof cell === "number") return numberToDecimal(cell);
  if (typeof cell !== "string") return null;
  return parseDecimalText(cell.trim(), locale);
}

function splitCurrency(input: string): { amount: string; currency: string | null } {
  let text = input.trim();
  let currency: string | null = null;
  const code = CURRENCY_CODE.exec(text)?.[0];
  for (const [mark, iso] of code ? [[code, code] as const, ...CURRENCY_SYMBOLS] : CURRENCY_SYMBOLS) {
    const [before, after, more] = text.split(mark);
    if (after === undefined || more !== undefined || (/\d/.test(before) && /\d/.test(after))) continue;
    currency ??= iso;
    text = `${before}${after}`.trim();
  }
  const negative = /^\(([^-]+)\)$/.exec(text);
  return { amount: negative ? `-${negative[1].trim()}` : text, currency };
}

function provenDecimalSeparator(text: string): string | null {
  for (const [decimal, grouping] of SEPARATORS) {
    const [integer, fraction, extra] = text.split(decimal);
    if (fraction === undefined) {
      if (isGrouped(text, grouping) && text.split(grouping).length > 2) return decimal;
    } else if (extra === undefined && /^\d+$/.test(fraction)) {
      const readable = /^\d+$/.test(integer) ? !isGrouped(text, decimal) : isGrouped(integer, grouping);
      if (readable) return decimal;
    }
  }
  return null;
}

export function columnNumberLocale(
  cells: readonly SpreadsheetCell[],
  locale: SpreadsheetLocale,
  amount?: RecordField["format"],
): SpreadsheetLocale | null {
  const proven = new Set<string>();
  const thousands = new Set<string>();
  for (const cell of cells) {
    if (typeof cell !== "string") continue;
    const text = splitCurrency(cell).amount.replace(GROUPING_CHARACTERS, "").replace(/^[+-]/, "");
    if (!/^[\d.,]+$/.test(text)) continue;
    const decimal = provenDecimalSeparator(text);
    if (decimal) proven.add(decimal);
    else for (const [other, grouping] of SEPARATORS) if (isGrouped(text, grouping)) thousands.add(other);
  }
  const neverThreeDecimals = amount && derivedFractionDigits(amount.decimalPlaces, amount.currency) < 3;
  const found = proven.size === 0 && neverThreeDecimals ? thousands : proven;
  if (found.size > 1) return null;
  const [decimal = numberConvention(locale).decimal] = found;
  return [locale, ...FORMATTING_LOCALES].find((entry) => numberConvention(entry).decimal === decimal) ?? null;
}

export function parseSpreadsheetCurrency(
  cell: SpreadsheetCell,
  locale: SpreadsheetLocale,
): { value: string; currency: string | null } | null {
  if (typeof cell === "number") {
    const value = numberToDecimal(cell);
    return value === null ? null : { value, currency: null };
  }
  if (typeof cell !== "string") return null;
  const { amount, currency } = splitCurrency(cell);
  const value = parseDecimalText(amount, locale);
  return value === null ? null : { value, currency };
}

export function parseSpreadsheetBoolean(cell: SpreadsheetCell): boolean | null {
  if (typeof cell === "boolean") return cell;
  if (typeof cell === "number") return cell === 1 ? true : cell === 0 ? false : null;
  if (typeof cell !== "string") return null;
  const word = matchOptionKey(cell);
  if (TRUE_WORDS.has(word)) return true;
  if (FALSE_WORDS.has(word)) return false;
  return null;
}

function fullYear(text: string): number | null {
  if (text.length === 4) return Number(text);
  if (text.length !== 2) return null;
  const short = Number(text);
  return short < 30 ? 2000 + short : 1900 + short;
}

export function defaultDateOrder(locale: SpreadsheetLocale): SpreadsheetDateOrder {
  const order = new Intl.DateTimeFormat(formattingTagFor(locale), {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date(Date.UTC(2026, 11, 31)))
    .flatMap((part) => (part.type === "day" || part.type === "month" || part.type === "year" ? [part.type[0]] : []))
    .join("");
  return order === "mdy" || order === "ymd" ? order : "dmy";
}

export function columnDateOrder(
  cells: readonly SpreadsheetCell[],
  locale: SpreadsheetLocale,
): SpreadsheetDateOrder | null {
  const proven = new Set<SpreadsheetDateOrder>();
  for (const cell of cells) {
    if (typeof cell !== "string") continue;
    for (const [, first, , second] of cell.matchAll(SPLIT_DATE_PATTERN)) {
      if (Number(first) > 12 && Number(second) <= 12) proven.add("dmy");
      if (Number(second) > 12 && Number(first) <= 12) proven.add("mdy");
    }
  }
  if (proven.size > 1) return null;
  const [order = defaultDateOrder(locale)] = proven;
  return order;
}

export function parseDateText(input: string, locale: SpreadsheetLocale, order?: SpreadsheetDateOrder): string | null {
  const text = input.trim();
  if (ISO_DATE_PATTERN.test(text)) return isCalendarDate(text) ? text : null;
  const match = DATE_PATTERN.exec(text);
  if (!match) return null;
  const [, first, , second, third] = match;
  const effective = first.length === 4 ? "ymd" : (order ?? defaultDateOrder(locale));
  if (effective === "ymd") {
    const year = fullYear(first);
    return year === null || third.length > 2 ? null : calendarDateOrNull(year, Number(second), Number(third));
  }
  if (first.length > 2) return null;
  const year = fullYear(third);
  if (year === null) return null;
  return effective === "dmy"
    ? calendarDateOrNull(year, Number(second), Number(first))
    : calendarDateOrNull(year, Number(first), Number(second));
}

function splitDateTime(text: string): { date: string; time: string | null } {
  const isoLike = /^(\d{4}-\d{2}-\d{2})[T\s](.+)$/.exec(text);
  if (isoLike) return { date: isoLike[1], time: isoLike[2].trim() };
  const separated = /^(\S+?),?\s+(.+)$/.exec(text);
  if (separated) return { date: separated[1], time: separated[2].trim() };
  return { date: text, time: null };
}

function wallClockInstant(date: string, hour: number, minute: number, second: number, timeZone: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const wall = new Date(Date.UTC(2000, month - 1, day, hour, minute, second));
  wall.setUTCFullYear(year);
  const guess = new Date(wall.getTime() - zonedOffsetMinutes(wall, timeZone) * MINUTE_MS);
  const clock = [hour, minute, second].map((part) => String(part).padStart(2, "0")).join(":");
  return `${date}T${clock}${offsetText(zonedOffsetMinutes(guess, timeZone))}`;
}

export function parseDateTimeText(
  input: string,
  locale: SpreadsheetLocale,
  timeZone: string,
  order?: SpreadsheetDateOrder,
): string | null {
  const text = input.trim();
  if (OFFSET_PATTERN.test(text) && /^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const normalized = text.replace(/([+-]\d{2})(\d{2})$/, "$1:$2").replace(/z$/, "Z");
    const parsed = z.iso.datetime({ offset: true }).safeParse(normalized);
    return parsed.success && !/\.\d{7}/.test(normalized) && !Number.isNaN(Date.parse(normalized)) ? normalized : null;
  }
  const { date: datePart, time } = splitDateTime(text);
  const date = parseDateText(datePart, locale, order);
  if (!date) return null;
  if (!time) return wallClockInstant(date, 0, 0, 0, timeZone);
  const clock = TIME_PATTERN.exec(time);
  if (!clock) return null;
  let hour = Number(clock[1]);
  const minute = Number(clock[2]);
  const second = Number(clock[3] ?? 0);
  const meridiem = clock[5]?.replace(/\./g, "").toLowerCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === "pm" ? 12 : 0);
  }
  if (hour > 23 || minute > 59 || second > 59) return null;
  return wallClockInstant(date, hour, minute, second, timeZone);
}

export function normalizeEmail(input: string): string | null {
  const text = input.trim().replace(/^mailto:/i, "");
  return z.email().safeParse(text).success ? text : null;
}

export function normalizeUrl(input: string): string | null {
  const text = input.trim();
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    ? text
    : /^(?:www\.)?[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.[\p{L}]{2,}(?:[/?#]\S*)?$/u.test(text)
      ? `https://${text}`
      : null;
  if (!candidate) return null;
  try {
    return ["http:", "https:"].includes(new URL(candidate).protocol) ? candidate : null;
  } catch {
    return null;
  }
}

const LIST_SEPARATORS = /[\n;,]/;
const LIST_PIECES = /([\n;,])/;

export function matchOptionKey(input: string): string {
  return input.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function matchOptionId(options: RecordField["options"], text: string): string | null {
  const key = matchOptionKey(text);
  const option =
    options.find((candidate) => candidate.label === text || candidate.id === text) ??
    options.find((candidate) => matchOptionKey(candidate.label) === key);
  return option?.id ?? null;
}

export function splitListValues(input: string, separators = LIST_SEPARATORS): string[] {
  return input
    .split(separators)
    .map((value) => value.trim())
    .filter(Boolean);
}

export function matchOptionIds(
  options: RecordField["options"],
  text: string,
): { ok: true; ids: string[] } | { ok: false; unknown: string } {
  const singles = splitListValues(text).map((piece) => matchOptionId(options, piece));
  if (singles.every((id) => id !== null)) return { ok: true, ids: [...new Set(singles)] };

  const pieces = text.split(LIST_PIECES);
  const keyOf = (parts: string[]) => parts.map(matchOptionKey).join(" ");
  const labels = options.map(({ id, label }) => ({ id, pieces: label.split(LIST_PIECES) }));
  const longest = Math.max(1, ...labels.map((label) => label.pieces.length));
  const idAt = (start: number, length: number) => {
    const part = pieces.slice(start, start + length);
    if (length === 1) return matchOptionId(options, part[0].trim());
    const exact = part.join("").trim();
    return (
      options.find((option) => option.label === exact) ?? labels.find((label) => keyOf(label.pieces) === keyOf(part))
    )?.id;
  };
  const ids = new Set<string>();
  for (let start = 0; start < pieces.length; ) {
    let length = Math.min(longest, pieces.length - start);
    while (length > 1 && !idAt(start, length)) length -= 2;
    const id = idAt(start, length);
    const piece = pieces[start].trim();
    if (id) ids.add(id);
    else if (piece) return { ok: false, unknown: piece };
    start += length + 1;
  }
  return { ok: true, ids: [...ids] };
}

function nameWordKey(word: string): string {
  return word.toLowerCase().replace(/\.$/, "");
}

function withoutTitles(words: string[]): { words: string[]; titled: boolean } {
  let start = 0;
  while (start < words.length - 1 && NAME_TITLES.has(nameWordKey(words[start]))) start += 1;
  return { words: words.slice(start), titled: start > 0 };
}

export function requiredNamePart(
  first: { required: boolean } | undefined,
  last: { required: boolean } | undefined,
): PersonNamePart | undefined {
  if (last?.required && !first?.required) return "last";
  if (first?.required && !last?.required) return "first";
  return undefined;
}

export function loneNameParts(
  columns: ReadonlyArray<{ column: string; fieldId: string; namePart?: PersonNamePart }>,
  fields: ReadonlyArray<{ id: string; required: boolean }>,
): Map<string, PersonNamePart | undefined> {
  const field = (column: string, part: PersonNamePart) => {
    const entry = columns.find((candidate) => candidate.column === column && candidate.namePart === part);
    return fields.find((candidate) => candidate.id === entry?.fieldId);
  };
  const parts = new Map<string, PersonNamePart | undefined>();
  for (const entry of columns) {
    if (entry.namePart)
      parts.set(entry.column, requiredNamePart(field(entry.column, "first"), field(entry.column, "last")));
  }
  return parts;
}

export function splitPersonName(input: string, lonePart?: PersonNamePart): PersonName {
  const segments = input
    .replace(/\s+/g, " ")
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean);
  let named = segments.length;
  while (named > 1 && segments[named - 1].split(" ").every((word) => NAME_SUFFIXES.has(nameWordKey(word)))) named -= 1;
  const suffixes = segments.slice(named);
  const withSuffixes = (last: string) => [last, ...suffixes].filter(Boolean).join(" ");
  if (named > 1) {
    return {
      first: withoutTitles(segments.slice(1, named).join(" ").split(" ")).words.join(" "),
      last: withSuffixes(segments[0]),
    };
  }
  const { words, titled } = withoutTitles((segments[0] ?? "").split(" ").filter(Boolean));
  while (words.length > 1 && NAME_SUFFIXES.has(nameWordKey(words[words.length - 1])))
    suffixes.unshift(words.pop() ?? "");
  if (words.length < 2) {
    const name = withSuffixes(words.join(" "));
    const part = lonePart ?? (titled || suffixes.length > 0 ? "last" : "first");
    return part === "last" ? { first: "", last: name } : { first: name, last: "" };
  }
  const particle = words.findIndex(
    (word, index) => index > 0 && index < words.length - 1 && NAME_PARTICLES.has(word.toLowerCase()),
  );
  const lastStart = particle > 0 ? particle : words.length - 1;
  return { first: words.slice(0, lastStart).join(" "), last: withSuffixes(words.slice(lastStart).join(" ")) };
}
