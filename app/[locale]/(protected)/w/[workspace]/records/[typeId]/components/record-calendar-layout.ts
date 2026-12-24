import type { CalendarDate } from "@/features/record-calendar/calendar-date";
import type { CalendarEdit, CalendarEntry } from "@/features/record-calendar/calendar-entries";
import type { CalendarFields } from "@/features/record-calendar/record-calendar-query";
import type { RecordRow } from "@/features/records/record-presentation";
import type { RecordFieldView } from "@/features/records/record-model.schema";
import type { ChipColor } from "@/constants/chip-colors";
import type { CSSProperties } from "react";

import { toChipColor } from "@/constants/chip-colors";
import {
  calendarDatesBetween,
  calendarDayDifference,
  compareCalendarDates,
} from "@/features/record-calendar/calendar-date";
import {
  calendarEntry,
  calendarEntryCovers,
  compareCalendarEntries,
  editCalendarEntry,
} from "@/features/record-calendar/calendar-entries";

export type CalendarItem = { entry: CalendarEntry; record: RecordRow };

export type CalendarSegment = {
  item: CalendarItem;
  start: CalendarDate;
  end: CalendarDate;
  column: number;
  span: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
};

export type CalendarWeekLayout = {
  days: CalendarDate[];
  segments: CalendarSegment[];
  lanes: number;
};

export const CALENDAR_MONTH_LANES = 3;

function laterOf(left: CalendarDate, right: CalendarDate) {
  return compareCalendarDates(left, right) < 0 ? right : left;
}

function earlierOf(left: CalendarDate, right: CalendarDate) {
  return compareCalendarDates(left, right) < 0 ? left : right;
}

export function calendarItems(
  records: readonly RecordRow[],
  fields: CalendarFields<RecordFieldView>,
  timeZone: string,
): CalendarItem[] {
  return records
    .flatMap((record) => {
      const entry = calendarEntry(record, fields, timeZone);
      return entry ? [{ entry, record }] : [];
    })
    .sort((left, right) => compareCalendarEntries(left.entry, right.entry));
}

export function editCalendarItems(
  items: readonly CalendarItem[],
  pending: ReadonlyMap<string, CalendarEdit>,
  timeZone: string,
): CalendarItem[] {
  if (!pending.size) return [...items];
  return items
    .map((item) => ({ ...item, entry: editCalendarEntry(item.entry, pending.get(item.record.id), timeZone) }))
    .sort((left, right) => compareCalendarEntries(left.entry, right.entry));
}

export function layoutCalendarWeek(items: readonly CalendarItem[], days: CalendarDate[]): CalendarWeekLayout {
  const first = days[0];
  const last = days[days.length - 1];
  const laneEnds: CalendarDate[] = [];
  const segments: CalendarSegment[] = [];
  for (const item of items) {
    const { entry } = item;
    if (compareCalendarDates(entry.end, first) < 0 || compareCalendarDates(entry.start, last) > 0) continue;
    const start = laterOf(entry.start, first);
    const end = earlierOf(entry.end, last);
    let lane = laneEnds.findIndex((laneEnd) => compareCalendarDates(laneEnd, start) < 0);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = end;
    segments.push({
      item,
      start,
      end,
      column: calendarDayDifference(first, start),
      span: calendarDayDifference(start, end) + 1,
      lane,
      continuesBefore: compareCalendarDates(entry.start, start) < 0,
      continuesAfter: compareCalendarDates(entry.end, end) > 0,
    });
  }
  return { days, segments, lanes: laneEnds.length };
}

export function calendarItemsOn(items: readonly CalendarItem[], date: CalendarDate): CalendarItem[] {
  return items.filter((item) => calendarEntryCovers(item.entry, date));
}

export function hiddenCalendarItemsOn(layout: CalendarWeekLayout, date: CalendarDate, visibleLanes: number): number {
  return layout.segments.filter(
    (segment) =>
      segment.lane >= visibleLanes &&
      compareCalendarDates(segment.start, date) <= 0 &&
      compareCalendarDates(date, segment.end) <= 0,
  ).length;
}

export function calendarAgendaDays(
  items: readonly CalendarItem[],
  from: CalendarDate,
  to: CalendarDate,
): Array<{ date: CalendarDate; items: CalendarItem[] }> {
  return calendarDatesBetween(from, to).flatMap((date) => {
    const dayItems = calendarItemsOn(items, date);
    return dayItems.length ? [{ date, items: dayItems }] : [];
  });
}

export function calendarEntryColor(
  entry: CalendarEntry,
  colorField: Pick<RecordFieldView, "options"> | null,
): ChipColor {
  if (!colorField) return "secondary";
  const option = entry.color ? colorField.options.find((candidate) => candidate.id === entry.color) : undefined;
  return option ? toChipColor(option.color) : "secondary";
}

function chipMix(color: string, percent: number) {
  return `color-mix(in oklab, ${color} ${percent}%, var(--background))`;
}

const CHIP_TOKENS: Record<ChipColor, { color: string; tint: number; text: string }> = {
  default: { color: "var(--chip-blue)", tint: 20, text: "var(--chip-blue-foreground)" },
  secondary: { color: "var(--foreground)", tint: 5, text: chipMix("var(--foreground)", 80) },
  destructive: { color: "var(--destructive)", tint: 20, text: "var(--destructive-soft-foreground)" },
  success: { color: "var(--success)", tint: 20, text: "var(--success-soft-foreground)" },
  warning: { color: "var(--warning)", tint: 20, text: "var(--warning-soft-foreground)" },
  info: { color: "var(--info)", tint: 20, text: "var(--info-soft-foreground)" },
};

export function calendarEntryColorStyle(color: ChipColor): CSSProperties {
  const token = CHIP_TOKENS[color];
  return { backgroundColor: chipMix(token.color, token.tint), color: token.text };
}

export function calendarSwatchStyle(color: ChipColor): CSSProperties {
  return { backgroundColor: CHIP_TOKENS[color].color };
}
