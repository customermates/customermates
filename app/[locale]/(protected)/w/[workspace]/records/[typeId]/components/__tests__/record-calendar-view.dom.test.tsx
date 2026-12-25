import type { DragEndEvent, DragMoveEvent, DragStartEvent } from "@dnd-kit/core";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { RecordRow } from "@/features/records/record-presentation";
import type { RecordsStore } from "../records.store";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spy = vi.hoisted(() => ({
  onDragStart: undefined as ((event: DragStartEvent) => void) | undefined,
  onDragEnd: undefined as ((event: DragEndEvent) => void) | undefined,
  onDragMove: undefined as ((event: DragMoveEvent) => void) | undefined,
  onDragCancel: undefined as (() => void) | undefined,
  draggables: [] as { id: string; disabled: boolean }[],
  droppables: [] as { id: string; disabled: boolean }[],
  wide: true,
}));

vi.mock("mobx-react-lite", () => ({ observer: <T,>(component: T) => component }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => spy.wide }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formattingLocale: "en-GB", formatNumber: String }),
}));
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  PopoverTrigger: ({ children }: { children: ReactNode }) => children,
  PopoverContent: () => null,
  PopoverHeader: ({ children }: { children: ReactNode }) => children,
  PopoverTitle: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/ui/segmented-control", () => ({
  SegmentedControl: ({ items }: { items: { value: string }[] }) =>
    createElement("div", { "data-modes": items.map((item) => item.value).join(",") }),
}));
vi.mock("@dnd-kit/core", () => ({
  DndContext: ({
    children,
    onDragStart,
    onDragEnd,
    onDragMove,
    onDragCancel,
  }: {
    children: ReactNode;
    onDragStart: (event: DragStartEvent) => void;
    onDragEnd: (event: DragEndEvent) => void;
    onDragMove: (event: DragMoveEvent) => void;
    onDragCancel: () => void;
  }) => {
    spy.onDragStart = onDragStart;
    spy.onDragEnd = onDragEnd;
    spy.onDragMove = onDragMove;
    spy.onDragCancel = onDragCancel;
    return createElement("div", null, children);
  },
  DragOverlay: ({ children }: { children?: ReactNode }) => children ?? null,
  KeyboardSensor: function KeyboardSensor() {},
  MouseSensor: function MouseSensor() {},
  TouchSensor: function TouchSensor() {},
  closestCenter: () => [],
  pointerWithin: () => [],
  useSensor: () => ({}),
  useSensors: (...sensors: unknown[]) => sensors,
  useDraggable: ({ id, disabled }: { id: string; disabled?: boolean }) => {
    spy.draggables.push({ id, disabled: Boolean(disabled) });
    return {
      attributes: { "aria-disabled": Boolean(disabled), "aria-roledescription": "draggable" },
      listeners: {},
      setNodeRef: () => undefined,
      isDragging: false,
    };
  },
  useDroppable: ({ id, disabled }: { id: string; disabled?: boolean }) => {
    spy.droppables.push({ id, disabled: Boolean(disabled) });
    return { setNodeRef: () => undefined, isOver: false };
  },
}));

import { CalendarDrag, useCalendarEntryButton } from "../record-calendar-drag";
import { RecordCalendarView } from "../record-calendar-view";

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected the element to be rendered");
  return value;
}

const field = (id: string, valueType: "date" | "dateTime" | "select") => ({
  id,
  typeId: "deal",
  valueType,
  multiple: false,
  archived: false,
  label: id,
  options: valueType === "select" ? [{ id: "won", label: "Won", color: "success", attributes: [] }] : [],
});

function row(id: string, date: string): RecordRow {
  return {
    id,
    fields: [
      { fieldId: "close", result: { state: "value", value: { kind: "date", value: date } } },
      { fieldId: "stage", result: { state: "value", value: { kind: "select", value: "won" } } },
    ],
  } as unknown as RecordRow;
}

type FakeStore = Partial<RecordsStore> & { moveCalendarRecord: ReturnType<typeof vi.fn> };

