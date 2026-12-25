import type {
  CalculatedValue,
  RecordDto,
  RecordFieldView,
  RecordModelView,
  RecordRef,
  RecordRelationshipSummary,
  RecordScalar,
} from "@/features/records/record-model.schema";
import type {
  ImportRecordsInput,
  ImportRecordsResult,
  RecordExportLink,
} from "@/features/data-transfer/record-transfer.schema";
import type { RecordIdentity, RecordIdentityInput } from "@/features/records/record-identity.schema";
import type { RecordWriteWarning } from "@/features/records/record-query.schema";
import type { SpreadsheetLocale } from "@/features/data-transfer/spreadsheet/spreadsheet.schema";
import type { XlsxTargetOption } from "./xlsx-mapping";
import type { XlsxIssueCode, XlsxMember, XlsxNotation, XlsxRecordIndex } from "./xlsx-values";
import type { XlsxRow } from "./xlsx-workbook";

import { RECORD_IMPORT_LIMIT, RECORD_IMPORT_LINK_LIMIT } from "@/features/data-transfer/record-transfer.schema";
import { channelClass } from "@/features/records/record-identity-provider";
import {
  addressDisplayText,
  cleanAddressPart,
  unverifiedAddressScalar,
  type RecordAddressPart,
} from "@/features/records/record-address-value";
import { REGISTERED_LOCALES } from "@/i18n/locale-registry";
import {
  matchOptionKey,
  requiredNamePart,
  splitPersonName,
} from "@/features/data-transfer/spreadsheet/spreadsheet-values";

import {
  xlsxImportFields,
  xlsxTargetColumn,
  XLSX_CHANNELS_KEY,
  XLSX_RECORD_ID_KEY,
  XLSX_SKIP_KEY,
} from "./xlsx-mapping";
import { repeatsStoredTime, xlsxTimeZones } from "./xlsx-time-zone";
import {
  parseRecordAddressPart,
  parseXlsxChannelsCell,
  parseXlsxFieldCell,
  parseXlsxMembersCell,
  parseXlsxRangePart,
  parseXlsxRecordId,
  parseXlsxRelationshipCell,
  xlsxColumnNotation,
} from "./xlsx-values";
import { xlsxCellText } from "./xlsx-workbook";

export type XlsxImportMode = "create" | "update";

export type XlsxIssue = {
  sheetRow: number;
  column: string | null;
  columnIndex?: number;
  code: XlsxIssueCode;
  value?: string;
  reason?: string;
  country?: string;
};

export type XlsxNote = XlsxIssue & { newRecordTypeId?: string };

export type XlsxLookups = {
  members: XlsxMember[] | null;
  relations: Map<string, XlsxRecordIndex | null>;
};

export type XlsxExisting = { records: RecordDto[]; complete?: boolean };

export type XlsxPlannedRow = {
  sheetRow: number;
  record: ImportRecordsInput["document"]["records"][number] | null;
  links: RecordExportLink[];
  issues: XlsxIssue[];
  notes: XlsxNote[];
  skipped: XlsxIssueCode | null;
};

export type XlsxPlanInput = {
  model: RecordModelView;
  typeId: string;
  headers: string[];
  rows: XlsxRow[];
  mapping: string[];
  options: XlsxTargetOption[];
  lookups: XlsxLookups;
  locale: SpreadsheetLocale;
  timeZone: string;
  region?: string | null;
};

type XlsxColumns = Pick<XlsxPlanInput, "model" | "typeId" | "mapping" | "options">;

type XlsxRowFailure = { sheetRow: number; reasons: string[] };

export type XlsxImportSummary = {
  created: number;
  updated: number;
  skipped: number;
  failed: XlsxRowFailure[];
  warned: XlsxRowFailure[];
  stopped?: string;
};

export type XlsxImportPort = (
  input: ImportRecordsInput,
) => Promise<{ ok: true; data: ImportRecordsResult } | { ok: false; message: string; fatal: boolean }>;

