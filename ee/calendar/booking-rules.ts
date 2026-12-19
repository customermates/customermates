import type { FreeSlotRules } from "./free-slots";

import { storedWorkingHours } from "./booking-link-dto";
import { freeSlotWindow } from "./free-slots";

export type BookingRuleFields = {
  workingHours: unknown;
  timeZone: string;
  durationMinutes: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  horizonDays: number;
  bookableFrom: string | null;
  bookableUntil: string | null;
  blockedDates: readonly string[];
};

export function bookingRules(link: BookingRuleFields): FreeSlotRules {
  return {
    workingHours: storedWorkingHours(link.workingHours),
    timeZone: link.timeZone,
    durationMinutes: link.durationMinutes,
    bufferMinutes: link.bufferMinutes,
    minNoticeMinutes: link.minNoticeMinutes,
    horizonDays: link.horizonDays,
    stepMinutes: Math.min(30, link.durationMinutes),
    bookableFrom: link.bookableFrom,
    bookableUntil: link.bookableUntil,
    blockedDates: link.blockedDates,
  };
}

export function bookingHorizonEnd(link: BookingRuleFields, now: Date): Date {
  return freeSlotWindow(bookingRules(link), now).latest;
}
