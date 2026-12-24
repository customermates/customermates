import { DAY_MS, HOUR_MS, MINUTE_MS } from "@/core/utils/date";

const WEEK = 7 * DAY_MS;

// The fixtures below tell a fixed one-year story ending on AUTHORED_END. Left alone it ages: once
// real time passes that end, every record falls outside the rolling windows the app groups by (the
// week ladder only ever spans the current week and the six before it), so a demo workspace shows a
// single "Earlier" bucket. Translating the whole story by a whole number of weeks keeps every
// interval, ordering and weekday intact while landing the newest record inside the current week.
const AUTHORED_END_ISO = "2026-08-04T14:00:00.000Z";
const AUTHORED_END = Date.parse(AUTHORED_END_ISO);

/** The authored end of the story, before the timeline shift. */
export const SYNTHETIC_AUTHORED_END_MS = AUTHORED_END;

function timelineShift(): number {
  const elapsed = Date.now() - AUTHORED_END;
  return elapsed < WEEK ? 0 : Math.floor(elapsed / WEEK) * WEEK;
}

export const SYNTHETIC_TIMELINE_SHIFT_MS = timelineShift();

function moment(iso: string): Date {
  return new Date(Date.parse(iso) + SYNTHETIC_TIMELINE_SHIFT_MS);
}

function timestamp(start: string, index: number, step = 30 * MINUTE_MS): Date {
  return new Date(Date.parse(start) + SYNTHETIC_TIMELINE_SHIFT_MS + index * step);
}

function nextDay(createdAt: Date): Date {
  return new Date(createdAt.getTime() + DAY_MS);
}

export const SYNTHETIC_ORGANIZATION_UPDATE_INDEXES = [5, 10, 12, 13] as const;
export const SYNTHETIC_CONTACT_UPDATE_INDEXES = [0, 6, 7, 19, 22, 23, 26] as const;
export const SYNTHETIC_DEAL_UPDATE_INDEXES = [0, 1, 2] as const;
export const SYNTHETIC_TASK_UPDATE_INDEXES = [0, 4, 7, 8, 13] as const;

const organizationUpdates = new Set<number>(SYNTHETIC_ORGANIZATION_UPDATE_INDEXES);
const contactUpdates = new Set<number>(SYNTHETIC_CONTACT_UPDATE_INDEXES);
const dealUpdates = new Set<number>(SYNTHETIC_DEAL_UPDATE_INDEXES);
const taskUpdates = new Set<number>(SYNTHETIC_TASK_UPDATE_INDEXES);

export const SYNTHETIC_SEED_TIMELINE = {
  company: {
    createdAt: moment("2025-01-02T08:00:00.000Z"),
    updatedAt: moment("2025-01-02T08:00:00.000Z"),
  },
  systemRole: {
    createdAt: moment("2025-01-02T08:05:00.000Z"),
    updatedAt: moment("2025-01-02T08:05:00.000Z"),
  },
  secondWorkspace: {
    company: {
      createdAt: moment("2026-05-18T08:00:00.000Z"),
      updatedAt: moment("2026-05-18T08:00:00.000Z"),
    },
    owner: {
      createdAt: moment("2026-05-18T08:00:00.000Z"),
      updatedAt: moment("2026-05-18T08:30:00.000Z"),
    },
  },
  customRole: (index: number) => ({
    createdAt: timestamp("2025-01-02T09:30:00.000Z", index),
    updatedAt: timestamp("2025-01-02T09:30:00.000Z", index),
  }),
  user: (index: number) => ({
    createdAt: timestamp("2025-08-07T09:00:00.000Z", index, 8 * HOUR_MS),
    updatedAt:
      index === 1
        ? moment("2025-08-08T09:30:00.000Z")
        : index === 2
          ? moment("2025-08-08T17:00:00.000Z")
          : timestamp("2025-08-07T09:00:00.000Z", index, 8 * HOUR_MS),
  }),
  organization: (index: number) => {
    const createdAt = timestamp("2025-09-03T15:00:00.000Z", index, 2 * DAY_MS);
    return {
      createdAt,
      updatedAt: organizationUpdates.has(index) ? nextDay(createdAt) : createdAt,
    };
  },
  contact: (index: number) => {
    const createdAt = timestamp("2025-10-12T09:00:00.000Z", index, 10 * DAY_MS);
    return {
      createdAt,
      updatedAt: contactUpdates.has(index) ? nextDay(createdAt) : createdAt,
    };
  },
  service: (index: number) => ({
    createdAt: timestamp("2025-12-12T09:00:00.000Z", index, 2 * DAY_MS),
    updatedAt: timestamp("2026-06-23T09:00:00.000Z", index, DAY_MS),
  }),
  deal: (index: number) => {
    const createdAt = timestamp("2026-03-10T09:00:00.000Z", index, 8 * DAY_MS);
    return {
      createdAt,
      updatedAt: dealUpdates.has(index) ? nextDay(createdAt) : createdAt,
    };
  },
  task: (index: number) => {
    const createdAt = timestamp("2026-05-25T09:00:00.000Z", index, 5 * DAY_MS);
    return {
      createdAt,
      updatedAt: taskUpdates.has(index) ? nextDay(createdAt) : createdAt,
    };
  },
  connectedAccount: (index: number) => ({
    createdAt: timestamp("2026-07-20T08:00:00.000Z", index, 2 * DAY_MS),
    updatedAt: timestamp("2026-07-20T08:00:00.000Z", index, 2 * DAY_MS),
  }),
  webhook: {
    createdAt: moment("2026-08-01T10:00:00.000Z"),
    updatedAt: moment(AUTHORED_END_ISO),
  },
  webhookDelivery: (index: number): Date => timestamp("2026-08-01T10:15:00.000Z", index, 5 * HOUR_MS),
} as const;

/** A moment `daysAgo` days and `minutesEarlier` minutes before the shifted story end. */
export function storyMoment(daysAgo: number, minutesEarlier = 0): Date {
  return new Date(AUTHORED_END + SYNTHETIC_TIMELINE_SHIFT_MS - daysAgo * DAY_MS - minutesEarlier * MINUTE_MS);
}

/** The calendar day (YYYY-MM-DD) `offset` days after the shifted story end; negative offsets lie before it. */
export function storyDay(offset: number): string {
  return new Date(AUTHORED_END + SYNTHETIC_TIMELINE_SHIFT_MS + offset * DAY_MS).toISOString().slice(0, 10);
}
