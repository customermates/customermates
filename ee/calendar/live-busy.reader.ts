import { z } from "zod";

import * as ErrorReporter from "@/core/observability/server";

import { CalendarEventStatus } from "@/generated/prisma";
import { UnipileCalendarEventSchema } from "@/ee/messaging/unipile.schema";

import type { CalendarWriteAccessRepo } from "./calendar-write-access.repo";
import type { BusyInterval } from "./free-slots";

import { busyInterval } from "./busy-time.reader";
import { buildCalendarEvent } from "./calendar-normalize";
import { DAY_MS } from "@/core/utils/date";

const PAGE_LIMIT = 100;
const MAX_PAGES = 5;
const DEFAULT_TIMEOUT_MS = 5000;
const LOOK_AROUND_MS = 2 * DAY_MS;

export type LiveEventLister = (input: {
  accountId: string;
  calendarId: string;
  start: string;
  end: string;
  cursor?: string;
  limit: number;
}) => Promise<unknown>;

export type LiveBusyCheck =
  | { status: "checked"; busy: BusyInterval[] }
  | { status: "failed"; error: unknown }
  | { status: "skipped" };

const PageSchema = z.looseObject({ data: z.array(z.unknown()).nullish(), next_cursor: z.string().nullish() });

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The calendar provider did not answer within ${timeoutMs} ms`)),
      timeoutMs,
    );
  });

  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export class LiveBusyReader {
  constructor(
    private calendars: () => Pick<CalendarWriteAccessRepo, "listOwnCalendars">,
    private list: LiveEventLister,
    private timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  async read(input: {
    startsAt: Date;
    endsAt: Date;
    timeZone: string;
    excludedCalendarIds: readonly string[];
    exceptEventIds?: readonly string[];
  }): Promise<LiveBusyCheck> {
    try {
      return await withTimeout(this.readAll(input), this.timeoutMs);
    } catch (error) {
      ErrorReporter.captureException(error, { tags: { kind: "booking-live-busy" } });

      return { status: "failed", error };
    }
  }

  private async readAll(input: {
    startsAt: Date;
    endsAt: Date;
    timeZone: string;
    excludedCalendarIds: readonly string[];
    exceptEventIds?: readonly string[];
  }): Promise<LiveBusyCheck> {
    const excluded = new Set(input.excludedCalendarIds);
    const except = new Set(input.exceptEventIds ?? []);
    const { calendars } = await this.calendars().listOwnCalendars();
    const checked = calendars.filter((calendar) => !excluded.has(calendar.id));
    if (!checked.length) return { status: "skipped" };

    const start = new Date(input.startsAt.getTime() - LOOK_AROUND_MS).toISOString();
    const end = new Date(input.endsAt.getTime() + LOOK_AROUND_MS).toISOString();
    const perCalendar = await Promise.all(
      checked.map(async (calendar) => {
        const busy: BusyInterval[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < MAX_PAGES; page += 1) {
          const result = PageSchema.parse(
            await this.list({
              accountId: calendar.unipileAccountId,
              calendarId: calendar.unipileCalendarId,
              start,
              end,
              limit: PAGE_LIMIT,
              ...(cursor ? { cursor } : {}),
            }),
          );
          for (const raw of result.data ?? []) {
            const parsed = UnipileCalendarEventSchema.safeParse(raw);
            if (!parsed.success || except.has(parsed.data.id)) continue;
            const event = buildCalendarEvent(parsed.data);
            if (!event || event.status === CalendarEventStatus.cancelled) continue;
            const interval = busyInterval(
              {
                startsAt: event.startsAt.toISOString(),
                endsAt: event.endsAt.toISOString(),
                allDay: event.allDay,
                timezone: event.timezone,
                transparency: event.transparency,
              },
              input.timeZone,
            );
            if (interval) busy.push(interval);
          }
          if (!result.next_cursor) break;
          cursor = result.next_cursor;
        }

        return busy;
      }),
    );

    return { status: "checked", busy: perCalendar.flat() };
  }
}