type ParsedLink = { relationId: string; targets: RecordRef[]; notes: XlsxNote[]; ifLinked: XlsxNote | null };

export type ParsedRow = {
  sheetRow: number;
  values: Map<string, RecordScalar | null>;
  links: ParsedLink[];
  assignedUserIds: string[] | null;
  recordId: string | null;
  identities: RecordIdentityInput[];
  channelTexts: Map<number, string>;
  phonesWithoutCountry: number;
  halfNames: Set<string>;
  issues: XlsxIssue[];
  notes: XlsxNote[];
};

const MISSING: CalculatedValue = { state: "missing" };

function valueResult(value: RecordScalar | null): CalculatedValue {
  return value ? { state: "value", value } : MISSING;
}

function repeatsStoredAddress(value: RecordScalar, stored: CalculatedValue): boolean {
  if (value.kind !== "address" || stored.state !== "value" || stored.value.kind !== "address") return false;
  const address = stored.value.value;
  return [address.formatted, ...REGISTERED_LOCALES.map((locale) => addressDisplayText(address, locale))].some(
    (text) => cleanAddressPart(text, 500) === value.value.formatted,
  );
}

const identityKey = (identity: Pick<RecordIdentityInput, "provider" | "value">) =>
  `${channelClass(identity.provider)}:${identity.value}`;

function withIdentities(
  existing: RecordIdentity[],
  added: RecordIdentityInput[],
  newId: () => string,
  now: string,
): RecordIdentity[] {
  const known = new Set(existing.map(identityKey));
  return [
    ...existing,
    ...added
      .filter((identity) => !known.has(identityKey(identity)))
      .map((identity) => ({
        id: newId(),
        provider: identity.provider,
        value: identity.value,
        channelClass: channelClass(identity.provider),
        messagingId: null,
        displayName: null,
        profileUrl: null,
        createdAt: now,
        updatedAt: now,
      })),
  ];
}

function fieldColumns(input: XlsxColumns): Map<string, number[]> {
  const options = new Map(input.options.map((option) => [option.key, option.target]));
  const columns = new Map<string, number[]>();
  input.mapping.forEach((key, column) => {
    const target = options.get(key);
    if (!target) return;
    const names = target.kind === "nameParts" ? [target.firstFieldId, target.lastFieldId] : [];
    for (const fieldId of "fieldId" in target ? [target.fieldId] : names)
      columns.set(fieldId, [...(columns.get(fieldId) ?? []), column]);
  });
  return columns;
}

function fieldNotations(input: XlsxPlanInput): (field: RecordFieldView, key: string) => XlsxNotation {
  const columns = fieldColumns(input);
  const timeZones = xlsxTimeZones(input);
  const notations = new Map<string, XlsxNotation>();
  return (field, key) => {
    const known = notations.get(`${key}:${field.id}`);
    if (known) return known;
    const cells = (columns.get(field.id) ?? []).flatMap((column) => input.rows.map((row) => row.cells[column] ?? null));
    const timeZone = timeZones.get(key) ?? input.timeZone;
    const notation = { ...xlsxColumnNotation(cells, field, input.locale), timeZone };
    notations.set(`${key}:${field.id}`, notation);
    return notation;
  };
}

