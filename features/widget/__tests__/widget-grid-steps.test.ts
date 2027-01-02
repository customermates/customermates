import { describe, expect, it } from "vitest";

import { rectsOverlap } from "../widget-grid";
import { stepWidgetOnGrid, widgetGridPlace, widgetGridSteps, type WidgetGridStep } from "../widget-grid-steps";

type Item = { i: string; x: number; y: number; w: number; h: number; minW?: number; minH?: number };

const item = (i: string, x: number, y: number, w: number, h: number): Item => ({ i, x, y, w, h });

function after(layout: Item[], id: string, step: WidgetGridStep, cols = 12) {
  const next = stepWidgetOnGrid(layout, id, step, cols);
  return next && Object.fromEntries(next.map(({ i, x, y, w, h }) => [i, [x, y, w, h]]));
}

const figures = [item("a", 0, 0, 3, 2), item("b", 3, 0, 3, 2), item("c", 6, 0, 3, 2), item("d", 9, 0, 3, 2)];

describe("moving a widget by one step", () => {
  it("changes places with the widget beside it, and back again", () => {
    expect(after(figures, "b", "moveRight")).toEqual({
      a: [0, 0, 3, 2],
      b: [6, 0, 3, 2],
      c: [3, 0, 3, 2],
      d: [9, 0, 3, 2],
    });
    const there = stepWidgetOnGrid(figures, "b", "moveRight", 12);
    expect(stepWidgetOnGrid(there ?? [], "b", "moveLeft", 12)).toEqual(figures);
  });

  it("changes places with widgets of another width without a gap or an overlap", () => {
    const row = [item("wide", 0, 0, 8, 5), item("narrow", 8, 0, 4, 5)];
    expect(after(row, "wide", "moveRight")).toEqual({ wide: [4, 0, 8, 5], narrow: [0, 0, 4, 5] });
    expect(after(row, "narrow", "moveLeft")).toEqual({ wide: [4, 0, 8, 5], narrow: [0, 0, 4, 5] });
  });

  it("moves one column where there is room", () => {
    expect(after([item("a", 0, 0, 3, 2)], "a", "moveRight")).toEqual({ a: [1, 0, 3, 2] });
    expect(after([item("a", 9, 0, 3, 2)], "a", "moveRight")).toBeNull();
    expect(after([item("a", 0, 0, 3, 2)], "a", "moveLeft")).toBeNull();
  });

  it("goes above everything it stands below, and below what follows", () => {
    const board = [item("left", 0, 0, 6, 2), item("right", 6, 0, 6, 2), item("chart", 0, 2, 12, 5)];
    const above = { chart: [0, 0, 12, 5], left: [0, 5, 6, 2], right: [6, 5, 6, 2] };
    expect(after(board, "chart", "moveUp")).toEqual(above);
    expect(after(board, "chart", "moveDown")).toBeNull();
    const raised = stepWidgetOnGrid(board, "chart", "moveUp", 12) ?? [];
    expect(raised.map(({ i }) => i)).toEqual(["left", "right", "chart"]);
    expect(stepWidgetOnGrid(raised, "chart", "moveDown", 12)).toEqual(board);
  });

  it("goes below a wide widget on its own and leaves its neighbours where they are", () => {
    const board = [item("left", 0, 0, 4, 2), item("card", 4, 0, 4, 2), item("right", 8, 0, 4, 2)];
    const withChart = [...board, item("chart", 0, 2, 12, 5)];
    const lowered = stepWidgetOnGrid(withChart, "card", "moveDown", 12) ?? [];
    expect(lowered).toEqual([board[0], item("card", 4, 7, 4, 2), board[2], withChart[3]]);
    expect(stepWidgetOnGrid(lowered, "card", "moveUp", 12)).toEqual(withChart);
  });

  it("goes below the next widget in its columns, across the gap a taller neighbour leaves", () => {
    const board = [item("number", 0, 0, 6, 2), item("chart", 6, 0, 6, 5), item("wide", 0, 5, 12, 2)];
    const lowered = stepWidgetOnGrid(board, "number", "moveDown", 12) ?? [];
    expect(lowered).toEqual([item("number", 0, 7, 6, 2), board[1], board[2]]);
    expect(stepWidgetOnGrid(lowered, "number", "moveUp", 12)).toEqual(board);
    expect(after(board, "chart", "moveDown")).toEqual({
      number: [0, 0, 6, 2],
      chart: [6, 4, 6, 5],
      wide: [0, 2, 12, 2],
    });
  });

  it("goes further down where the next widget would only slip into a gap above it", () => {
    const board = [item("tall", 0, 0, 1, 5), item("card", 0, 5, 6, 2), item("small", 3, 7, 3, 1)];
    expect(after(board, "card", "moveDown")).toBeNull();
    expect(after([...board, item("wide", 0, 8, 12, 2)], "card", "moveDown")).toEqual({
      tall: [0, 0, 1, 5],
      card: [0, 7, 6, 2],
      small: [3, 0, 3, 1],
      wide: [0, 5, 12, 2],
    });
  });

  it("starts from the grid as it is drawn, without the empty rows of the saved one", () => {
    expect(after([item("a", 0, 4, 12, 2), item("b", 0, 9, 12, 3)], "b", "moveUp")).toEqual({
      a: [0, 3, 12, 2],
      b: [0, 0, 12, 3],
    });
  });

  it("answers nothing for a widget that is not on the grid", () => {
    expect(after(figures, "gone", "moveLeft")).toBeNull();
  });
});

