import { z } from "zod";

import type { WidgetLayout } from "./widget-display.schema";

import { DisplayType } from "./widget-display.schema";

const WIDGET_GRID_COLUMNS = 12;
export const WIDGET_GRID_BREAKPOINT_COLUMNS = { xs: 2, sm: 4, md: 8, lg: WIDGET_GRID_COLUMNS } as const;
export const WIDGET_GRID_ROW_HEIGHT = 54;
export const WIDGET_GRID_MARGIN = 12;
const WIDGET_GRID_MAX_HEIGHT = 24;
export const WIDGET_GRID_MAX_ROW = 1000;

type WidgetKindName = "chart" | "activityTimeline" | "calendar" | "map";
export type GridRect = { x: number; y: number; w: number; h: number };
type PlacedRect = GridRect & { id: string };

export const WidgetPlacementSchema = z
  .object({
    x: z
      .number()
      .int()
      .min(0)
      .max(WIDGET_GRID_COLUMNS - 1)
      .describe("Column, 0 to 11, from the left edge."),
    y: z
      .number()
      .int()
      .min(0)
      .max(WIDGET_GRID_MAX_ROW)
      .describe("Row from the top. Widgets float up into empty rows above them, as on the dashboard."),
    w: z.number().int().min(1).max(WIDGET_GRID_COLUMNS).describe("Width in columns, 1 to 12."),
    h: z
      .number()
      .int()
      .min(1)
      .max(WIDGET_GRID_MAX_HEIGHT)
      .describe(
        `Height in rows of ${WIDGET_GRID_ROW_HEIGHT} px with ${WIDGET_GRID_MARGIN} px gaps, 1 to ${WIDGET_GRID_MAX_HEIGHT}.`,
      ),
  })
  .strict()
  .refine((value) => value.x + value.w <= WIDGET_GRID_COLUMNS, {
    path: ["w"],
    message: `The widget must fit the ${WIDGET_GRID_COLUMNS}-column grid: x + w can be at most ${WIDGET_GRID_COLUMNS}.`,
  })
  .describe(
    "Optional position and size on the 12-column desktop grid. Omit it to keep the current position on update or to place a new widget in the first free spot. It must not overlap another widget.",
  );
export type WidgetPlacement = z.infer<typeof WidgetPlacementSchema>;

const WIDGET_MINIMUM_SIZE: Record<WidgetKindName, { w: number; h: number }> = {
  chart: { w: 1, h: 2 },
  activityTimeline: { w: 2, h: 5 },
  calendar: { w: 2, h: 5 },
  map: { w: 3, h: 5 },
};

export function widgetMinimumSize(kind: WidgetKindName, _displayType?: DisplayType): { w: number; h: number } {
  return WIDGET_MINIMUM_SIZE[kind];
}

export type WidgetLayoutGeometry = { w: number; h: number; minW?: number; minH?: number };

export function widgetLayoutGeometry(
  kind: WidgetKindName,
  cols: number,
  persisted?: { w: number; h: number },
  displayType?: DisplayType,
): WidgetLayoutGeometry {
  const minimum = widgetMinimumSize(kind, displayType);
  if (kind === "chart")
    return { w: Math.min(persisted?.w ?? 4, cols), h: Math.max(minimum.h, persisted?.h ?? 6), minH: minimum.h };
  const minW = Math.min(minimum.w, cols);
  const fallbackW = kind === "activityTimeline" ? (cols >= 12 ? 6 : 4) : widgetDefaultSize(kind).w;
  return {
    w: Math.max(minW, Math.min(persisted?.w ?? Math.min(fallbackW, cols), cols)),
    h: Math.max(minimum.h, persisted?.h ?? 6),
    minW,
    minH: minimum.h,
  };
}

