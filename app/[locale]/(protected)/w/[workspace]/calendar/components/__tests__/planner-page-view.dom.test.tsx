import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { PlannerOptions } from "@/features/planner/get-planner-options.interactor";

import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const harness = vi.hoisted(() => ({
  browserTimeZone: vi.fn(),
  calculated: vi.fn(),
  calculating: null as string | null,
  read: vi.fn(),
  rootStore: {
    appMode: "cloud",
    recordWorkspaceStore: { navigation: { canManageSchema: true }, subscribe: () => () => undefined },
  },
}));

vi.mock("next-intl", () => ({
  useTranslations: () =>
    Object.assign((key: string, values?: { zone?: string }) => (values?.zone ? `${key} ${values.zone}` : key), {
      rich: (key: string, tags: Record<string, (chunks: ReactNode) => ReactNode>) =>
        createElement(Fragment, null, key, ...Object.values(tags).map((tag) => tag(" data model"))),
    }),
  useLocale: () => "en",
}));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children),
}));
vi.mock(import("@/core/utils/time-zone"), async (importOriginal) => ({
  ...(await importOriginal()),
  browserTimeZone: harness.browserTimeZone,
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({ formattingLocale: "en" }) }));
vi.mock("@/core/errors/report-application-error", () => ({
  captureApplicationError: vi.fn(),
  reportApplicationError: vi.fn(),
  runUserAction: vi.fn(),
}));
vi.mock("@/app/components/topbar-actions-context", () => ({ useSetTopBarActions: () => undefined }));
vi.mock("@/i18n/navigation", () => ({ IntlLink: () => null }));
vi.mock("@/components/channels/connect-channel-menu", () => ({ ConnectChannelButton: () => null }));
vi.mock("@/components/page-state/page-state", () => ({
  PageState: ({ description }: { description?: ReactNode }) =>
    createElement("section", { "data-page-state": "" }, description),
}));
vi.mock("@/components/ui/icon-button", () => ({ IconButton: () => null }));
vi.mock("@/components/ui/segmented-control", () => ({ SegmentedControl: () => null }));
vi.mock("@/components/ui/calendar", () => ({
  Calendar: ({ ISOWeek }: { ISOWeek?: boolean }) =>
    createElement("table", { "data-first-day": ISOWeek ? "monday" : "locale" }),
  focusCalendarDay: () => undefined,
}));
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children),
  PopoverTrigger: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children),
  PopoverContent: ({ children, "aria-label": label }: { children: ReactNode; "aria-label"?: string }) =>
    createElement("div", { "aria-label": label, role: "dialog" }, children),
}));
vi.mock("../../actions", () => ({ readPlannerAction: harness.read, savePlannerAction: vi.fn() }));
vi.mock("../../schedule-actions", () => ({ moveMeetingAction: vi.fn() }));
vi.mock("../../../records/[typeId]/components/record-calendar-view", () => ({
  RecordCalendarView: ({ headingId }: { headingId?: string }) =>
    createElement("section", { "aria-labelledby": headingId, "data-calendar": "" }),
}));
vi.mock("../../../records/[typeId]/components/record-exploration.store", () => ({
  RecordExplorationStore: class {
    pendingBoardOperation = harness.calculating;
    boardOperationCompleted = harness.calculated;
    boardOperationStopped = () => undefined;
    setCalendarTimeZone = () => undefined;
  },
}));
vi.mock("@/components/records/record-operation-progress", () => ({
  RecordOperationProgress: ({ operationId, onCompleted }: { operationId: string; onCompleted: () => void }) =>
    createElement("button", { "data-operation": String(operationId), type: "button", onClick: onCompleted }),
}));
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

function options(savedTimeZone: string | null, calendarIds: string[]): PlannerOptions {
  return {
    model: { types: [], fields: [] } as never,
    config: { sources: [], calendarIds, timeZone: savedTimeZone ?? "UTC", mode: "month" },
    saved: savedTimeZone !== null,
    personalAvailable: false,
    calendars: [],
  };
}

const plannerPage = (savedTimeZone: string | null, calendarIds: string[] = []) =>
  createElement(PlannerPageView, {
    options: options(savedTimeZone, calendarIds),
    booking: { status: "unavailable", reason: "locked" },
    bookingRequested: false,
  });

async function openedMonth(savedTimeZone: string | null, calendarIds: string[] = []) {
  await act(async () => {
    root.render(plannerPage(savedTimeZone, calendarIds));
    await Promise.resolve();
  });
  return host.querySelector("[data-planner-jump]")?.textContent;
}

