import type { RecordDto, RecordModelView, RecordScalar } from "@/features/records/record-model.schema";
import type { XlsxTargetOption } from "./xlsx-mapping";
import type { XlsxRow } from "./xlsx-workbook";

import { isIanaTimeZone } from "@/core/utils/time-zone";
import { zonedDate, zonedInstant, zonedParts } from "@/features/record-calendar/zoned-time";

import { normalizeXlsxHeader, xlsxRecordIdColumn } from "./xlsx-mapping";
import { xlsxCellText } from "./xlsx-workbook";

const WRITTEN_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

function isRecordWorkbook(headers: string[], rows: readonly XlsxRow[]): boolean {
  const recordId = xlsxRecordIdColumn(headers, rows);
  const createdAt = recordId - 2;
  return (
    createdAt >= 0 &&
    rows.every(
      ({ cells }) =>
        !cells[recordId] || cells.slice(createdAt, recordId).every((cell) => WRITTEN_TIME.test(xlsxCellText(cell))),
    )
  );
}

function headerTimeZone(header: string, label: string, exported: boolean): string | null {
  const zone = /\(([^()]+)\)\s*$/.exec(header)?.[1].trim() ?? "";
  if (!isIanaTimeZone(zone) || normalizeXlsxHeader(header) === normalizeXlsxHeader(label)) return null;
  return exported || /\/|^(?:UTC|GMT)$/.test(zone) ? zone : null;
}

export function xlsxTimeZones(input: {
  model: Pick<RecordModelView, "fields">;
  headers: string[];
  rows: XlsxRow[];
  mapping: string[];
  options: XlsxTargetOption[];
  timeZone: string;
}): Map<string, string> {
  const timeFields = new Set(
    input.model.fields
      .filter((field) => field.valueType === "dateTime" || field.valueType === "dateTimeRange")
      .map((field) => field.id),
  );
  const labels = new Map(
    input.options.flatMap(({ key, label, target }) =>
      (target.kind === "field" || target.kind === "rangePart") && timeFields.has(target.fieldId) ? [[key, label]] : [],
    ),
  );
  const exported = isRecordWorkbook(input.headers, input.rows);
  const timeZones = new Map<string, string>();
  input.mapping.forEach((key, column) => {
    const label = labels.get(key);
    if (label === undefined) return;
    const named = headerTimeZone(input.headers[column] ?? "", label, exported);
    timeZones.set(key, named ?? (exported ? "UTC" : input.timeZone));
  });
  return timeZones;
}

export function sameClockTime(instant: Date, from: string, to: string): Date {
  return zonedInstant(zonedDate(instant, from), zonedParts(instant, from), to);
}

function readsLike(cell: string | null, stored: string | null, timeZone: string | undefined): boolean {
  if (!cell || !stored || !timeZone) return cell === stored;
  const exported = sameClockTime(new Date(stored), timeZone, timeZone).toISOString();
  return cell === exported || cell === `${exported.slice(0, 16)}:00.000Z`;
}

export function repeatsStoredTime(
  value: RecordScalar,
  { fieldId, result }: RecordDto["fields"][number],
  timeZones: Map<string, string>,
): boolean {
  if (result.state !== "value") return false;
  const stored = result.value;
  const [start, end] = ["start", "end"].map(
    (part) => timeZones.get(`field:${fieldId}:${part}`) ?? timeZones.get(`field:${fieldId}`),
  );
  if (value.kind === "dateTime" && stored.kind === "dateTime") return readsLike(value.value, stored.value, start);
  return (
    value.kind === "range" &&
    stored.kind === "range" &&
    readsLike(value.start, stored.start, start) &&
    readsLike(value.end, stored.end, end)
  );
}