export function widgetDefaultSize(kind: WidgetKindName, displayType?: DisplayType): { w: number; h: number } {
  if (kind === "activityTimeline") return { w: 6, h: 6 };
  if (kind === "calendar") return { w: 4, h: 6 };
  if (kind === "map") return { w: 6, h: 6 };
  switch (displayType) {
    case DisplayType.number:
      return { w: 3, h: 2 };
    case DisplayType.areaChart:
      return { w: 6, h: 5 };
    case DisplayType.doughnutChart:
    case DisplayType.radarChart:
      return { w: 3, h: 5 };
    case DisplayType.rankedTable:
    case DisplayType.funnelChart:
    case DisplayType.horizontalBarChart:
    case DisplayType.horizontalBarChartWithLabels:
      return { w: 4, h: 5 };
    case undefined:
      return { w: 4, h: 6 };
    default:
      return { w: 4, h: 5 };
  }
}

export function rectsOverlap(left: GridRect, right: GridRect) {
  return (
    left.x < right.x + right.w && right.x < left.x + left.w && left.y < right.y + right.h && right.y < left.y + left.h
  );
}

export function firstFreeSpot(
  occupied: GridRect[],
  cols: number,
  w: number,
  h: number,
  from = { x: 0, y: 0 },
): { x: number; y: number } {
  const width = Math.min(w, cols);
  for (let y = from.y; ; y++) {
    for (let x = y === from.y ? from.x : 0; x <= cols - width; x++) {
      const candidate = { x, y, w: width, h };
      if (!occupied.some((rect) => rectsOverlap(rect, candidate))) return { x, y };
    }
  }
}

type StoredWidget = { id: string; kind: WidgetKindName; layout: WidgetLayout | null };

function floatUp<T extends GridRect>(rect: T, placed: GridRect[]): T {
  let y = rect.y;
  while (y > 0 && !placed.some((other) => rectsOverlap(other, { ...rect, y: y - 1 }))) y -= 1;
  return { ...rect, y };
}

function pushBelowCollisions(rect: GridRect, placed: GridRect[]): { x: number; y: number } {
  let y = rect.y;
  while (placed.some((other) => rectsOverlap(other, { ...rect, y }))) y += 1;
  return { x: rect.x, y };
}

export function inReadingOrder<T extends GridRect>(rects: readonly T[]): T[] {
  return [...rects].sort((left, right) => left.y - right.y || left.x - right.x);
}

function compactGrid<T extends GridRect>(rects: T[]): T[] {
  const placed: T[] = [];
  for (const rect of inReadingOrder(rects)) placed.push(floatUp(rect, placed));
  return placed;
}

export function settleGrid<T extends GridRect>(kept: readonly T[], others: readonly T[]): T[] {
  const placed = [...kept];
  for (const rect of inReadingOrder(others)) placed.push({ ...rect, ...pushBelowCollisions(rect, placed) });
  return compactGrid(placed);
}

export function occupiedGrid(widgets: StoredWidget[]): PlacedRect[] {
  const placed: PlacedRect[] = [];
  for (const widget of widgets) {
    const saved = widget.layout?.lg;
    const { w, h } = widgetLayoutGeometry(widget.kind, WIDGET_GRID_COLUMNS, saved);
    const spot =
      saved && saved.y !== null && saved.y !== undefined
        ? pushBelowCollisions({ x: Math.min(saved.x, WIDGET_GRID_COLUMNS - w), y: saved.y, w, h }, placed)
        : firstFreeSpot(placed, WIDGET_GRID_COLUMNS, w, h);
    placed.push({ id: widget.id, ...spot, w, h });
  }
  return compactGrid(placed);
}

type PlacementResult =
  | { ok: true; placement: GridRect }
  | { ok: false; reason: "tooSmall" | "overlap"; conflictId?: string };