function fakeStore(overrides: Partial<FakeStore> = {}): FakeStore {
  const items = [
    row("a", "2026-10-16"),
    row("b", "2026-10-16"),
    row("c", "2026-10-16"),
    row("d", "2026-10-16"),
    row("e", "2026-10-20"),
  ];
  return {
    items,
    calendar: { dateFieldId: "close", colorFieldId: "stage", mode: "month" },
    calendarFields: { start: field("close", "date"), end: null, color: field("stage", "select") } as never,
    calendarWindow: { from: "2026-09-28", to: "2026-11-01", timeZone: "Europe/Berlin" },
    calendarRange: { from: "2026-09-28", to: "2026-11-01", total: 5, truncated: false },
    calendarMode: "month",
    calendarFocusDate: "2026-10-18",
    calendarResultSeq: 1,
    isRefreshing: false,
    canMoveCalendarRecord: (record: RecordRow) => record.id !== "e",
    canResizeCalendarRecord: () => false,
    moveCalendarRecord: vi.fn().mockResolvedValue({ saved: true }),
    canCreateCalendarRecord: true,
    createCalendarRecord: vi.fn(),
    setCalendarDisplayMode: vi.fn(),
    setCalendarAnchor: vi.fn(),
    setViewOptions: vi.fn(),
    refreshQuery: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as FakeStore;
}

const roots = new Set<Root>();

function mount(element: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.add(root);
  act(() => root.render(element));
  return host;
}

function render(store: FakeStore, onOpenRecord = vi.fn()) {
  const host = mount(
    createElement(RecordCalendarView, {
      store: store as unknown as RecordsStore,
      recordName: (record: RecordRow) => `Deal ${record.id}`,
      onOpenRecord,
    }),
  );
  return { host, onOpenRecord };
}

function EntryButton({
  store,
  recordId,
  onOpen,
}: {
  store: FakeStore;
  recordId: string;
  onOpen: (record: { id: string }) => void;
}) {
  const { props } = useCalendarEntryButton({
    store: store as unknown as RecordsStore,
    recordId,
    id: `${recordId}:2026-10-16`,
    day: "2026-10-16",
    label: recordId,
    onOpen: () => onOpen({ id: recordId }),
  });
  return <div {...props} data-calendar-entry={recordId} />;
}

function renderEntryButtons(store: FakeStore, onOpenRecord = vi.fn()) {
  const host = mount(
    <CalendarDrag items={[]} store={store as unknown as RecordsStore} timeZone="Europe/Berlin">
      <div data-calendar-day="2026-10-16">
        <EntryButton recordId="a" store={store} onOpen={onOpenRecord} />

        <EntryButton recordId="b" store={store} onOpen={onOpenRecord} />
      </div>
    </CalendarDrag>,
  );
  return { host, onOpenRecord };
}

const clickEntry = (host: HTMLElement, recordId: string) =>
  act(() => must(host.querySelector<HTMLElement>(`[data-calendar-entry="${recordId}"]`)).click());

const openedRecords = (onOpenRecord: ReturnType<typeof vi.fn>) =>
  onOpenRecord.mock.calls.map(([record]) => (record as { id: string }).id);

function rangeStore(start: string, end: string, overrides: Partial<FakeStore> = {}) {
  return fakeStore({
    items: [
      {
        id: "r",
        fields: [
          { fieldId: "close", result: { state: "value", value: { kind: "date", value: start } } },
          { fieldId: "finish", result: { state: "value", value: { kind: "date", value: end } } },
        ],
      } as unknown as RecordRow,
    ],
    calendarFields: { start: field("close", "date"), end: field("finish", "date"), color: null } as never,
    canResizeCalendarRecord: () => true,
    ...overrides,
  });
}

function grabAt(host: HTMLElement, day: string, recordId = "r") {
  const cell = must(host.querySelector<HTMLElement>(`[data-calendar-day="${day}"]`));
  Object.defineProperty(document, "elementsFromPoint", {
    configurable: true,
    value: vi.fn(() => [must(host.querySelector(`[data-calendar-entry="${recordId}"]`)), cell, document.body]),
  });
  return new MouseEvent("mousedown", { clientX: 40, clientY: 40 });
}

const move = (days: number) => ({ edge: "move", days, minutes: 0 });

const reached = (day: string, reportedBefore = day) => ({
  collisions: [{ id: day }],
  over: { id: reportedBefore, data: { current: { date: reportedBefore } } },
});

async function drag(activatorEvent: Event, day: string, drop: string, edge = "move", recordId = "r") {
  const active = { id: `${recordId}:${day}:${edge}`, data: { current: { recordId, edge, day } } };
  await act(async () => {
    spy.onDragStart?.({ active, activatorEvent } as unknown as DragStartEvent);
    await Promise.resolve();
    spy.onDragEnd?.({ active, activatorEvent, ...reached(drop) } as unknown as DragEndEvent);
  });
}

beforeEach(() => {
  spy.onDragStart = undefined;
  spy.onDragEnd = undefined;
  spy.onDragMove = undefined;
  spy.onDragCancel = undefined;
  spy.draggables = [];
  spy.droppables = [];
  spy.wide = true;
});

afterEach(() => {
  Reflect.deleteProperty(document, "elementsFromPoint");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const root of roots) act(() => root.unmount());
  roots.clear();
  document.body.replaceChildren();
});

