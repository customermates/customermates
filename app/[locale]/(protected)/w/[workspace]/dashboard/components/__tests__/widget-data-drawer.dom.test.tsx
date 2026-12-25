import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { WidgetDataSelection } from "../widget-data-drawer";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  changed: null as (() => Promise<void>) | null,
  readWidget: vi.fn(),
  report: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => {
  const recordWorkspaceStore = {
    subscribe: (listener: () => Promise<void>) => {
      harness.changed = listener;
      return () => undefined;
    },
  };
  return { useRootStore: () => ({ recordWorkspaceStore }) };
});
vi.mock("@/core/errors/report-application-error", () => ({
  captureApplicationError: harness.report,
  runUserAction: (action: () => unknown) => void action(),
}));
vi.mock("@/components/records/scoped-records-sheet", () => ({
  ScopedRecordsSheet: ({ lead }: { lead?: ReactNode }) => <div>{lead}</div>,
}));
vi.mock("../../actions", () => ({ getWidgetByIdAction: harness.readWidget }));
vi.mock("../record-widget-chart", () => ({ RecordWidgetChart: () => <p data-chart="" /> }));
vi.mock("../calendar-widget-month", () => ({ CalendarWidgetMonth: () => <p data-chart="" /> }));
vi.mock("../widget-card", () => ({ readCalendarWindow: vi.fn() }));

import { WidgetDataDrawer } from "../widget-data-drawer";

const MEASURE = {
  id: "widget",
  name: "Deals",
  kind: "chart",
  displayOptions: { displayType: "verticalBarChart" },
  measure: { source: { typeId: "deal" } },
};
const CALENDAR = {
  id: "widget",
  name: "Due dates",
  kind: "calendar",
  status: "unavailable",
  data: null,
  fields: [],
  displayOptions: {},
  calendarQuery: { layout: "month", dateFieldId: "due", source: { typeId: "deal" } },
};

let host: HTMLDivElement;
let root: Root;

const chart = () => host.querySelector("[data-chart]");
const retry = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "ErrorCard.retry");
const pressRetry = () =>
  act(async () => {
    retry()?.click();
    await Promise.resolve();
  });

function open(selection: unknown) {
  act(() =>
    root.render(
      <WidgetDataDrawer
        open
        selection={selection as WidgetDataSelection}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        onSelect={vi.fn()}
        onSelectDay={vi.fn()}
      />,
    ),
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a chart in the drawer that could not be read", () => {
  it("offers to try again and shows the chart when that works", async () => {
    open({ kind: "measure", widget: MEASURE, group: null, label: null, opener: null });
    expect(chart()).not.toBeNull();

    harness.readWidget.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await harness.changed?.();
    });
    expect(chart()).toBeNull();

    harness.readWidget.mockResolvedValueOnce({ ok: true, data: MEASURE });
    await pressRetry();
    expect(harness.readWidget).toHaveBeenCalledTimes(2);
    expect(chart()).not.toBeNull();
    expect(retry()).toBeUndefined();
  });

  it("does the same for the month of a calendar", async () => {
    open({ kind: "calendarDay", widget: CALENDAR, date: "2026-11-02", label: "2 November", opener: null });
    expect(chart()).toBeNull();

    harness.readWidget.mockResolvedValueOnce({ ok: true, data: { ...CALENDAR, status: "ready", data: {} } });
    await pressRetry();
    expect(chart()).not.toBeNull();
  });
});
