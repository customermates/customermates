import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { PlannerOptions } from "@/features/planner/get-planner-options.interactor";

import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  browserTimeZone: vi.fn(),
  read: vi.fn(),
  rootStore: { appMode: "cloud", recordWorkspaceStore: { subscribe: () => () => undefined } },
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { zone?: string }) => (values?.zone ? `${key} ${values.zone}` : key),
  useLocale: () => "en",
}));
vi.mock(import("@/core/utils/time-zone"), async (importOriginal) => ({
  ...(await importOriginal()),
  browserTimeZone: harness.browserTimeZone,
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({ formattingLocale: "en" }) }));
vi.mock("@/core/errors/report-application-error", () => ({ reportApplicationError: vi.fn(), runUserAction: vi.fn() }));
vi.mock("@/app/components/topbar-actions-context", () => ({ useSetTopBarActions: () => undefined }));
vi.mock("@/i18n/navigation", () => ({ IntlLink: () => null }));
vi.mock("@/components/channels/connect-channel-menu", () => ({ ConnectChannelButton: () => null }));
vi.mock("@/components/page-state/page-state", () => ({ PageState: () => null }));
vi.mock("@/components/ui/icon-button", () => ({ IconButton: () => null }));
vi.mock("@/components/ui/segmented-control", () => ({ SegmentedControl: () => null }));
vi.mock("@/components/ui/calendar", () => ({ Calendar: () => null, focusCalendarDay: () => undefined }));
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children),
  PopoverTrigger: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children),
  PopoverContent: () => null,
}));
vi.mock("../../actions", () => ({ readPlannerAction: harness.read, savePlannerAction: vi.fn() }));
vi.mock("../../schedule-actions", () => ({ moveMeetingAction: vi.fn() }));
vi.mock("../../../records/[typeId]/components/record-calendar-view", () => ({ RecordCalendarView: () => null }));
vi.mock("../../../records/[typeId]/components/record-exploration.store", () => ({ RecordExplorationStore: vi.fn() }));
vi.mock("../booking/booking-panel", () => ({ BookingPanel: () => null }));
vi.mock("../planner-event-modal", () => ({ PlannerEventModal: () => null }));
vi.mock("../planner-move-dialog", () => ({ PlannerMoveDialog: () => null }));
vi.mock("../planner-side-panel", () => ({ PlannerSidePanel: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/forms/form-autocomplete", () => ({
  FormAutocomplete: ({ id }: { id: string }) => createElement("input", { id }),
}));
vi.mock("../planner-source-modal", () => ({ PlannerSourceModal: () => null }));
vi.mock("../planner-subscriptions-panel", () => ({ PlannerSubscriptionsPanel: () => null }));
vi.mock("../planner-timeline", () => ({ PlannerTimeline: () => null }));
vi.mock("../planner-week-schedule", () => ({ PlannerWeekSchedule: () => null }));

import { PlannerPageView } from "../planner-page-view";

let host: HTMLDivElement;
let root: Root;

function options(savedTimeZone: string | null): PlannerOptions {
  return {
    model: { types: [], fields: [] } as never,
    config: { sources: [], calendarIds: [], timeZone: savedTimeZone ?? "UTC", mode: "month" },
    saved: savedTimeZone !== null,
    personalAvailable: false,
    calendars: [],
  };
}

async function openedMonth(savedTimeZone: string | null) {
  await act(async () => {
    root.render(
      createElement(PlannerPageView, {
        options: options(savedTimeZone),
        booking: { status: "unavailable", reason: "locked" },
        bookingRequested: false,
      }),
    );
    await Promise.resolve();
  });
  return host.querySelector("[data-planner-jump]")?.textContent;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  harness.read.mockResolvedValue({ ok: true, data: { sources: [], events: [], personalTruncated: false } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PlannerPageView", () => {
  it.each([
    { now: "2026-12-31T23:30:00.000Z", browser: "Europe/Berlin", saved: null, month: "January 2027" },
    { now: "2026-12-31T11:30:00.000Z", browser: "Pacific/Auckland", saved: null, month: "January 2027" },
    { now: "2027-01-01T09:00:00.000Z", browser: "Pacific/Honolulu", saved: null, month: "December 2026" },
    { now: "2027-01-01T09:00:00.000Z", browser: "Pacific/Honolulu", saved: "Europe/Berlin", month: "January 2027" },
  ])("opens at $now in $browser on $month when the saved zone is $saved", async ({ now, browser, saved, month }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
    harness.browserTimeZone.mockReturnValue(browser);

    expect(await openedMonth(saved)).toBe(month);
  });

  it("names the zone of its times when the computer has another one, and leads to the place that changes it", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-15T09:00:00.000Z") });
    harness.browserTimeZone.mockReturnValue("Europe/Berlin");
    await openedMonth("America/New_York");

    const note = host.querySelector<HTMLButtonElement>("[data-planner-time-zone]");
    expect(note?.textContent).toBe("Planner.zoneNote New York (GMT-5)");

    act(() => {
      note?.focus();
      note?.click();
    });
    await vi.waitFor(() => expect(document.activeElement?.id).toBe("planner-time-zone"));
  });

  it.each(["Europe/Berlin", null])("names no zone when the saved one is %s, as on the computer", async (saved) => {
    harness.browserTimeZone.mockReturnValue("Europe/Berlin");
    await openedMonth(saved);

    expect(host.querySelector("[data-planner-time-zone]")).toBeNull();
  });
});