export function placeWidget(args: {
  id: string;
  kind: WidgetKindName;
  displayType?: DisplayType;
  requested?: WidgetPlacement;
  widgets: StoredWidget[];
}): PlacementResult {
  const others = occupiedGrid(args.widgets.filter((widget) => widget.id !== args.id));
  if (args.requested) {
    const requested = args.requested as GridRect;
    const minimum = widgetMinimumSize(args.kind, args.displayType);
    if (requested.w < minimum.w || requested.h < minimum.h) return { ok: false, reason: "tooSmall" };
    const shown = occupiedGrid(args.widgets).filter((rect) => rect.id !== args.id);
    for (const grid of [shown, others]) {
      if (!grid.some((rect) => rectsOverlap(rect, requested)))
        return { ok: true, placement: floatUp({ ...requested }, grid) };
    }
    const conflict = others.find((rect) => rectsOverlap(rect, requested));
    return { ok: false, reason: "overlap", conflictId: conflict?.id };
  }
  const size = widgetDefaultSize(args.kind, args.displayType);
  return { ok: true, placement: { ...firstFreeSpot(others, WIDGET_GRID_COLUMNS, size.w, size.h), ...size } };
}

export function placeWidgets(args: {
  widgets: StoredWidget[];
  requested: Array<{ id: string; kind: WidgetKindName; placement: GridRect }>;
}): { ok: true } | { ok: false; reason: "tooSmall" | "overlap"; conflictId?: string } {
  for (const { kind, placement } of args.requested) {
    const minimum = widgetMinimumSize(kind);
    if (placement.w < minimum.w || placement.h < minimum.h) return { ok: false, reason: "tooSmall" };
  }
  const moving = new Set(args.requested.map((item) => item.id));
  const others = occupiedGrid(args.widgets).filter((widget) => !moving.has(widget.id));
  for (const [index, item] of args.requested.entries()) {
    const conflict = [
      ...others,
      ...args.requested.slice(index + 1).map(({ id, placement }) => ({ id, ...placement })),
    ].find((rect) => rectsOverlap(rect, item.placement));
    if (conflict) return { ok: false, reason: "overlap", conflictId: conflict.id };
  }
  return { ok: true };
}

type BreakpointItem = { id: string; lg: GridRect; compact: boolean };
type KeptRect = GridRect & { i: string };

const WIDGET_COMPACT_SPAN: Record<number, number> = { 8: 4, 4: 2, 2: 2 };

function narrowSpan(item: BreakpointItem, cols: number): number {
  if (cols >= WIDGET_GRID_COLUMNS) return Math.min(item.lg.w, cols);
  if (item.compact) return WIDGET_COMPACT_SPAN[cols] ?? Math.max(1, Math.round(cols / 2));
  return cols >= 8 && item.lg.w <= WIDGET_GRID_COLUMNS / 2 ? cols / 2 : cols;
}

function stretchRow(row: Array<{ id: string; w: number; h: number }>, cols: number, y: number): PlacedRect[] {
  const height = Math.max(...row.map((item) => item.h));
  const base = Math.floor(cols / row.length);
  const exact = row.every((item) => item.w === row[0].w) && row[0].w * row.length === cols;
  let x = 0;
  return row.map((item, index) => {
    const w = exact ? item.w : index === row.length - 1 ? cols - x : base;
    const rect = { id: item.id, x, y, w, h: height };
    x += w;
    return rect;
  });
}

function readingOrder(left: { x: number; y: number }, right: { x: number; y: number }) {
  return left.y - right.y || left.x - right.x;
}

function standsOver(upper: GridRect | undefined, lower: GridRect | undefined) {
  return upper && lower && upper.y < lower.y && upper.x < lower.x + lower.w && lower.x < upper.x + upper.w;
}

function placeAroundKept(packed: PlacedRect[], items: BreakpointItem[], cols: number, kept: KeptRect[]): PlacedRect[] {
  const desktop = new Map(items.map((item) => [item.id, item.lg]));
  const ordered = [...kept].sort(readingOrder);
  const occupied: GridRect[] = [...kept];
  let from = { x: 0, y: 0 };
  return packed
    .filter((rect) => !kept.some((item) => item.i === rect.id))
    .map((rect) => {
      const over = ordered.filter((item) => standsOver(desktop.get(item.i), desktop.get(rect.id))).at(-1);
      if (over && readingOrder(from, over) < 0) from = over;
      from = firstFreeSpot(occupied, cols, rect.w, rect.h, from);
      const spot = { ...rect, ...from };
      occupied.push(spot);
      return spot;
    });
}