export function parseXlsxRows(input: XlsxPlanInput): ParsedRow[] {
  const options = new Map(input.options.map((option) => [option.key, option]));
  const fields = new Map(input.model.fields.map((field) => [field.id, field]));
  const relations = new Map(input.model.relationships.map((relation) => [relation.id, relation]));
  const notationOf = fieldNotations(input);
  return input.rows.map((row) => {
    const parsed: ParsedRow = {
      sheetRow: row.sheetRow,
      values: new Map(),
      links: [],
      assignedUserIds: null,
      recordId: null,
      identities: [],
      channelTexts: new Map(),
      phonesWithoutCountry: 0,
      halfNames: new Set(),
      issues: [],
      notes: [],
    };
    const ranges = new Map<string, { start: string | null; end: string | null }>();
    const addresses = new Map<string, Partial<Record<RecordAddressPart, string | null>>>();
    const names = new Map<string, { first: string; last: string }>();
    input.mapping.forEach((key, column) => {
      if (key === XLSX_SKIP_KEY) return;
      const target = options.get(key)?.target;
      if (!target) return;
      const cell = row.cells[column] ?? null;
      const cellIssue = (code: XlsxIssueCode, value?: string): XlsxIssue => ({
        sheetRow: row.sheetRow,
        column: input.headers[column] ?? null,
        columnIndex: column,
        code,
        ...(value === undefined ? {} : { value }),
      });
      const report = (code: XlsxIssueCode, value?: string) => parsed.issues.push(cellIssue(code, value));
      if (target.kind === "field") {
        const field = fields.get(target.fieldId);
        if (!field) return;
        const result = parseXlsxFieldCell(cell, field, input.lookups.members, notationOf(field, key));
        if (result.ok) parsed.values.set(field.id, result.value);
        else report(result.code, result.value);
      } else if (target.kind === "rangePart") {
        const field = fields.get(target.fieldId);
        if (!field) return;
        const result = parseXlsxRangePart(cell, field, notationOf(field, key));
        if (!result.ok) {
          report(result.code, result.value);
          return;
        }
        const current = ranges.get(field.id) ?? { start: null, end: null };
        ranges.set(field.id, { ...current, [target.part]: result.value });
      } else if (target.kind === "addressPart") {
        const result = parseRecordAddressPart(cell, target.part);
        if (!result.ok) {
          report(result.code, result.value);
          return;
        }
        addresses.set(target.fieldId, { ...addresses.get(target.fieldId), [target.part]: result.value });
      } else if (target.kind === "namePart") {
        const current = names.get(target.fieldId) ?? { first: "", last: "" };
        names.set(target.fieldId, { ...current, [target.part]: xlsxCellText(cell) });
      } else if (target.kind === "nameParts") {
        const name = splitPersonName(
          xlsxCellText(cell),
          requiredNamePart(fields.get(target.firstFieldId), fields.get(target.lastFieldId)),
        );
        for (const [fieldId, part] of [
          [target.firstFieldId, name.first],
          [target.lastFieldId, name.last],
        ] as const) {
          const field = fields.get(fieldId);
          if (!field) continue;
          const result = parseXlsxFieldCell(part || null, field, input.lookups.members, notationOf(field, key));
          if (result.ok) parsed.values.set(field.id, result.value);
          else report(result.code, result.value);
        }
      } else if (target.kind === "relationship") {
        const relation = relations.get(target.relationId);
        const result = parseXlsxRelationshipCell(
          cell,
          input.lookups.relations.get(target.relationId) ?? null,
          relation?.sourceCardinality === "one",
        );
        if (!result.ok) {
          report(result.code, result.value);
          return;
        }
        const { targets, leftOut } = result.value;
        const notes = leftOut.map(({ newName, ...link }) => ({
          ...cellIssue(link.code),
          ...link,
          ...(newName && relation?.targetCardinality === "many" ? { newRecordTypeId: target.targetTypeId } : {}),
        }));
        const ifLinked = relation?.sourceCardinality === "one" ? cellIssue("alreadyLinked", xlsxCellText(cell)) : null;
        if (targets.length || notes.length)
          parsed.links.push({ relationId: target.relationId, targets, notes, ifLinked });
      } else if (target.kind === "assignedTo") {
        const result = parseXlsxMembersCell(cell, input.lookups.members);
        if (result.ok) parsed.assignedUserIds = result.value.length ? result.value : null;
        else report(result.code, result.value);
      } else if (target.kind === "recordId") {
        const result = parseXlsxRecordId(cell);
        if (result.ok) parsed.recordId = result.value;
        else report(result.code, result.value);
      } else if (target.kind === "channels") {
        const result = parseXlsxChannelsCell(cell, input.region ?? null);
        if (!result.ok) {
          report(result.code, result.value);
          return;
        }
        const { identities, shown, leftOut, phonesWithoutCountry } = result.value;
        const known = new Set(parsed.identities.map(identityKey));
        parsed.identities.push(...identities.filter((identity) => !known.has(identityKey(identity))));
        parsed.channelTexts.set(column, shown);
        parsed.phonesWithoutCountry += phonesWithoutCountry;
        parsed.notes.push(...leftOut.map((phone) => ({ ...cellIssue("invalidPhone"), ...phone })));
      }
    });
    for (const [fieldId, range] of ranges) {
      if (!parsed.values.has(fieldId))
        parsed.values.set(fieldId, range.start || range.end ? { kind: "range", ...range } : null);
    }
    for (const [fieldId, address] of addresses) parsed.values.set(fieldId, unverifiedAddressScalar(address));
    for (const [fieldId, { first, last }] of names) {
      if (parsed.values.has(fieldId)) continue;
      const value = [first, last].filter(Boolean).join(" ");
      parsed.values.set(fieldId, value ? { kind: "text", value } : null);
      if (!first || !last) parsed.halfNames.add(fieldId);
    }
    return parsed;
  });
}

