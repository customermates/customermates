import { beforeEach, describe, expect, it, vi } from "vitest";

const reporter = vi.hoisted(() => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

vi.mock("@/core/observability/server", () => reporter);

import type { WritableCalendarRow } from "../calendar-write-access.repo";

import { LiveBusyReader } from "../live-busy.reader";

type LiveEventLister = (input: { calendarId: string; cursor?: string; timeoutMs?: number }) => Promise<unknown>;

const AT = new Date("2026-11-17T09:00:00.000Z");
const END = new Date("2026-11-17T09:30:00.000Z");

function calendar(id: string): WritableCalendarRow {
  return {
    id,
    name: id,
    unipileCalendarId: `cal_${id}`,
    timezone: "Europe/Berlin",
    provider: "google",
    connectedAccountId: "account",
    unipileAccountId: "acc_1",
    accountStatus: "ok",
    accountLabel: null,
  };
}

function timed(id: string, from: string, to: string, extra: Record<string, unknown> = {}) {
  return {
    object: "CalendarEvent",
    id,
    title: "Entry",
    start: { type: "datetime", date_time: from },
    end: { type: "datetime", date_time: to },
    ...extra,
  };
}

function reader(list: LiveEventLister, calendars = [calendar("work"), calendar("week-numbers")], timeoutMs = 5000) {
  const listOwnCalendars = vi.fn().mockResolvedValue({ calendars, accountsNeedingReconnect: 0 });
  return {
    listOwnCalendars,
    subject: new LiveBusyReader({ listOwnCalendars }, { listCalendarEvents: list } as never, timeoutMs),
  };
}

const read = (subject: LiveBusyReader, extra: { exceptEventIds?: string[]; excludedCalendarIds?: string[] } = {}) =>
  subject.read({
    startsAt: AT,
    endsAt: END,
    timeZone: "Europe/Berlin",
    excludedCalendarIds: extra.excludedCalendarIds ?? [],
    exceptEventIds: extra.exceptEventIds,
  });

beforeEach(() => vi.clearAllMocks());

describe("LiveBusyReader", () => {
  it("reads every checked calendar from the provider around the meeting and returns its busy time", async () => {
    const list = vi.fn<LiveEventLister>((input) =>
      Promise.resolve({
        data:
          input.calendarId === "cal_work"
            ? [
                timed("evt_new", "2026-11-17T09:10:00Z", "2026-11-17T09:40:00Z"),
                timed("evt_free", "2026-11-17T09:00:00Z", "2026-11-17T10:00:00Z", { transparency: "transparent" }),
                timed("evt_gone", "2026-11-17T09:00:00Z", "2026-11-17T10:00:00Z", { is_cancelled: true }),
              ]
            : [],
        next_cursor: null,
      }),
    );
    const { subject } = reader(list);

    const result = await read(subject, { excludedCalendarIds: ["week-numbers"] });

    expect(result).toEqual({
      status: "checked",
      busy: [{ startsAt: new Date("2026-11-17T09:10:00Z"), endsAt: new Date("2026-11-17T09:40:00Z") }],
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({
      accountId: "acc_1",
      calendarId: "cal_work",
      start: "2026-11-15T09:00:00.000Z",
      end: "2026-11-19T09:30:00.000Z",
      limit: 100,
      expandRecurring: true,
      timeoutMs: expect.any(Number),
    });
    expect(list.mock.calls[0][0].timeoutMs).toBeLessThanOrEqual(5000);
  });

  it("turns an opaque all-day entry into the whole day in its time zone", async () => {
    const list = vi.fn<LiveEventLister>().mockResolvedValue({
      data: [
        {
          object: "CalendarEvent",
          id: "evt_day",
          is_all_day: true,
          start: { type: "date", date: "2026-11-17" },
          end: { type: "date", date: "2026-11-18" },
          transparency: "opaque",
        },
      ],
    });
    const { subject } = reader(list, [calendar("work")]);

    expect(await read(subject)).toEqual({
      status: "checked",
      busy: [{ startsAt: new Date("2026-11-16T23:00:00.000Z"), endsAt: new Date("2026-11-17T23:00:00.000Z") }],
    });
  });

  it("does not count the booking's own event when it is moved", async () => {
    const list = vi.fn<LiveEventLister>().mockResolvedValue({
      data: [timed("evt_own", "2026-11-17T09:00:00Z", "2026-11-17T09:30:00Z")],
    });
    const { subject } = reader(list, [calendar("work")]);

    expect(await read(subject, { exceptEventIds: ["evt_own"] })).toEqual({ status: "checked", busy: [] });
  });

  it("follows the provider's pages", async () => {
    const list = vi
      .fn<LiveEventLister>()
      .mockResolvedValueOnce({ data: [], next_cursor: "page-2" })
      .mockResolvedValueOnce({ data: [timed("evt_late", "2026-11-17T09:00:00Z", "2026-11-17T09:30:00Z")] });
    const { subject } = reader(list, [calendar("work")]);

    expect(await read(subject)).toMatchObject({ status: "checked", busy: [{ startsAt: AT }] });
    expect(list.mock.calls[1][0]).toMatchObject({ cursor: "page-2" });
  });

  it("skips the provider when every calendar is unchecked or none is connected", async () => {
    const list = vi.fn<LiveEventLister>();

    expect(await read(reader(list).subject, { excludedCalendarIds: ["work", "week-numbers"] })).toEqual({
      status: "skipped",
    });
    expect(await read(reader(list, []).subject)).toEqual({ status: "skipped" });
    expect(list).not.toHaveBeenCalled();
  });

  it("reports a provider error and answers failed instead of throwing", async () => {
    const { subject } = reader(vi.fn<LiveEventLister>().mockRejectedValue(new Error("Unipile 503")));

    const result = await read(subject);

    expect(result).toMatchObject({ status: "failed" });
    expect(reporter.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { kind: "booking-live-busy" },
    });
  });

  it("gives up once its time limit is used so an outage does not hold the booking", async () => {
    const list = vi.fn<LiveEventLister>();
    const { subject } = reader(list, [calendar("work")], 0);

    expect(await read(subject)).toMatchObject({ status: "failed" });
    expect(list).not.toHaveBeenCalled();
    expect(reporter.captureException).toHaveBeenCalledOnce();
  });

  it("answers failed instead of a partial result when the calendar has more pages than it reads", async () => {
    const list = vi.fn<LiveEventLister>().mockResolvedValue({ data: [], next_cursor: "more" });
    const { subject } = reader(list, [calendar("work")]);

    expect(await read(subject)).toMatchObject({ status: "failed" });
    expect(list).toHaveBeenCalledTimes(5);
  });

  it("answers failed for a reply it cannot read", async () => {
    const { subject } = reader(vi.fn<LiveEventLister>().mockResolvedValue({ data: "nonsense" }), [calendar("work")]);

    expect(await read(subject)).toMatchObject({ status: "failed" });
  });
});
