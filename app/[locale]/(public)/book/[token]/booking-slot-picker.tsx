"use client";

import type { PublicBookingSlotsResult } from "@/ee/calendar/booking.schema";
import type { BookingSlot } from "./booking-slot-pages";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarSearch } from "lucide-react";

import { bookingMonthEnd, loadBookingSlots, needsMoreBookingSlots } from "./booking-slot-pages";
import { BookingTimeZonePicker } from "./booking-time-zone-picker";
import { BOOKING_ROW_HEIGHT, BOOKING_TOUCH_TARGET } from "./booking-touch-target";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { ButtonSpinner } from "@/components/ui/spinner";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { parseLocalDay } from "@/components/forms/iso-date-values";
import { prefersReducedMotion } from "@/components/scroll/use-scroll-return";
import {
  calendarDateInstant,
  calendarDateOf,
  calendarDateParts,
  endOfCalendarMonth,
  startOfCalendarMonth,
} from "@/features/record-calendar/calendar-date";
import { zonedDate } from "@/features/record-calendar/zoned-time";

export type BookingSlotReader = (from: string | undefined) => Promise<PublicBookingSlotsResult>;

export function useBookingSlots(read: BookingSlotReader | null, fixed?: BookingSlot[]) {
  const [fetched, setFetched] = useState<BookingSlot[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [complete, setComplete] = useState(false);
  const paging = useRef({ loading: false, nextFrom: null as string | null, through: 0, restart: false });

  const load = useCallback(
    async (restart = false) => {
      if (!read) return;
      const state = paging.current;
      if (restart) state.restart = true;
      if (state.loading) return;

      state.loading = true;
      setLoadingMore(true);
      setLoadFailed(false);
      try {
        while (state.restart || needsMoreBookingSlots(state.nextFrom, state.through)) {
          const fresh = state.restart;
          state.restart = false;
          const loaded = await loadBookingSlots({
            read,
            from: fresh ? null : state.nextFrom,
            through: state.through,
            untilFirstSlot: fresh,
          });
          if (loaded.status === "failed") {
            setLoadFailed(true);
            return;
          }
          state.nextFrom = loaded.nextFrom;
          state.through = Math.max(state.through, loaded.through);
          setComplete(loaded.nextFrom === null);
          setFetched((current) => (fresh ? loaded.slots : [...(current ?? []), ...loaded.slots]));
        }
      } catch {
        setLoadFailed(true);
      } finally {
        state.loading = false;
        setLoadingMore(false);
      }
    },
    [read],
  );

  useEffect(() => {
    if (read) void load(true).catch(reportApplicationError);
  }, [load, read]);

  const showMonth = useCallback(
    (month: Date) => {
      if (!read) return;
      paging.current.through = Math.max(paging.current.through, bookingMonthEnd(month));
      void load().catch(reportApplicationError);
    },
    [load, read],
  );

  return {
    slots: fixed ?? fetched,
    loadFailed,
    loadingMore,
    complete: fixed ? true : complete,
    reload: () => load(true),
    showMonth,
  };
}

type Props = {
  slots: BookingSlot[];
  timeZone: string;
  onTimeZone?: (timeZone: string) => void;
  horizonEndsAt: string;
  loadingMore: boolean;
  complete: boolean;
  selected: BookingSlot | null;
  onSelect: (slot: BookingSlot | null) => void;
  onMonth: (month: Date) => void;
};

function monthStartOf(day: Date): string {
  return calendarDateOf(day.getFullYear(), day.getMonth() + 1, 1);
}

function monthOf(key: string): Date {
  const { year, month } = calendarDateParts(key);
  return new Date(year, month - 1, 1);
}

const CALENDAR_CLASS = cn(
  "w-full bg-transparent p-0 [--cell-size:2.75rem] @2xl/booking:[--cell-size:2.5rem]",
  "[&_button[data-day]]:aspect-auto [&_button[data-day]]:size-full [&_button[data-day]]:min-w-0 [&_button[data-day]]:text-sm",
  "[&_button[data-day]:not(:disabled)]:font-medium",
);

const CALENDAR_CLASS_NAMES = {
  root: "w-full",
  day: cn(
    "group/day relative h-(--cell-size) w-full p-0 text-center select-none",
    "[&:first-child[data-selected=true]_button]:rounded-l-md [&:last-child[data-selected=true]_button]:rounded-r-md",
  ),
};

export function BookingSlotsSkeleton() {
  const t = useTranslations();

  return (
    <div
      aria-busy
      aria-label={t("Loading.text")}
      className="grid gap-6 @2xl/booking:grid-cols-[minmax(0,1fr)_12rem] @4xl/booking:grid-cols-[minmax(0,1fr)_13rem]"
      data-booking-skeleton=""
      role="status"
    >
      <div className="flex flex-col gap-3">
        <div className={cn("flex items-center justify-between", BOOKING_ROW_HEIGHT)}>
          <Skeleton className="size-8" />

          <Skeleton className="h-4 w-28" />

          <Skeleton className="size-8" />
        </div>

        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 35 }, (_, index) => (
            <Skeleton key={index} className={BOOKING_ROW_HEIGHT} />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-36" />

        <div className="grid grid-cols-3 gap-2 @2xl/booking:grid-cols-1">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className={BOOKING_ROW_HEIGHT} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function BookingSlotPicker({
  slots,
  timeZone,
  onTimeZone,
  horizonEndsAt,
  loadingMore,
  complete,
  selected,
  onSelect,
  onMonth,
}: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState<Date | null>(null);
  const [openedAt] = useState(() => new Date());
  const [scrollRequest, setScrollRequest] = useState(0);
  const calendarRef = useRef<HTMLDivElement>(null);
  const timesRef = useRef<HTMLDivElement>(null);

  const byDate = useMemo(() => {
    const groups = new Map<string, BookingSlot[]>();
    for (const item of slots) {
      const key = zonedDate(item.startsAt, timeZone);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return groups;
  }, [slots, timeZone]);

  const dates = useMemo(() => [...byDate.keys()].sort(), [byDate]);
  const selectedDate = date && byDate.has(date) ? date : (dates[0] ?? null);
  const selectedDay = parseLocalDay(selectedDate ?? undefined);
  const firstMonth = monthOf(zonedDate(openedAt, timeZone));
  const lastMonth = monthOf(zonedDate(horizonEndsAt, timeZone));
  const shownMonth = month ?? selectedDay ?? firstMonth;
  const shownMonthStart = monthStartOf(shownMonth);
  const shownMonthEnd = endOfCalendarMonth(shownMonthStart);
  const monthDates = dates.filter((key) => startOfCalendarMonth(key) === shownMonthStart);
  const dayDate =
    selectedDate && startOfCalendarMonth(selectedDate) === shownMonthStart ? selectedDate : (monthDates[0] ?? null);
  const daySlots = dayDate ? (byDate.get(dayDate) ?? []) : [];
  const nextFreeDate = dates.find((key) => key > shownMonthEnd) ?? null;
  const dayHeading = daySlots[0]
    ? new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone }).format(
        new Date(daySlots[0].startsAt),
      )
    : null;
  const timeLabel = (iso: string) =>
    new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
  const shortDate = (key: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }).format(
      calendarDateInstant(key),
    );
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(shownMonth);

  useEffect(() => {
    if (!scrollRequest) return;
    const times = timesRef.current;
    const calendar = calendarRef.current;
    if (!times || !calendar) return;
    if (times.getBoundingClientRect().top < calendar.getBoundingClientRect().bottom - 1) return;
    times.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [scrollRequest]);

  function showMonthOf(next: Date) {
    setMonth(next);
    onMonth(next);
  }

  function jumpTo(key: string) {
    setDate(key);
    showMonthOf(monthOf(key));
    onSelect(null);
  }

  const emptyMonth = !monthDates.length;

  return (
    <div className="grid gap-6 @2xl/booking:grid-cols-[minmax(0,1fr)_12rem] @4xl/booking:grid-cols-[minmax(0,1fr)_13rem]">
      <div ref={calendarRef} aria-busy={loadingMore} className="flex min-w-0 flex-col gap-3" data-booking-calendar="">
        <Calendar
          className={CALENDAR_CLASS}
          classNames={CALENDAR_CLASS_NAMES}
          disabled={(day) => !byDate.has(calendarDateOf(day.getFullYear(), day.getMonth() + 1, day.getDate()))}
          endMonth={lastMonth}
          mode="single"
          month={shownMonth}
          selected={parseLocalDay(dayDate ?? undefined)}
          startMonth={firstMonth}
          onMonthChange={showMonthOf}
          onSelect={(day) => {
            if (!day) return;
            setDate(calendarDateOf(day.getFullYear(), day.getMonth() + 1, day.getDate()));
            if (monthStartOf(day) !== shownMonthStart) showMonthOf(new Date(day.getFullYear(), day.getMonth(), 1));
            onSelect(null);
            setScrollRequest((count) => count + 1);
          }}
        />

        {onTimeZone ? (
          <BookingTimeZonePicker value={timeZone} onChange={onTimeZone} />
        ) : (
          <p className="text-xs text-muted-foreground">{t("PublicBooking.timeZone", { timeZone })}</p>
        )}
      </div>

      <div ref={timesRef} className="flex min-w-0 scroll-mt-4 flex-col gap-3">
        {loadingMore && emptyMonth ? (
          <div className="flex flex-col gap-3" data-booking-loading-month="">
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <ButtonSpinner className="size-3.5" />

              {t("PublicBooking.loadingMore")}
            </p>

            <div className="grid grid-cols-3 gap-2 @2xl/booking:grid-cols-1">
              {Array.from({ length: 6 }, (_, index) => (
                <Skeleton key={index} className={BOOKING_ROW_HEIGHT} />
              ))}
            </div>
          </div>
        ) : null}

        {!loadingMore && emptyMonth ? (
          <div
            className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-4 text-sm"
            data-booking-empty-month=""
            role="status"
          >
            <CalendarSearch aria-hidden className="size-5 text-muted-foreground" />

            <p className="text-muted-foreground">{t("PublicBooking.noSlotsInMonth", { month: monthName })}</p>

            {nextFreeDate ? (
              <Button
                className={BOOKING_TOUCH_TARGET}
                data-booking-next-free=""
                variant="secondary"
                onClick={() => jumpTo(nextFreeDate)}
              >
                {t("PublicBooking.nextFreeDay", { date: shortDate(nextFreeDate) })}
              </Button>
            ) : !complete && shownMonth < lastMonth ? (
              <Button
                className={BOOKING_TOUCH_TARGET}
                data-booking-next-month=""
                variant="secondary"
                onClick={() => showMonthOf(new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 1))}
              >
                {t("PublicBooking.nextMonth")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {dayHeading ? (
          <h2 className="text-sm font-medium" data-booking-day-heading="">
            {dayHeading}
          </h2>
        ) : null}

        {daySlots.length ? (
          <div className="grid grid-cols-3 gap-2 @2xl/booking:grid-cols-1" data-booking-slots="">
            {daySlots.map((item) => (
              <Button
                key={item.startsAt}
                aria-pressed={selected?.startsAt === item.startsAt}
                className={cn("w-full tabular-nums", BOOKING_ROW_HEIGHT)}
                data-slot-start={item.startsAt}
                variant={selected?.startsAt === item.startsAt ? "default" : "secondary"}
                onClick={() => onSelect(item)}
              >
                {timeLabel(item.startsAt)}
              </Button>
            ))}
          </div>
        ) : null}

        {loadingMore && !emptyMonth ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
            <ButtonSpinner className="size-3" />

            {t("PublicBooking.loadingMore")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