function xlsxMatchKey(value: RecordScalar | null | undefined): string | null {
  if (!value) return null;
  switch (value.kind) {
    case "text":
    case "select":
    case "member":
    case "date":
    case "dateTime":
      return matchOptionKey(value.value) || null;
    case "decimal":
      return value.value;
    case "boolean":
      return String(value.value);
    default:
      return null;
  }
}

type XlsxNameFields = { nameFieldId: string; partFieldIds: string[] };

function separateNameFields(input: XlsxColumns): XlsxNameFields | null {
  const nameFieldId = input.model.types.find((type) => type.id === input.typeId)?.primaryFieldId;
  const target = input.options.find((option) => option.target.kind === "nameParts")?.target;
  if (!nameFieldId || target?.kind !== "nameParts") return null;
  const partFieldIds = [target.firstFieldId, target.lastFieldId];
  return partFieldIds.includes(nameFieldId) ? null : { nameFieldId, partFieldIds };
}

function joinedName(row: ParsedRow, partFieldIds: string[]): RecordScalar | null {
  const value = partFieldIds
    .flatMap((fieldId) => {
      const part = row.values.get(fieldId);
      return part?.kind === "text" ? [part.value] : [];
    })
    .join(" ");
  return value ? { kind: "text", value } : null;
}

function newRecordValue(row: ParsedRow, field: RecordFieldView, names: XlsxNameFields | null): RecordScalar | null {
  return (
    row.values.get(field.id) ??
    (field.behavior.kind === "input" ? field.behavior.defaultValue : null) ??
    (field.id === names?.nameFieldId ? joinedName(row, names.partFieldIds) : null)
  );
}

function requiredColumns(input: XlsxColumns): Array<{ field: RecordFieldView; columns: number[] }> {
  const columns = fieldColumns(input);
  const names = separateNameFields(input);
  return input.model.fields
    .filter(
      (field) =>
        field.typeId === input.typeId &&
        !field.archived &&
        field.required &&
        field.behavior.kind === "input" &&
        !field.behavior.defaultValue,
    )
    .sort((left, right) => left.position - right.position)
    .map((field) => ({
      field,
      columns: [field.id, ...(field.id === names?.nameFieldId ? names.partFieldIds : [])].flatMap(
        (fieldId) => columns.get(fieldId) ?? [],
      ),
    }));
}

export function xlsxMissingFields(input: XlsxColumns): RecordFieldView[] {
  return requiredColumns(input).flatMap(({ field, columns }) => (columns.length ? [] : [field]));
}