describe("resizing a widget by one step", () => {
  it("pushes the neighbour below when it grows, as dragging its edge does", () => {
    expect(after([item("a", 0, 0, 6, 2), item("b", 6, 0, 6, 2)], "a", "wider")).toEqual({
      a: [0, 0, 7, 2],
      b: [6, 2, 6, 2],
    });
    expect(after([item("a", 0, 0, 6, 2), item("b", 0, 2, 6, 2)], "a", "taller")).toEqual({
      a: [0, 0, 6, 3],
      b: [0, 3, 6, 2],
    });
  });

  it("grows to the left at the right edge and stops at the whole width", () => {
    expect(after([item("a", 9, 0, 3, 2)], "a", "wider")).toEqual({ a: [8, 0, 4, 2] });
    expect(after([item("a", 0, 0, 12, 2)], "a", "wider")).toBeNull();
  });

  it("keeps the smallest size of a widget", () => {
    const map = { ...item("map", 0, 0, 3, 5), minW: 3, minH: 5 };
    expect(after([map], "map", "narrower")).toBeNull();
    expect(after([map], "map", "shorter")).toBeNull();
    expect(after([item("a", 0, 0, 1, 1)], "a", "narrower")).toBeNull();
    expect(after([{ ...map, w: 4, h: 6 }], "map", "narrower")).toEqual({ map: [0, 0, 3, 6] });
    expect(after([{ ...map, w: 4, h: 6 }], "map", "shorter")).toEqual({ map: [0, 0, 4, 5] });
  });
});

describe("every step on a crowded grid", () => {
  const crowded = [
    item("a", 0, 0, 5, 3),
    item("b", 5, 0, 3, 6),
    item("c", 8, 0, 4, 2),
    item("d", 8, 2, 2, 4),
    item("e", 10, 2, 2, 7),
    item("f", 0, 3, 5, 5),
    item("g", 5, 6, 4, 3),
    item("h", 0, 9, 12, 4),
  ];

  it.each([
    ["a", ["moveRight", "moveDown"]],
    ["b", ["moveLeft", "moveRight", "moveDown"]],
    ["c", ["moveLeft", "moveDown"]],
    ["d", ["moveLeft", "moveRight", "moveUp", "moveDown"]],
    ["e", ["moveLeft", "moveUp", "moveDown"]],
    ["f", ["moveRight", "moveUp", "moveDown"]],
    ["g", ["moveLeft", "moveRight", "moveUp", "moveDown"]],
    ["h", ["moveUp"]],
  ])("lets %s go every way that is open to it", (id, moves) => {
    const possible = widgetGridSteps(crowded, id, 12).filter((entry) => entry.possible);
    expect(possible.map(({ step }) => step).filter((step) => step.startsWith("move"))).toEqual(moves);
  });

  it("takes a widget to the end across a gap and leaves the others where they are", () => {
    expect(stepWidgetOnGrid(crowded, "f", "moveDown", 12)).toEqual(
      crowded.map((entry) => (entry.i === "f" ? { ...entry, y: 13 } : entry)),
    );
  });

  it("leaves no overlap, nothing outside the grid and no widget behind", () => {
    for (const { i } of crowded) {
      for (const { step, possible } of widgetGridSteps(crowded, i, 12)) {
        const next = stepWidgetOnGrid(crowded, i, step, 12);
        expect(next !== null, `${i} ${step}`).toBe(possible);
        if (!next) continue;
        expect(next.map((entry) => entry.i)).toEqual(crowded.map((entry) => entry.i));
        next.forEach((left, index) => {
          expect(left.x >= 0 && left.y >= 0 && left.x + left.w <= 12, `${i} ${step}: ${left.i}`).toBe(true);
          for (const right of next.slice(index + 1))
            expect(rectsOverlap(left, right), `${i} ${step}: ${left.i} and ${right.i}`).toBe(false);
        });
      }
    }
  });
});

describe("the steps a menu offers", () => {
  const offered = (layout: Item[], id: string, cols: number) =>
    widgetGridSteps(layout, id, cols).map(({ step, possible }) => `${step}${possible ? "" : " (disabled)"}`);

  it("keeps a step that does nothing here as disabled", () => {
    expect(offered(figures, "a", 12)).toEqual([
      "moveLeft (disabled)",
      "moveRight",
      "moveUp (disabled)",
      "moveDown (disabled)",
      "wider",
      "narrower",
      "taller",
      "shorter",
    ]);
  });

  it("leaves out sideways steps where the widgets stand in one column", () => {
    const phone = [item("a", 0, 0, 2, 2), item("b", 0, 2, 2, 5)];
    expect(offered(phone, "a", 2)).toEqual(["moveUp (disabled)", "moveDown", "narrower", "taller", "shorter"]);
    expect(offered([{ ...phone[0], w: 1 }, phone[1]], "a", 2)).toContain("moveRight");
  });
});

describe("the place a widget has reached", () => {
  it("counts in reading order and names the column", () => {
    expect(widgetGridPlace([figures[2], figures[0], figures[3], figures[1]], "c", 12)).toEqual({
      column: 7,
      columns: 12,
      width: 3,
      height: 2,
      place: 3,
      total: 4,
    });
    expect(widgetGridPlace(figures, "gone", 12)).toBeNull();
  });
});
