import type {
  UpcomingBookingDto,
  WorkspaceBookingLinkDto,
  WorkspaceBookingLinkList,
} from "@/ee/calendar/booking.schema";
import type { BookingSetup } from "@/ee/calendar/booking-setup";

import { DAY_MS } from "@/core/utils/date";
import { addCalendarDays, type CalendarDate } from "@/features/record-calendar/calendar-date";
import { zonedDate } from "@/features/record-calendar/zoned-time";

export const BOOKING_PANEL_PARAM = "panel";
export const BOOKING_PANEL_VALUE = "booking";

export type BookingPanelUnavailableReason = "selfHosted" | "locked";

export type BookingHostCandidate = { userId: string; name: string };

export type BookingPanelState =
  | {
      status: "ready";
      links: WorkspaceBookingLinkDto[];
      setup: BookingSetup;
      busyTimeIncomplete?: boolean;
      hostCandidates?: BookingHostCandidate[];
      calendarChoices?: WorkspaceBookingLinkList["calendarChoices"];
      upcoming?: UpcomingBookingDto[];
      readOnly?: boolean;
    }
  | { status: "unavailable"; reason: BookingPanelUnavailableReason };

export type BookingPanelGroups = {
  own: WorkspaceBookingLinkDto[];
  others: Array<{ ownerName: string; links: WorkspaceBookingLinkDto[] }>;
};

const DEFAULT_HORIZON_DAYS = 30;

export function bookingLinkHorizonEnd(link: WorkspaceBookingLinkDto | undefined, now: Date): string {
  return link?.horizonEndsAt ?? new Date(now.getTime() + DEFAULT_HORIZON_DAYS * DAY_MS).toISOString();
}

export function wantsBookingPanel(value: string | string[] | undefined): boolean {
  return value === BOOKING_PANEL_VALUE;
}

export function bookingPublicPath(url: string): string {
  return url.replace(/^https?:\/\/[^/]+/u, "");
}

export function groupBookingLinks(links: readonly WorkspaceBookingLinkDto[]): BookingPanelGroups {
  const owners = new Map<string, WorkspaceBookingLinkDto[]>();
  for (const link of links) {
    if (link.own) continue;
    owners.set(link.ownerName, [...(owners.get(link.ownerName) ?? []), link]);
  }
  return {
    own: links.filter((link) => link.own),
    others: [...owners.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([ownerName, items]) => ({ ownerName, links: items })),
  };
}

export function canCreateBookingPage(state: BookingPanelState): boolean {
  return state.status === "ready" && !state.readOnly && state.setup.blockedReason === null;
}

export type UpcomingBookingDay = {
  day: CalendarDate;
  relative: "today" | "tomorrow" | null;
  bookings: UpcomingBookingDto[];
};

export function groupUpcomingByDay(
  bookings: readonly UpcomingBookingDto[],
  now: Date,
  timeZone: string,
): UpcomingBookingDay[] {
  const today = zonedDate(now, timeZone);
  const tomorrow = addCalendarDays(today, 1);
  const days = new Map<CalendarDate, UpcomingBookingDay>();
  const sorted = [...bookings].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
  for (const booking of sorted) {
    const day = zonedDate(booking.startsAt, timeZone);
    const entry: UpcomingBookingDay = days.get(day) ?? {
      day,
      relative: day === today ? "today" : day === tomorrow ? "tomorrow" : null,
      bookings: [],
    };
    entry.bookings.push(booking);
    days.set(day, entry);
  }
  return [...days.values()];
}

export function bookingHostNames(link: Pick<WorkspaceBookingLinkDto, "ownerName" | "hosts">): string[] {
  return [...new Set([link.ownerName, ...link.hosts.map((host) => host.name)].filter(Boolean))];
}