export function xlsxRequiredIssues(input: XlsxPlanInput): (row: ParsedRow) => XlsxIssue[] {
  const required = requiredColumns(input);
  const names = separateNameFields(input);
  return (row) =>
    required
      .filter(({ field }) => !newRecordValue(row, field, names))
      .map(({ field, columns: [columnIndex] }) => ({
        sheetRow: row.sheetRow,
        column: columnIndex === undefined ? null : input.headers[columnIndex],
        ...(columnIndex === undefined ? {} : { columnIndex }),
        code: "required",
        value: field.label,
      }));
}

function scalarOf(result: CalculatedValue | undefined): RecordScalar | null {
  return result?.state === "value" ? result.value : null;
}

export function xlsxRowNotes(row: ParsedRow, links = row.links): XlsxNote[] {
  return [...row.notes, ...links.flatMap(({ notes }) => notes)];
}

function linksOf(links: ParsedLink[], ref: RecordRef): RecordExportLink[] {
  return links.flatMap(({ relationId, targets }) => targets.map((target) => ({ relationId, source: ref, target })));
}

function withoutReplacedLinks(links: ParsedLink[], stored: RecordRelationshipSummary[]): ParsedLink[] {
  return links.map((link) => {
    const linked = stored.find(
      ({ relationId, direction }) => relationId === link.relationId && direction === "outgoing",
    )?.records;
    const repeated = link.targets.some(({ recordId }) => linked?.some(({ ref }) => ref.recordId === recordId));
    return link.ifLinked && linked?.length && !repeated ? { ...link, targets: [], notes: [link.ifLinked] } : link;
  });
}

