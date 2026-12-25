import { beforeEach, describe, expect, it, vi } from "vitest";

const logRuntimeEvent = vi.hoisted(() => vi.fn());
vi.mock("@/env", () => ({ env: { APP_MODE: "self-hosted" } }));
vi.mock("@/core/utils/audit-log", () => ({ logRuntimeEvent }));

import { BeginScheduledJobsInteractor } from "../begin-scheduled-jobs.interactor";

const FIRST_START = new Date("2026-12-24T10:00:00.000Z");
const TEN_DAYS_BEFORE = new Date("2026-12-14T03:00:00.000Z");
const THIRTY_DAYS_LATER = new Date("2027-01-23T10:00:00.000Z");
const minutesLater = (minutes: number) => new Date(FIRST_START.getTime() + minutes * 60 * 1000);

function installation(earlier: { purgeTrash?: Date; timedRun?: Date } = {}) {
  const firstRuns = new Map<string, Date>();
  if (earlier.purgeTrash) firstRuns.set("purge-trash", earlier.purgeTrash);
  const background = {
    firstStartedAt: (id: string) => Promise.resolve(firstRuns.get(id) ?? null),
    dispatch: vi.fn((id: string, payload: { startedAt: string }) => {
      firstRuns.set(id, new Date(payload.startedAt));
      return Promise.resolve();
    }),
  };
  const trash = { postponeExpiryUnscoped: vi.fn(() => Promise.resolve(3)) };
  const rules = {
    hasTimedRunBeforeUnscoped: (before: Date) =>
      Promise.resolve(earlier.timedRun !== undefined && earlier.timedRun < before),
  };
  const begin = new BeginScheduledJobsInteractor(background as never, trash, rules);
  return { begin, background, trash, firstRuns };
}

describe("the first call of the scheduled jobs", () => {
  beforeEach(() => logRuntimeEvent.mockReset());

  it("keeps Trash and removed files for 30 days and leaves out dates from before", async () => {
    const { begin, background, trash } = installation();

    await expect(begin.invoke(FIRST_START)).resolves.toEqual({ keepRemovedFiles: true, datesFrom: FIRST_START });

    expect(trash.postponeExpiryUnscoped).toHaveBeenCalledExactlyOnceWith(THIRTY_DAYS_LATER);
    expect(background.dispatch).toHaveBeenCalledExactlyOnceWith("begin-scheduled-jobs", {
      startedAt: FIRST_START.toISOString(),
    });
    expect(logRuntimeEvent).toHaveBeenCalledTimes(1);
    const { message } = logRuntimeEvent.mock.calls[0][0] as { message: string };
    expect(message).toContain("From 2027-01-23 on");
    expect(message).toContain("(items: 3)");
    expect(message).toContain("SELF_HOSTED_SCHEDULER=off");
  });

  it("changes nothing at a second start and ends after 30 days", async () => {
    const { begin, background, trash, firstRuns } = installation();
    await begin.invoke(FIRST_START);

    await expect(begin.invoke(minutesLater(5))).resolves.toEqual({ keepRemovedFiles: true, datesFrom: FIRST_START });
    firstRuns.set("purge-trash", THIRTY_DAYS_LATER);
    await expect(begin.invoke(THIRTY_DAYS_LATER)).resolves.toMatchObject({ keepRemovedFiles: false });

    expect(trash.postponeExpiryUnscoped).toHaveBeenCalledTimes(1);
    expect(background.dispatch).toHaveBeenCalledTimes(1);
    expect(logRuntimeEvent).toHaveBeenCalledTimes(1);
  });

  it("starts over when it was interrupted before it was marked", async () => {
    const { begin, background, trash } = installation();
    background.dispatch.mockRejectedValueOnce(new Error("the container stopped"));

    await expect(begin.invoke(FIRST_START)).rejects.toThrow("the container stopped");
    await expect(begin.invoke(minutesLater(5))).resolves.toEqual({
      keepRemovedFiles: true,
      datesFrom: minutesLater(5),
    });

    expect(trash.postponeExpiryUnscoped).toHaveBeenCalledTimes(2);
  });

  it("leaves everything as it was where both jobs ran before", async () => {
    const { begin, trash } = installation({ purgeTrash: TEN_DAYS_BEFORE, timedRun: TEN_DAYS_BEFORE });

    await expect(begin.invoke(FIRST_START)).resolves.toEqual({ keepRemovedFiles: false, datesFrom: null });
    await expect(begin.invoke(minutesLater(5))).resolves.toEqual({ keepRemovedFiles: false, datesFrom: null });

    expect(trash.postponeExpiryUnscoped).not.toHaveBeenCalled();
    expect(logRuntimeEvent).not.toHaveBeenCalled();
  });

  it("judges the two jobs separately", async () => {
    await expect(installation({ purgeTrash: TEN_DAYS_BEFORE }).begin.invoke(FIRST_START)).resolves.toEqual({
      keepRemovedFiles: false,
      datesFrom: FIRST_START,
    });
    await expect(installation({ timedRun: TEN_DAYS_BEFORE }).begin.invoke(FIRST_START)).resolves.toEqual({
      keepRemovedFiles: true,
      datesFrom: null,
    });
  });

  it("logs nothing on an installation with an empty Trash", async () => {
    const { begin, trash } = installation();
    trash.postponeExpiryUnscoped.mockResolvedValueOnce(0);

    await begin.invoke(FIRST_START);

    expect(logRuntimeEvent).not.toHaveBeenCalled();
  });
});
