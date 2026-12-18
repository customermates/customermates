import { z } from "zod";

import type { BookingConflictCalendar, BookingLinkDto, BookingLinkRow } from "./booking.schema";
import type { CalendarWriteAccessRepo, HostCalendar } from "./calendar-write-access.repo";

import { bookingImageUrl } from "./booking-appearance";
import { BookingQuestionSchema } from "./booking.schema";
import { DEFAULT_WORKING_HOURS, WorkingHoursSchema } from "./working-hours";

const QuestionsSchema = z.array(BookingQuestionSchema);

export function bookingLinkUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/$/u, "")}/book/${token}`;
}

export function storedWorkingHours(value: unknown) {
  const parsed = WorkingHoursSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_WORKING_HOURS;
}

export function storedQuestions(value: unknown) {
  const parsed = QuestionsSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function bookingHostUserIds(row: Pick<BookingLinkRow, "userId" | "assignment" | "hosts">): string[] {
  return [row.userId, ...(row.assignment === "roundRobin" ? row.hosts.map((host) => host.userId) : [])];
}

export function conflictCalendarsOf(
  row: Pick<BookingLinkRow, "userId" | "assignment" | "hosts" | "excludedCalendarIds">,
  calendars: HostCalendar[],
): BookingConflictCalendar[] {
  const hostIds = bookingHostUserIds(row);
  const excluded = new Set(row.excludedCalendarIds);

  return calendars
    .filter((calendar) => hostIds.includes(calendar.userId))
    .map((calendar) => ({
      id: calendar.id,
      name: calendar.name,
      accountLabel: calendar.accountLabel,
      hostUserId: calendar.userId,
      hostName: calendar.hostName,
      checked: !excluded.has(calendar.id),
    }));
}

export type HostCalendarReader = Pick<CalendarWriteAccessRepo, "listHostCalendars">;

export async function toBookingLinkDtos<T extends BookingLinkRow>(
  rows: T[],
  baseUrl: string,
  calendars: HostCalendarReader,
): Promise<Array<{ row: T; dto: BookingLinkDto }>> {
  const hostCalendars = await calendars.listHostCalendars(rows.flatMap(bookingHostUserIds));

  return rows.map((row) => ({ row, dto: toBookingLinkDto(row, baseUrl, hostCalendars) }));
}

export function toBookingLinkDto(row: BookingLinkRow, baseUrl: string, calendars: HostCalendar[] = []): BookingLinkDto {
  return {
    id: row.id,
    token: row.token,
    url: bookingLinkUrl(baseUrl, row.token),
    calendarId: row.calendarId,
    calendarName: row.calendarName,
    title: row.title,
    description: row.description,
    durationMinutes: row.durationMinutes,
    bufferMinutes: row.bufferMinutes,
    minNoticeMinutes: row.minNoticeMinutes,
    horizonDays: row.horizonDays,
    timeZone: row.timeZone,
    workingHours: storedWorkingHours(row.workingHours),
    withVideo: row.withVideo,
    personTypeId: row.personTypeId,
    personRelationshipId: row.personRelationshipId,
    recordTypeId: row.recordTypeId,
    startFieldId: row.startFieldId,
    questions: storedQuestions(row.questions),
    successMessage: row.successMessage,
    enabled: row.enabled,
    assignment: row.assignment,
    inviteeChanges: row.inviteeChanges,
    nameShown: row.nameShown,
    customName: row.customName,
    imageShown: row.imageShown,
    imageUrl: row.imageKey ? bookingImageUrl(row.imageKey) : null,
    showDuration: row.showDuration,
    showVideo: row.showVideo,
    accentColor: row.accentColor,
    bookableFrom: row.bookableFrom,
    bookableUntil: row.bookableUntil,
    blockedDates: [...row.blockedDates].sort(),
    excludedCalendarIds: row.excludedCalendarIds,
    conflictCalendars: conflictCalendarsOf(row, calendars),
    hosts: row.hosts,
    upcomingBookings: row.upcomingBookings,
    createdAt: row.createdAt.toISOString(),
  };
}