export function planXlsxImport(
  input: XlsxPlanInput,
  mode: XlsxImportMode,
  matchKey: string | null,
  existing: XlsxExisting | null,
  newId: () => string,
  now: string,
): XlsxPlannedRow[] {
  const parsed = parseXlsxRows(input);
  const fields = xlsxImportFields(input.model, input.typeId);
  const nameFields = separateNameFields(input);
  const missingValues = xlsxRequiredIssues(input);
  const timeZones = xlsxTimeZones(input);
  const savedFieldIds = new Set(
    input.model.fields.filter((field) => field.behavior.kind === "snapshot").map((field) => field.id),
  );
  const isEmptySavedValue = ({ fieldId, result }: RecordDto["fields"][number]) =>
    result.state === "missing" && savedFieldIds.has(fieldId);
  const matchFieldId = matchKey?.startsWith("field:") ? matchKey.slice("field:".length) : null;
  const matchColumn = matchKey ? xlsxTargetColumn(input.mapping, matchKey) : -1;
  const matchHeader = matchColumn >= 0 ? input.headers[matchColumn] : null;
  const byId = new Map((existing?.records ?? []).map((record) => [record.ref.recordId, record]));
  const byKey = new Map<string, RecordDto[]>();
  if (matchFieldId) {
    for (const record of existing?.records ?? []) {
      const key = xlsxMatchKey(scalarOf(record.fields.find((field) => field.fieldId === matchFieldId)?.result));
      if (key) byKey.set(key, [...(byKey.get(key) ?? []), record]);
    }
  }
  const claimed = new Set<string>();
  return parsed.map((row, index) => {
    const failed = (issues: XlsxIssue[]): XlsxPlannedRow => ({
      sheetRow: row.sheetRow,
      record: null,
      links: [],
      issues,
      notes: [],
      skipped: null,
    });
    const planned = (record: RecordDto, links: ParsedLink[]): XlsxPlannedRow => ({
      sheetRow: row.sheetRow,
      record,
      links: linksOf(links, record.ref),
      issues: [],
      notes: xlsxRowNotes(row, links),
      skipped: null,
    });
    const rowIssue = (code: XlsxIssueCode, column: string | null): XlsxIssue => ({
      sheetRow: row.sheetRow,
      column,
      code,
    });
    if (row.issues.length) return failed(row.issues);
    if (mode === "create") {
      const missing = missingValues(row);
      if (missing.length) return failed(missing);
      const ref = { typeId: input.typeId, recordId: newId() };
      const record: RecordDto = {
        ref,
        version: 1,
        schemaRevision: input.model.revision,
        createdAt: now,
        updatedAt: now,
        fields: fields
          .map((field) => ({ fieldId: field.id, result: valueResult(newRecordValue(row, field, nameFields)) }))
          .filter((value) => !isEmptySavedValue(value)),
        assignedUserIds: row.assignedUserIds ?? [],
        assignedUsers: [],
        memberUsers: [],
        relationships: [],
        ...(row.identities.length ? { identities: withIdentities([], row.identities, newId, now) } : {}),
      };
      return planned(record, row.links);
    }
    let match: RecordDto | undefined;
    if (matchKey === XLSX_RECORD_ID_KEY) {
      if (!row.recordId) return failed([rowIssue("missingMatchValue", matchHeader)]);
      match = byId.get(row.recordId);
    } else if (matchFieldId) {
      const key = xlsxMatchKey(row.values.get(matchFieldId));
      if (!key) return failed([rowIssue("missingMatchValue", matchHeader)]);
      const candidates = byKey.get(key) ?? [];
      if (candidates.length > 1) return failed([rowIssue("ambiguousMatch", matchHeader)]);
      match = candidates[0];
    }
    if (!match && existing?.complete === false) {
      const value = xlsxCellText(input.rows[index].cells[matchColumn] ?? null);
      return failed([{ ...rowIssue("lookupUnavailable", matchHeader), value }]);
    }
    if (!match) return { ...failed([]), skipped: "noMatch" };
    if (claimed.has(match.ref.recordId)) return failed([rowIssue("duplicateMatch", matchHeader)]);
    claimed.add(match.ref.recordId);
    if (match.fields.some((field) => field.result.state === "restricted"))
      return failed([rowIssue("restricted", null)]);
    if (row.identities.length && !match.identities) {
      const channels = input.headers[input.mapping.indexOf(XLSX_CHANNELS_KEY)] ?? "";
      return failed([{ ...rowIssue("lookupUnavailable", channels), value: channels }]);
    }
    const record: RecordDto = {
      ...match,
      fields: match.fields
        .map((field) => {
          const value = row.values.get(field.fieldId);
          return value &&
            !row.halfNames.has(field.fieldId) &&
            !repeatsStoredAddress(value, field.result) &&
            !repeatsStoredTime(value, field, timeZones)
            ? { fieldId: field.fieldId, result: valueResult(value) }
            : field;
        })
        .filter((value) => !isEmptySavedValue(value)),
      assignedUserIds: row.assignedUserIds ?? match.assignedUserIds,
      relationships: [],
      ...(row.identities.length
        ? { identities: withIdentities(match.identities ?? [], row.identities, newId, now) }
        : {}),
    };
    return planned(record, withoutReplacedLinks(row.links, match.relationships));
  });
}

export function xlsxImportBatches(rows: XlsxPlannedRow[]): XlsxPlannedRow[][] {
  const batches: XlsxPlannedRow[][] = [];
  let current: XlsxPlannedRow[] = [];
  let links = 0;
  for (const row of rows) {
    if (!row.record) continue;
    if (current.length >= RECORD_IMPORT_LIMIT || links + row.links.length > RECORD_IMPORT_LINK_LIMIT) {
      batches.push(current);
      current = [];
      links = 0;
    }
    current.push(row);
    links += row.links.length;
  }
  if (current.length) batches.push(current);
  return batches;
}

function documentOf(
  rows: XlsxPlannedRow[],
  typeId: string,
  schemaRevision: number,
  now: string,
): ImportRecordsInput["document"] {
  return {
    format: "customermates-records",
    version: 1,
    typeId,
    schemaRevision,
    exportedAt: now,
    records: rows.flatMap((row) => (row.record ? [row.record] : [])),
    links: rows.flatMap((row) => row.links),
  };
}