function drawEveryStepInAFrameOfItsOwn() {
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 10));
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  onTestFinished(() => {
    clock.mockRestore();
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  harness.read.mockReset();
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

  async function openedSources(types: { id: string; archived: boolean }[]) {
    harness.browserTimeZone.mockReturnValue("Europe/Berlin");
    const page = plannerPage("America/New_York");
    const fields = types.length ? [{ id: "field-1", typeId: "type-1", valueType: "date", archived: false }] : [];
    page.props.options.model = { types, fields } as never;
    await act(async () => {
      root.render(page);
      await Promise.resolve();
    });
    act(() => host.querySelector<HTMLButtonElement>("[data-planner-time-zone]")?.click());
  }

  it.each([
    ["that a date field is missing while no list has one", [], false, "Planner.noDateField"],
    [
      "the same for a date field of a list that is gone",
      [{ id: "type-1", archived: true }],
      false,
      "Planner.noDateField",
    ],
    ["to choose dates once a list has a date field", [{ id: "type-1", archived: false }], true, "Planner.noSources"],
  ])("says %s", async (_title, types, offered, words) => {
    await openedSources(types);

    const add = [...host.querySelectorAll("button")].find((button) => button.textContent === "Planner.addSource");
    expect(add?.disabled).toBe(!offered);
    expect(host.textContent).toContain(words);
    expect(host.querySelector("[data-page-state]")?.textContent).toContain(offered ? "Planner.emptyBody" : words);
  });

  it.each([
    ["leads to the data model for a person who may change it", true, ["/configure", "/configure"]],
    ["names the data model without a link for everybody else", false, []],
  ])("%s", async (_title, canManageSchema, links) => {
    harness.rootStore.recordWorkspaceStore.navigation = { canManageSchema };
    onTestFinished(() => {
      harness.rootStore.recordWorkspaceStore.navigation = { canManageSchema: true };
    });
    await openedSources([]);

    expect(host.querySelector("[data-page-state]")?.textContent).toBe("Planner.noDateField data model");
    expect([...host.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual(links);
  });

  it.each(["Europe/Berlin", null])("names no zone when the saved one is %s, as on the computer", async (saved) => {
    harness.browserTimeZone.mockReturnValue("Europe/Berlin");
    await openedMonth(saved);

    expect(host.querySelector("[data-planner-time-zone]")).toBeNull();
  });

  it("names no zone for a moment either while it takes over the one of the computer", async () => {
    harness.browserTimeZone.mockReturnValue("Europe/Berlin");
    const frames: boolean[] = [];
    const drawing = new MutationObserver(() => frames.push(host.querySelector("[data-planner-time-zone]") !== null));
    drawing.observe(host, { childList: true, subtree: true });
    drawEveryStepInAFrameOfItsOwn();

    root.render(plannerPage(null));
    await vi.waitFor(() => expect(harness.read.mock.lastCall?.[0].config.timeZone).toBe("Europe/Berlin"));

    expect(frames.length).toBeGreaterThan(0);
    expect(frames).not.toContain(true);
  });

  it("names the calendar after the span its header shows", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T09:00:00.000Z") });
    harness.browserTimeZone.mockReturnValue("Europe/Berlin");
    await openedMonth("Europe/Berlin", ["calendar-1"]);
    const calendar = await vi.waitFor(() => {
      const shown = host.querySelector("[data-calendar]");
      if (!shown) throw new Error("The calendar is still loading");
      return shown;
    });

    const heading = document.getElementById(calendar.getAttribute("aria-labelledby") ?? "");
    expect(heading?.tagName).toBe("H2");
    expect(heading?.textContent).toBe("January 2027");
  });

  it("names the choice of a date and begins its week on the day the calendar begins with", async () => {
    harness.browserTimeZone.mockReturnValue("Europe/Berlin");
    await openedMonth("Europe/Berlin");

    const choice = host.querySelector('[role="dialog"]:has([data-first-day])');
    expect(choice?.getAttribute("aria-label")).toBe("Common.inputs.datePlaceholder");
    expect(choice?.querySelector("[data-first-day]")?.getAttribute("data-first-day")).toBe("monday");
  });

  it.each([
    ["follows the calculation that a moved entry has started", "operation-1"],
    ["shows no calculation when none is running", null],
  ])("%s", async (_title, calculating) => {
    harness.calculating = calculating;
    harness.calculated.mockReset();
    const source = { id: "source-1", typeId: "type-1", calendar: { startFieldId: "field-1" } };
    const presentation = { model: { types: [], fields: [] }, result: { items: [], calendarRange: null } };
    harness.read.mockResolvedValue({
      ok: true,
      data: { sources: [{ status: "ready", source, presentation }], events: [], personalTruncated: false },
    });
    await openedMonth("Europe/Berlin");

    const progress = host.querySelector<HTMLElement>("[data-operation]");
    expect(progress?.dataset.operation).toBe(calculating ?? undefined);
    act(() => progress?.click());
    expect(harness.calculated).toHaveBeenCalledTimes(calculating ? 1 : 0);
  });
});