export function packBreakpointLayout(items: BreakpointItem[], cols: number, kept: KeptRect[] = []): PlacedRect[] {
  const ordered = [...items].sort((left, right) => readingOrder(left.lg, right.lg));
  const keptHeights = new Map(kept.map((item) => [item.i, item.h]));
  const placed: PlacedRect[] = [];
  let row: Array<{ id: string; w: number; h: number; compact: boolean }> = [];
  let y = 0;
  const flush = () => {
    if (row.length === 0) return;
    const rects = stretchRow(row, cols, y);
    placed.push(...rects);
    y += rects[0].h;
    row = [];
  };
  for (const item of ordered) {
    const w = Math.min(narrowSpan(item, cols), cols);
    const used = row.reduce((sum, entry) => sum + entry.w, 0);
    if (row.length > 0 && (used + w > cols || row[0].compact !== item.compact)) flush();
    row.push({ id: item.id, w, h: keptHeights.get(item.id) ?? item.lg.h, compact: item.compact });
  }
  flush();
  return kept.length === 0 ? placed : placeAroundKept(placed, items, cols, kept);
}

export function withLargePlacement(id: string, layout: WidgetLayout | null, placement: GridRect): WidgetLayout {
  return { ...(layout ?? {}), lg: { i: id, ...placement } };
}

export const DASHBOARD_METRICS_PER_ROW = 4;
export const DASHBOARD_CHART_HEIGHT = 5;
const DASHBOARD_CHARTS_PER_ROW = 3;

export type DashboardLayoutItem = { metric: boolean; wide?: boolean };

function metricRowSizes(count: number): number[] {
  if (count === 0) return [];
  const rows = Math.ceil(count / DASHBOARD_METRICS_PER_ROW);
  const base = Math.floor(count / rows);
  return Array.from({ length: rows }, (_, index) => base + (index < count % rows ? 1 : 0));
}

function chartRowSizes(count: number): number[] {
  const sizes: number[] = [];
  let left = count;
  while (left > 0) {
    const size = Math.min(DASHBOARD_CHARTS_PER_ROW, left);
    sizes.push(size);
    left -= size;
  }
  if (sizes.length > 1 && sizes.at(-1) === 1) {
    sizes.pop();
    const previous = sizes.pop() ?? 0;
    sizes.push(...(previous === DASHBOARD_CHARTS_PER_ROW ? [2, 2] : [previous + 1]));
  }
  return sizes;
}

export function structuredDashboardLayout(
  items: readonly DashboardLayoutItem[],
  startY = 0,
  metricHeight = widgetDefaultSize("chart", DisplayType.number).h,
  chartHeight = DASHBOARD_CHART_HEIGHT,
): GridRect[] {
  const layouts: GridRect[] = [];
  let y = startY;
  const metrics = items.flatMap((item, index) => (item.metric ? [index] : []));
  let next = 0;
  for (const size of metricRowSizes(metrics.length)) {
    const w = WIDGET_GRID_COLUMNS / size;
    metrics.slice(next, next + size).forEach((index, column) => {
      layouts[index] = { x: column * w, y, w, h: metricHeight };
    });
    next += size;
    y += metricHeight;
  }
  const slots: GridRect[] = [];
  for (const size of chartRowSizes(items.length - metrics.length)) {
    const w = WIDGET_GRID_COLUMNS / size;
    for (let column = 0; column < size; column++) slots.push({ x: column * w, y, w, h: chartHeight });
    y += chartHeight;
  }
  const charts = items.flatMap((item, index) => (item.metric ? [] : [index]));
  for (const slot of slots) {
    const wideSlot = slot.w >= WIDGET_GRID_COLUMNS / 2;
    const preferred = charts.findIndex((index) => Boolean(items[index].wide) === wideSlot);
    const [index] = charts.splice(preferred === -1 ? 0 : preferred, 1);
    layouts[index] = slot;
  }
  return layouts;
}
