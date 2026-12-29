import type { GridRect } from "./widget-grid";

import { inReadingOrder, rectsOverlap, settleGrid, WIDGET_GRID_MAX_ROW } from "./widget-grid";

const WIDGET_MOVES = {
  moveLeft: { place: "x", size: "w", direction: -1 },
  moveRight: { place: "x", size: "w", direction: 1 },
  moveUp: { place: "y", size: "h", direction: -1 },
  moveDown: { place: "y", size: "h", direction: 1 },
} as const;

type WidgetMove = keyof typeof WIDGET_MOVES;
type WidgetResize = "wider" | "narrower" | "taller" | "shorter";
export type WidgetGridStep = WidgetMove | WidgetResize;

const WIDGET_GRID_STEPS: readonly WidgetGridStep[] = [
  "moveLeft",
  "moveRight",
  "moveUp",
  "moveDown",
  "wider",
  "narrower",
  "taller",
  "shorter",
];

type GridItem = GridRect & { i: string; minW?: number; minH?: number };
type Change<T> = { card: T; swapped: T[] };

export function isWidgetMove(step: WidgetGridStep): step is WidgetMove {
  return step in WIDGET_MOVES;
}

function placesBelow<T extends GridItem>(card: T, others: readonly T[]): Change<T>[] {
  const under = { ...card, y: card.y + card.h, h: Infinity };
  const below = inReadingOrder(others.filter((other) => rectsOverlap(other, under)));
  return below.map(({ y }) => {
    const passed = below.filter((other) => other.y <= y);
    return { card: { ...card, y: Math.max(...passed.map((other) => other.y + other.h)) }, swapped: [] };
  });
}

function moves<T extends GridItem>(card: T, others: readonly T[], step: WidgetMove, cols: number): Change<T>[] {
  if (step === "moveDown") return placesBelow(card, others);
  const { place, size, direction } = WIDGET_MOVES[step];
  const start = card[place];
  const end = start + card[size];
  const strip = { ...card, [place]: direction === -1 ? start - 1 : end, [size]: 1 };
  const swapped = others.filter((other) => rectsOverlap(other, strip));

  if (swapped.length === 0) {
    const fits = place === "x" && start + direction >= 0 && end + direction <= cols;
    return fits ? [{ card: { ...card, x: card.x + direction }, swapped }] : [];
  }

  const from = Math.min(start, ...swapped.map((other) => other[place]));
  const to = Math.max(end, ...swapped.map((other) => other[place] + other[size]));
  if (place === "y") return [{ card: { ...card, y: from }, swapped: [] }];
  return [
    {
      card: { ...card, x: direction === -1 ? from : to - card.w },
      swapped: swapped.map((other) => ({ ...other, x: direction === -1 ? to - other.w : from })),
    },
  ];
}

function resize<T extends GridItem>(card: T, step: WidgetResize, cols: number): T | null {
  switch (step) {
    case "wider":
      if (card.w >= cols) return null;
      return { ...card, w: card.w + 1, x: Math.min(card.x, cols - card.w - 1) };
    case "narrower":
      return card.w > (card.minW ?? 1) ? { ...card, w: card.w - 1 } : null;
    case "taller":
      return card.h < WIDGET_GRID_MAX_ROW ? { ...card, h: card.h + 1 } : null;
    case "shorter":
      return card.h > (card.minH ?? 1) ? { ...card, h: card.h - 1 } : null;
  }
}

function changes<T extends GridItem>(card: T, others: readonly T[], step: WidgetGridStep, cols: number): Change<T>[] {
  if (isWidgetMove(step)) return moves(card, others, step, cols);
  const resized = resize(card, step, cols);
  return resized ? [{ card: resized, swapped: [] }] : [];
}

export function stepWidgetOnGrid<T extends GridItem>(
  layout: readonly T[],
  id: string,
  step: WidgetGridStep,
  cols: number,
): T[] | null {
  const shown = settleGrid([], layout);
  const card = shown.find((item) => item.i === id);
  if (!card) return null;
  const others = shown.filter((item) => item.i !== id);
  for (const changed of changes(card, others, step, cols)) {
    const swapped = new Set(changed.swapped.map((item) => item.i));
    const settled = new Map(
      settleGrid(
        [changed.card, ...changed.swapped],
        others.filter((item) => !swapped.has(item.i)),
      ).map((item) => [item.i, item]),
    );
    if (isWidgetMove(step)) {
      const { place, direction } = WIDGET_MOVES[step];
      const moved = (settled.get(id)?.[place] ?? card[place]) - card[place];
      if (Math.sign(moved) !== direction) continue;
    }
    return layout.flatMap((item) => settled.get(item.i) ?? []);
  }
  return null;
}

export function widgetGridSteps(
  layout: readonly GridItem[],
  id: string,
  cols: number,
): { step: WidgetGridStep; possible: boolean }[] {
  const singleColumn = layout.every((item) => item.w >= cols);
  return WIDGET_GRID_STEPS.filter((step) => !singleColumn || !["moveLeft", "moveRight", "wider"].includes(step)).map(
    (step) => ({ step, possible: stepWidgetOnGrid(layout, id, step, cols) !== null }),
  );
}

export type WidgetGridPlace = {
  column: number;
  columns: number;
  width: number;
  height: number;
  place: number;
  total: number;
};

export function widgetGridPlace(layout: readonly GridItem[], id: string, cols: number): WidgetGridPlace | null {
  const ordered = inReadingOrder(layout);
  const index = ordered.findIndex((item) => item.i === id);
  if (index === -1) return null;
  const { x, w, h } = ordered[index];
  return { column: x + 1, columns: cols, width: w, height: h, place: index + 1, total: ordered.length };
}