describe("record calendar view", () => {
  it("draws the month with three records per day and a +N more control", () => {
    const { host } = render(fakeStore());
    expect(host.querySelectorAll("[data-calendar-day]")).toHaveLength(35);
    const placed = [...host.querySelectorAll("[data-calendar-entry]")].map((entry) => [
      entry.getAttribute("data-calendar-entry"),
      entry.getAttribute("data-calendar-entry-start"),
    ]);
    expect(placed).toEqual([
      ["a", "2026-10-16"],
      ["b", "2026-10-16"],
      ["c", "2026-10-16"],
      ["e", "2026-10-20"],
    ]);
    expect(host.querySelector('[data-calendar-more="2026-10-16"]')?.textContent).toBe("DataView.calendar.more:1");
    expect(host.querySelector('[data-calendar-entry="a"]')?.getAttribute("style")).toContain("var(--success) 20%");
    expect(host.querySelector("[data-modes]")?.getAttribute("data-modes")).toBe("month,week,agenda");
  });

  it("moves a record to the day it is dropped on through the store", async () => {
    const store = fakeStore();
    render(store);
    expect(spy.droppables.every((droppable) => !droppable.disabled)).toBe(true);
    await act(async () => {
      await Promise.resolve();
      spy.onDragEnd?.({
        active: { id: "a:2026-10-16:move", data: { current: { recordId: "a", edge: "move", day: "2026-10-16" } } },
        ...reached("2026-10-22"),
      } as unknown as DragEndEvent);
    });
    expect(store.moveCalendarRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), move(6));
  });

  it("ignores a drop on the same day and keeps read-only records out of drag and drop", async () => {
    const store = fakeStore();
    const { host, onOpenRecord } = render(store);
    await act(async () => {
      await Promise.resolve();
      spy.onDragEnd?.({
        active: { id: "a:2026-10-16:move", data: { current: { recordId: "a", edge: "move", day: "2026-10-16" } } },
        ...reached("2026-10-16"),
      } as unknown as DragEndEvent);
    });
    expect(store.moveCalendarRecord).not.toHaveBeenCalled();
    expect(spy.draggables.find((draggable) => draggable.id.startsWith("e:"))?.disabled).toBe(true);
    const readOnly = must(host.querySelector<HTMLElement>('[data-calendar-entry="e"]'));
    expect(readOnly.hasAttribute("aria-disabled")).toBe(false);
    act(() => readOnly.click());
    expect(onOpenRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "e" }), readOnly);
  });

  it.each([
    { name: "the month", show: render },
    { name: "the shared entry button", show: renderEntryButtons },
  ])("$name opens another entry right after a drop, and the dropped one 300 ms later", async ({ show }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { host, onOpenRecord } = show(fakeStore());

    await drag(grabAt(host, "2026-10-16", "a"), "2026-10-16", "2026-10-22", "move", "a");
    clickEntry(host, "b");
    expect(openedRecords(onOpenRecord)).toEqual(["b"]);

    vi.advanceTimersByTime(299);
    clickEntry(host, "a");
    expect(openedRecords(onOpenRecord)).toEqual(["b"]);

    vi.advanceTimersByTime(1);
    clickEntry(host, "a");
    expect(openedRecords(onOpenRecord)).toEqual(["b", "a"]);
  });

  it("keeps an entry closed right after its move was cancelled", () => {
    const { host, onOpenRecord } = render(fakeStore());
    const active = { id: "a:2026-10-16:move", data: { current: { recordId: "a", edge: "move", day: "2026-10-16" } } };
    const activatorEvent = grabAt(host, "2026-10-16", "a");

    act(() => spy.onDragStart?.({ active, activatorEvent } as unknown as DragStartEvent));
    act(() => spy.onDragCancel?.());
    clickEntry(host, "a");

    expect(onOpenRecord).not.toHaveBeenCalled();
  });

  it("opens an entry right after it was moved with the keyboard", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const { host, onOpenRecord } = render(fakeStore());

    await drag(new KeyboardEvent("keydown", { code: "Space" }), "2026-10-16", "2026-10-17", "move", "a");
    clickEntry(host, "a");

    expect(openedRecords(onOpenRecord)).toEqual(["a"]);
  });

  it("moves a range by the distance from the day it was grabbed on, not from its first day", async () => {
    const store = rangeStore("2026-10-05", "2026-10-09");
    const { host } = render(store);
    await drag(grabAt(host, "2026-10-09"), "2026-10-05", "2026-10-09");
    expect(store.moveCalendarRecord).not.toHaveBeenCalled();
    await drag(grabAt(host, "2026-10-09"), "2026-10-05", "2026-10-10");
    expect(store.moveCalendarRecord).toHaveBeenLastCalledWith(expect.objectContaining({ id: "r" }), move(1));
    await drag(grabAt(host, "2026-10-08"), "2026-10-05", "2026-10-01");
    expect(store.moveCalendarRecord).toHaveBeenLastCalledWith(expect.objectContaining({ id: "r" }), move(-7));
  });

  it.each([
    { name: "has left the page", data: {} },
    { name: "is still on the page", data: { recordId: "r", edge: "move", day: "2026-10-05" } },
  ])("ignores a last movement reported after the drop when the dragged segment $name", async ({ data }) => {
    const store = rangeStore("2026-10-05", "2026-10-09");
    const { host } = render(store);
    const activatorEvent = grabAt(host, "2026-10-09");
    await drag(activatorEvent, "2026-10-05", "2026-10-09");

    act(() =>
      spy.onDragMove?.({
        active: { id: "r:2026-10-05:move", data: { current: data } },
        activatorEvent,
        delta: { x: 0, y: 0 },
        ...reached("2026-10-09"),
      } as never),
    );

    expect(host.querySelector('[data-calendar-entry="r"]')?.getAttribute("data-calendar-entry-start")).toBe(
      "2026-10-05",
    );
  });

  it("shows and saves the day that was reached last, which the library names in over one report later", async () => {
    const store = rangeStore("2026-10-05", "2026-10-06");
    const { host } = render(store);
    const last = {
      active: { id: "r:2026-10-05:move", data: { current: { recordId: "r", edge: "move", day: "2026-10-05" } } },
      activatorEvent: grabAt(host, "2026-10-05"),
      delta: { x: 0, y: 0 },
      ...reached("2026-10-09", "2026-10-07"),
    };

    act(() => {
      spy.onDragStart?.(last as never);
      spy.onDragMove?.(last as never);
    });
    expect(host.querySelector('[data-calendar-entry="r"]')?.getAttribute("data-calendar-entry-start")).toBe(
      "2026-10-09",
    );

    await act(async () => {
      spy.onDragEnd?.(last as never);
      await Promise.resolve();
    });
    expect(store.moveCalendarRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "r" }), move(4));
  });

  it("moves a range that continues from an earlier week by the grabbed day of its later segment", async () => {
    const store = rangeStore("2026-10-08", "2026-10-14");
    const { host } = render(store);
    await drag(grabAt(host, "2026-10-14"), "2026-10-12", "2026-10-16");
    expect(store.moveCalendarRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "r" }), move(2));
  });

  it("moves a range picked up with the keyboard from the day its segment starts", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const store = rangeStore("2026-10-05", "2026-10-09");
    render(store);
    await drag(new KeyboardEvent("keydown", { code: "Space" }), "2026-10-05", "2026-10-07");
    expect(store.moveCalendarRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "r" }), move(2));
  });

  it.each([
    { name: "keeps the focus on an entry moved with the keyboard", goesOn: false },
    { name: "leaves the focus in a field somebody has gone on to while the move is saved", goesOn: true },
  ])("$name", async ({ goesOn }) => {
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    vi.stubGlobal("ResizeObserver", function ResizeObserver() {
      return { observe: () => undefined, unobserve: () => undefined, disconnect: () => undefined };
    });
    let settle: (value: { saved: boolean }) => void = () => undefined;
    const store = rangeStore("2026-10-05", "2026-10-06", {
      moveCalendarRecord: vi.fn(() => new Promise<{ saved: boolean }>((resolve) => (settle = resolve))),
    });
    const { host } = render(store);
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    const entry = () => must(host.querySelector<HTMLElement>('[data-calendar-entry="r"]'));
    act(() => entry().focus());
    await drag(new KeyboardEvent("keydown", { code: "Space" }), "2026-10-05", "2026-10-07");
    if (goesOn) act(() => elsewhere.focus());
    else act(() => (document.activeElement as HTMLElement).blur());

    await act(async () => {
      settle({ saved: true });
      await Promise.resolve();
    });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

    expect(document.activeElement).toBe(goesOn ? elsewhere : entry());
  });

  it("resizes a range from either edge, previews the new dates and saves even after the dragged segment re-rendered", async () => {
    let settle: (value: { saved: boolean }) => void = () => undefined;
    const store = rangeStore("2026-10-05", "2026-10-07", {
      moveCalendarRecord: vi.fn(() => new Promise<{ saved: boolean }>((resolve) => (settle = resolve))),
    });
    const { host } = render(store);
    expect(host.querySelectorAll('[data-calendar-resize="start"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-calendar-resize="end"]')).toHaveLength(1);
    const activatorEvent = grabAt(host, "2026-10-07");
    const active = { id: "r:2026-10-07:end", data: { current: { recordId: "r", edge: "end", day: "2026-10-07" } } };
    await act(async () => {
      spy.onDragStart?.({ active, activatorEvent } as unknown as DragStartEvent);
      spy.onDragMove?.({ active, activatorEvent, delta: { x: 0, y: 0 }, ...reached("2026-10-09") } as never);
      await Promise.resolve();
    });
    expect(host.querySelector('[data-calendar-entry="r"]')?.getAttribute("data-calendar-entry-end")).toBe("2026-10-09");
    await act(async () => {
      spy.onDragEnd?.({
        active: { id: active.id, data: { current: undefined } },
        activatorEvent,
        delta: { x: 0, y: 0 },
        ...reached("2026-10-09"),
      } as never);
      await Promise.resolve();
    });
    expect(store.moveCalendarRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "r" }), {
      edge: "end",
      days: 2,
      minutes: 0,
    });
    expect(host.querySelector('[data-calendar-entry="r"]')?.getAttribute("data-calendar-entry-end")).toBe("2026-10-09");
    await act(async () => {
      settle({ saved: false });
      await Promise.resolve();
    });
    expect(host.querySelector('[data-calendar-entry="r"]')?.getAttribute("data-calendar-entry-end")).toBe("2026-10-07");
    await drag(grabAt(host, "2026-10-05"), "2026-10-05", "2026-10-03", "start");
    expect(store.moveCalendarRecord).toHaveBeenLastCalledWith(expect.objectContaining({ id: "r" }), {
      edge: "start",
      days: -2,
      minutes: 0,
    });
  });

  it("creates a record on a day from its add button or a double click on the empty cell", () => {
    const store = fakeStore();
    const { host } = render(store);
    const cell = must(host.querySelector<HTMLElement>('[data-calendar-day="2026-10-21"]'));
    act(() => must(cell.querySelector("button")).click());
    expect(store.createCalendarRecord).toHaveBeenLastCalledWith("2026-10-21", null, cell);
    act(() => {
      cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(store.createCalendarRecord).toHaveBeenCalledTimes(2);
  });

  it("shows a timed entry's start time only on its first agenda day", () => {
    spy.wide = false;
    const store = fakeStore({
      items: [
        {
          id: "t",
          fields: [
            { fieldId: "at", result: { state: "value", value: { kind: "dateTime", value: "2026-10-16T07:00:00Z" } } },
            {
              fieldId: "until",
              result: { state: "value", value: { kind: "dateTime", value: "2026-10-18T09:00:00Z" } },
            },
          ],
        } as unknown as RecordRow,
      ],
      calendar: { dateFieldId: "at", endDateFieldId: "until", mode: "agenda" },
      calendarFields: { start: field("at", "dateTime"), end: field("until", "dateTime"), color: null } as never,
      calendarMode: "agenda",
      calendarWindow: { from: "2026-10-01", to: "2026-10-31", timeZone: "Europe/Berlin" },
      calendarRange: { from: "2026-10-01", to: "2026-10-31", total: 1, truncated: false },
    });
    const { host } = render(store);
    const days = [...host.querySelectorAll("[data-calendar-agenda-day]")].map((day) => [
      day.getAttribute("data-calendar-agenda-day"),
      day.querySelector("[data-calendar-entry]")?.textContent,
    ]);
    expect(days).toEqual([
      ["2026-10-16", "9:00Deal t"],
      ["2026-10-17", "Deal t"],
      ["2026-10-18", "Deal t"],
    ]);
  });

  it("shows the agenda on phones and a notice when the window holds more records than it shows", () => {
    spy.wide = false;
    const store = fakeStore({
      calendarMode: "agenda",
      calendarWindow: { from: "2026-10-01", to: "2026-10-31", timeZone: "Europe/Berlin" },
      calendarRange: { from: "2026-10-01", to: "2026-10-31", total: 900, truncated: true },
    });
    const { host } = render(store);
    expect(store.setCalendarDisplayMode).toHaveBeenCalledWith("agenda");
    expect(host.querySelector("[data-modes]")).toBeNull();
    expect(
      [...host.querySelectorAll("[data-calendar-agenda-day]")].map((day) =>
        day.getAttribute("data-calendar-agenda-day"),
      ),
    ).toEqual(["2026-10-16", "2026-10-20"]);
    expect(host.querySelector("[data-calendar-truncated]")?.textContent).toBe("DataView.calendar.truncated:5,900");
    expect(spy.droppables).toEqual([]);
  });

  it("asks for the calendar window when the loaded records belong to another range", () => {
    const store = fakeStore({ calendarRange: null });
    render(store);
    expect(store.refreshQuery).toHaveBeenCalledOnce();
  });

  it("says the day of a cell, which only a cell with a role does", () => {
    const { host } = render(fakeStore());

    const day = must(host.querySelector<HTMLElement>('[data-calendar-day="2026-10-21"]'));
    expect(day.getAttribute("role")).toBe("group");
    expect(day.getAttribute("aria-label")).toContain("21");
  });

  it("writes the span once: in its own header, or in the heading of the page around it", () => {
    const own = render(fakeStore()).host;
    expect(own.querySelectorAll("h2")).toHaveLength(1);
    expect(must(own.querySelector("section")).getAttribute("aria-labelledby")).toBe(own.querySelector("h2")?.id);

    const inPage = mount(
      createElement(RecordCalendarView, {
        headingId: "span-of-the-page",
        store: fakeStore() as unknown as RecordsStore,
        recordName: (record: RecordRow) => record.id,
        onOpenRecord: vi.fn(),
      }),
    );
    expect(inPage.querySelectorAll("h2")).toHaveLength(0);
    expect(must(inPage.querySelector("section")).getAttribute("aria-labelledby")).toBe("span-of-the-page");
  });

  it("steps by month and returns to today", () => {
    const store = fakeStore();
    const { host } = render(store);
    act(() => must(host.querySelector<HTMLElement>('[aria-label="DataView.calendar.nextMonth"]')).click());
    expect(store.setCalendarAnchor).toHaveBeenCalledWith("2026-11-18");
    act(() => must(host.querySelector<HTMLElement>('[aria-label="DataView.calendar.previousMonth"]')).click());
    expect(store.setCalendarAnchor).toHaveBeenCalledWith("2026-09-18");
  });
});
