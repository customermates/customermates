import type { RecordFieldView, RecordModelView } from "@/features/records/record-model.schema";
import type { XlsxListWords } from "./xlsx-header-words";
import type { XlsxRow } from "./xlsx-workbook";

import { matchOptionKey } from "@/features/data-transfer/spreadsheet/spreadsheet-values";
import { isRecordFieldWritable } from "@/features/records/record-input-value";
import { recordChannelsEnabled, recordChannelsField } from "@/features/records/record-channels";
import { RecordRefSchema } from "@/features/records/record-model.schema";
import { RECORD_ADDRESS_PARTS, type RecordAddressPart } from "@/features/records/record-address-value";

import {
  ADDRESS_PART_WORDS,
  ASSIGNED_WORDS,
  CHANNEL_WORDS,
  COMPANY_WORDS,
  FIRST_NAME_WORDS,
  FULL_NAME_WORDS,
  isNameOf,
  isWordOf,
  LAST_NAME_WORDS,
  NAME_WORDS,
  PERSON_NAME_WORDS,
  RECORD_ID_WORDS,
  sameWord,
  synonymMatch,
  TITLE_WORDS,
  withoutQualifier,
  xlsxListWords,
} from "./xlsx-header-words";
import { xlsxCellText } from "./xlsx-workbook";

type XlsxNamePart = "first" | "last";

type XlsxTarget =
  | { kind: "skip" }
  | { kind: "recordId" }
  | { kind: "assignedTo" }
  | { kind: "field"; fieldId: string }
  | { kind: "rangePart"; fieldId: string; part: "start" | "end" }
  | { kind: "addressPart"; fieldId: string; part: RecordAddressPart }
  | { kind: "namePart"; fieldId: string; part: XlsxNamePart }
  | { kind: "nameParts"; firstFieldId: string; lastFieldId: string }
  | { kind: "relationship"; relationId: string; targetTypeId: string }
  | { kind: "channels" };

export type XlsxTargetOption = { key: string; label: string; target: XlsxTarget; list?: XlsxListWords };

export const XLSX_SKIP_KEY = "skip";

export const XLSX_CHANNELS_KEY = "channels";

export const XLSX_RECORD_ID_KEY = "recordId";

export type XlsxTargetLabels = {
  recordId: string;
  assignedTo: string;
  firstName: string;
  lastName: string;
  rangeStart: string;
  rangeEnd: string;
  addressParts: Readonly<Record<RecordAddressPart, string>>;
};

const NAME_PARTS: readonly XlsxNamePart[] = ["first", "last"];