export async function runXlsxImport(options: {
  rows: XlsxPlannedRow[];
  mode: XlsxImportMode;
  typeId: string;
  schemaRevision: number;
  sessionKey: string;
  now: string;
  importRecords: XlsxImportPort;
  describeIssue: (issue: XlsxIssue) => string;
  describeWarning?: (warning: RecordWriteWarning) => string;
  onProgress?: (processed: number, total: number) => void;
  stopped?: string;
}): Promise<XlsxImportSummary> {
  const summary: XlsxImportSummary = { created: 0, updated: 0, skipped: 0, failed: [], warned: [] };
  const warned = new Map<number, string[]>();
  const warn = (sheetRow: number, reason: string) => warned.set(sheetRow, [...(warned.get(sheetRow) ?? []), reason]);
  for (const row of options.rows) {
    if (row.skipped) summary.skipped += 1;
    else if (!row.record)
      summary.failed.push({ sheetRow: row.sheetRow, reasons: row.issues.map(options.describeIssue) });
  }
  const batches = xlsxImportBatches(options.rows);
  const total = batches.reduce((sum, batch) => sum + batch.length, 0);
  let processed = 0;
  let fatal = options.stopped ?? null;
  let systemic = false;
  const apply = async (rows: XlsxPlannedRow[], key: string) => {
    const result = await options.importRecords({
      document: documentOf(rows, options.typeId, options.schemaRevision, options.now),
      mode: options.mode,
      idempotencyKey: key,
    });
    if (result.ok) {
      summary.created += result.data.created;
      summary.updated += result.data.updated;
      summary.skipped += options.mode === "update" ? rows.length - result.data.updated : 0;
      for (const row of rows) for (const note of row.notes) warn(row.sheetRow, options.describeIssue(note));
      const sheetRows = new Map(rows.flatMap((row) => (row.record ? [[row.record.ref.recordId, row.sheetRow]] : [])));
      for (const warning of result.data.warnings ?? []) {
        for (const recordId of warning.recordIds) {
          const sheetRow = sheetRows.get(recordId);
          if (sheetRow !== undefined) warn(sheetRow, options.describeWarning?.(warning) ?? warning.message);
        }
      }
    }
    return result;
  };
  for (const [index, batch] of batches.entries()) {
    if (fatal) {
      for (const row of batch) summary.failed.push({ sheetRow: row.sheetRow, reasons: [fatal] });
      processed += batch.length;
      options.onProgress?.(processed, total);
      continue;
    }
    const result = await apply(batch, `${options.sessionKey}:${index}`);
    if (result.ok) systemic = false;
    else {
      if (result.fatal || systemic || batch.length === 1) {
        if (result.fatal) fatal = result.message;
        for (const row of batch) summary.failed.push({ sheetRow: row.sheetRow, reasons: [result.message] });
      } else {
        const messages = new Set<string>();
        let succeeded = false;
        for (const [position, row] of batch.entries()) {
          if (fatal) {
            summary.failed.push({ sheetRow: row.sheetRow, reasons: [fatal] });
            continue;
          }
          const single = await apply([row], `${options.sessionKey}:${index}:${position}`);
          if (single.ok) {
            succeeded = true;
            continue;
          }
          if (single.fatal) fatal = single.message;
          messages.add(single.message);
          summary.failed.push({ sheetRow: row.sheetRow, reasons: [single.message] });
        }
        if (!succeeded && messages.size === 1) systemic = true;
      }
    }
    processed += batch.length;
    options.onProgress?.(processed, total);
  }
  summary.failed.sort((left, right) => left.sheetRow - right.sheetRow);
  summary.warned = [...warned.entries()]
    .sort(([left], [right]) => left - right)
    .map(([sheetRow, reasons]) => ({ sheetRow, reasons }));
  return fatal === null ? summary : { ...summary, stopped: fatal };
}