export function normalizeXlsxHeader(header: string): string {
  return header
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function namePartColumn(words: string[], part: XlsxNamePart): number {
  const partWords = part === "first" ? FIRST_NAME_WORDS : LAST_NAME_WORDS;
  return words.findIndex((word) => isWordOf(partWords, word) && !isWordOf(NAME_WORDS, word));
}

function listWords(model: RecordModelView, typeId: string, ...labels: string[]): XlsxListWords {
  const type = model.types.find((candidate) => candidate.id === typeId);
  return xlsxListWords([type?.label ?? "", type?.pluralLabel ?? "", ...labels].map(normalizeXlsxHeader));
}

export function xlsxImportFields(model: RecordModelView, typeId: string): RecordFieldView[] {
  return model.fields
    .filter(
      (field) =>
        field.typeId === typeId && !field.archived && field.valueType !== "file" && isRecordFieldWritable(field),
    )
    .sort((left, right) => left.position - right.position);
}

function relationshipOptions(model: RecordModelView, typeId: string): XlsxTargetOption[] {
  const parent = model.types.find((type) => type.id === typeId)?.parentRelationshipId ?? null;
  const relations = model.relationships.filter(
    (relation) => !relation.archived && relation.id !== parent && relation.sourceTypeId === typeId,
  );
  const lists = new Map(
    relations
      .filter((relation) => relation.targetTypeId !== typeId)
      .map((relation) => [relation.id, listWords(model, relation.targetTypeId, relation.sourceLabel)]),
  );
  const belongsTo = relations.filter(
    (relation) =>
      relation.sourceCardinality === "one" &&
      lists.has(relation.id) &&
      !recordChannelsEnabled(model, relation.targetTypeId),
  );
  const [company] = belongsTo;
  if (
    recordChannelsEnabled(model, typeId) &&
    belongsTo.length === 1 &&
    [...lists.values()].every((list) => !list.related.length)
  )
    lists.set(company.id, { own: lists.get(company.id)?.own ?? [], related: COMPANY_WORDS });
  return relations.map((relation) => ({
    key: `relationship:${relation.id}`,
    label: relation.sourceLabel,
    target: { kind: "relationship", relationId: relation.id, targetTypeId: relation.targetTypeId },
    list: lists.get(relation.id),
  }));
}

export function xlsxTargetOptions(
  model: RecordModelView,
  typeId: string,
  labels: XlsxTargetLabels,
  headers: string[] = [],
): XlsxTargetOption[] {
  const writable = xlsxImportFields(model, typeId);
  const textFields = writable.filter((field) => field.valueType === "text" && !field.multiple);
  const namedField = (words: string[]) => textFields.find((field) => isWordOf(words, normalizeXlsxHeader(field.label)));
  const first = namedField(FIRST_NAME_WORDS);
  const last = namedField(LAST_NAME_WORDS);
  const nameParts: XlsxTargetOption[] =
    first && last && first.id !== last.id
      ? [
          {
            key: `nameParts:${first.id}:${last.id}`,
            label: `${first.label} + ${last.label}`,
            target: { kind: "nameParts", firstFieldId: first.id, lastFieldId: last.id },
          },
        ]
      : [];
  const channels = recordChannelsEnabled(model, typeId) ? recordChannelsField(model, typeId) : undefined;
  const primaryFieldId = model.types.find((type) => type.id === typeId)?.primaryFieldId;
  const nameField = textFields.find((field) => field.id === primaryFieldId);
  const words = headers.map(normalizeXlsxHeader);
  const joinsNames =
    nameParts.length === 0 && (channels !== undefined || NAME_PARTS.some((part) => namePartColumn(words, part) >= 0));
  const fields = writable.flatMap<XlsxTargetOption>((field) => [
    {
      key: `field:${field.id}`,
      label: field.label,
      target: { kind: "field", fieldId: field.id },
      ...(field.id === nameField?.id ? { list: listWords(model, typeId) } : {}),
    },
    ...(field.id === nameField?.id && joinsNames
      ? NAME_PARTS.map<XlsxTargetOption>((part) => ({
          key: `field:${field.id}:${part}`,
          label: `${field.label} (${part === "first" ? labels.firstName : labels.lastName})`,
          target: { kind: "namePart", fieldId: field.id, part },
        }))
      : []),
    ...(field.valueType === "dateRange" || field.valueType === "dateTimeRange"
      ? (["start", "end"] as const).map<XlsxTargetOption>((part) => ({
          key: `field:${field.id}:${part}`,
          label: `${field.label} (${part === "start" ? labels.rangeStart : labels.rangeEnd})`,
          target: { kind: "rangePart", fieldId: field.id, part },
        }))
      : []),
    ...(field.valueType === "address"
      ? RECORD_ADDRESS_PARTS.map<XlsxTargetOption>((part) => ({
          key: `field:${field.id}:${part}`,
          label: `${field.label} (${labels.addressParts[part]})`,
          target: { kind: "addressPart", fieldId: field.id, part },
        }))
      : []),
  ]);
  return [
    ...fields,
    ...(channels ? [{ key: XLSX_CHANNELS_KEY, label: channels.label, target: { kind: "channels" as const } }] : []),
    ...nameParts,
    ...relationshipOptions(model, typeId),
    { key: "assignedTo", label: labels.assignedTo, target: { kind: "assignedTo" } },
    { key: XLSX_RECORD_ID_KEY, label: labels.recordId, target: { kind: "recordId" } },
  ];
}

function listScore(header: string, { target, list }: XlsxTargetOption): number {
  if (!list) return 0;
  const namesList = isNameOf(list.own, header);
  const isRelated = isWordOf(list.related, header) || isNameOf(list.related, header);
  if (target.kind === "relationship") {
    if (namesList || isWordOf(list.own, header)) return 85;
    return isRelated ? 80 : 0;
  }
  if (namesList) return 95;
  if (isWordOf(NAME_WORDS, header) || isWordOf(FULL_NAME_WORDS, header)) return 90;
  if (isWordOf(list.own, header)) return 85;
  if (isRelated) return 80;
  return isWordOf(TITLE_WORDS, header) ? 70 : 0;
}

function matchScore(header: string, option: XlsxTargetOption): number {
  const label = normalizeXlsxHeader(option.label);
  if (option.target.kind === "channels")
    return (label && sameWord(label, header)) || isWordOf(CHANNEL_WORDS, header) ? 90 : 0;
  if (option.target.kind === "assignedTo" && isWordOf(ASSIGNED_WORDS, header)) return 95;
  if (option.target.kind === "nameParts") return isWordOf(PERSON_NAME_WORDS, header) ? 85 : 0;
  if (label && sameWord(label, header)) return 100;
  if (option.target.kind === "addressPart") return isWordOf(ADDRESS_PART_WORDS[option.target.part], header) ? 70 : 0;
  if (label && isWordOf(PERSON_NAME_WORDS, header) && isWordOf(PERSON_NAME_WORDS, label)) return 90;
  return Math.max(listScore(header, option), label && synonymMatch(header, label) ? 80 : 0);
}

function headerScore(header: string, option: XlsxTargetOption): number {
  const normalized = normalizeXlsxHeader(header);
  const base = normalizeXlsxHeader(header.replace(/\s*\([^()]*\)\s*$/, ""));
  const variants = new Set([base, withoutQualifier(base)].filter((variant) => variant && variant !== normalized));
  return Math.max(
    matchScore(normalized, option),
    ...[...variants].map((variant) => matchScore(variant, option) - 5),
    0,
  );
}

function cellTexts(rows: readonly XlsxRow[], column: number): string[] {
  return rows.map((row) => matchOptionKey(xlsxCellText(row.cells[column] ?? null)));
}

function holdsNames(rows: readonly XlsxRow[], column: number): boolean {
  const filled = cellTexts(rows, column).filter(Boolean);
  const names = filled.filter((text) => /\p{L}/u.test(text) && !text.includes("@"));
  return names.length * 2 >= filled.length;
}

function repeatsNames(rows: readonly XlsxRow[], column: number, parts: number[]): boolean {
  const names = cellTexts(rows, column);
  const partTexts = parts.map((part) => cellTexts(rows, part));
  const compared = names.flatMap((name, row) => {
    const texts = partTexts.map((column) => column[row]).filter(Boolean);
    return name && texts.length ? [texts.every((text) => name.includes(text))] : [];
  });
  return compared.filter(Boolean).length * 2 > compared.length;
}

function personNameColumns(
  headers: string[],
  options: XlsxTargetOption[],
  rows: readonly XlsxRow[],
  people: boolean,
): Map<number, string> {
  const [firstHalf, lastHalf] = NAME_PARTS.map((part) =>
    options.find(({ target }) => target.kind === "namePart" && target.part === part),
  );
  const whole = options.find(({ target, list }) => target.kind === "field" && list);
  if (!firstHalf || !lastHalf || !whole) return new Map();
  const words = headers.map(normalizeXlsxHeader);
  const name = words.findIndex((word) => isWordOf(NAME_WORDS, word));
  const [first, last] = NAME_PARTS.map((part) => namePartColumn(words, part));
  const parts = [first, last].filter((column) => column >= 0);
  const named = headers.some(
    (header, column) => !isWordOf(NAME_WORDS, words[column]) && headerScore(header, whole) >= (people ? 95 : 80),
  );
  if (!parts.length || named || words.some((word) => isWordOf(FULL_NAME_WORDS, word))) return new Map();
  if (name >= 0 && repeatsNames(rows, name, parts)) return new Map();
  const halves: Array<[number, string]> = [
    [first >= 0 ? first : name, firstHalf.key],
    [last >= 0 ? last : name, lastHalf.key],
  ];
  return new Map(halves.filter(([column]) => column >= 0));
}

export function joinXlsxNameColumns(
  headers: string[],
  options: XlsxTargetOption[],
  rows: readonly XlsxRow[],
  mapping: string[],
): string[] {
  const whole = options.find(({ target, list }) => target.kind === "field" && list);
  const nameHeaders = headers.map((header, column) => (whole && mapping[column] === whole.key ? header : ""));
  const halves = personNameColumns(nameHeaders, options, rows, true);
  return halves.size === 2 ? mapping.map((key, column) => halves.get(column) ?? key) : mapping;
}

export function xlsxRecordIdColumn(headers: string[], rows: readonly XlsxRow[]): number {
  const words = headers.map(normalizeXlsxHeader);
  const holdsRecordIds = (column: number) =>
    rows.some((row) => RecordRefSchema.shape.recordId.safeParse(xlsxCellText(row.cells[column] ?? null)).success);
  const columnNamed = (names: readonly string[]) =>
    words.findIndex((word, column) => names.includes(word) && holdsRecordIds(column));
  const column = columnNamed(RECORD_ID_WORDS);
  return column >= 0 ? column : columnNamed(["id"]);
}

export function autoMapXlsxColumns(
  headers: string[],
  options: XlsxTargetOption[],
  rows: readonly XlsxRow[] = [],
): string[] {
  const taken = new Set<string>();
  const result = headers.map(() => XLSX_SKIP_KEY);
  const assign = (index: number, key: string) => {
    if (key !== XLSX_CHANNELS_KEY) for (const target of writtenTargets(key)) taken.add(target);
    result[index] = key;
  };
  const people = options.some((option) => option.target.kind === "channels");
  const names = personNameColumns(headers, options, rows, people);
  for (const [index, key] of names) assign(index, key);
  const recordIdColumn = xlsxRecordIdColumn(headers, rows);
  const scoreOf = (index: number, option: XlsxTargetOption) => {
    if (option.target.kind === "recordId") return index === recordIdColumn ? 100 : 0;
    return headerScore(headers[index], option);
  };
  const candidates = headers.map((header, index) =>
    names.has(index) || !normalizeXlsxHeader(header)
      ? []
      : options
          .map((option) => ({ option, score: scoreOf(index, option) }))
          .filter(({ option, score }) => {
            const listName = option.target.kind === "field" && option.list;
            return score > 0 && (!listName || !people || holdsNames(rows, index));
          })
          .sort((left, right) => right.score - left.score),
  );
  const order = candidates
    .map((list, index) => ({ index, best: list[0]?.score ?? 0 }))
    .sort((left, right) => right.best - left.best || left.index - right.index);
  for (const { index } of order) {
    const list = candidates[index].filter(
      (candidate) => !writtenTargets(candidate.option.key).some((key) => taken.has(key)),
    );
    const best = list[0];
    if (!best) continue;
    if (list.filter((candidate) => candidate.score === best.score).length > 1) continue;
    assign(index, best.option.key);
  }
  return result;
}

function writtenTargets(key: string): string[] {
  const [kind, fieldId, part] = key.split(":");
  if (kind === "nameParts" && fieldId && part) return [`field:${fieldId}`, `field:${part}`];
  return kind === "field" && !part ? [key, ...NAME_PARTS.map((name) => `${key}:${name}`)] : [key];
}

export function xlsxTargetColumn(mapping: string[], key: string): number {
  const column = mapping.indexOf(key);
  return column >= 0 ? column : mapping.findIndex((target) => NAME_PARTS.some((part) => target === `${key}:${part}`));
}

export function duplicateXlsxTargets(mapping: string[]): string[] {
  const keys = mapping.filter((key) => key !== XLSX_SKIP_KEY && key !== XLSX_CHANNELS_KEY);
  const counts = new Map<string, number>();
  for (const target of keys.flatMap(writtenTargets)) counts.set(target, (counts.get(target) ?? 0) + 1);
  return [...new Set(keys.filter((key) => writtenTargets(key).some((target) => (counts.get(target) ?? 0) > 1)))];
}
