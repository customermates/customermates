import { describe, expect, it } from "vitest";

import {
  configureEdgeGeometry,
  configureGraphLayout,
  configureGraphMinimumZoom,
  configureGraphPlacement,
  configureGraphViewport,
} from "../configure-graph-layout";

const box = (x: number, y: number) => ({ x, y, width: 300, height: 200 });

describe("Configure graph placement", () => {
  it("keeps the automatic layout when nothing is saved", () => {
    const layout = new Map([["deals", box(0, 0)]]);
    expect(configureGraphPlacement(layout, null)).toEqual(layout);
  });

  it("puts saved lists at their saved point and keeps their measured size", () => {
    const placement = configureGraphPlacement(new Map([["deals", box(0, 0)]]), {
      deals: { x: 500, y: -80 },
    });
    expect(placement.get("deals")).toEqual({
      x: 500,
      y: -80,
      width: 300,
      height: 200,
    });
  });

  it("places a new list without overlapping saved lists", () => {
    const layout = new Map([
      ["deals", box(0, 0)],
      ["contacts", box(400, 0)],
      ["projects", box(0, 300)],
    ]);
    const placement = configureGraphPlacement(layout, {
      deals: { x: 0, y: 300 },
      contacts: { x: 0, y: 560 },
    });
    const projects = placement.get("projects");
    expect(projects?.x).toBe(0);
    for (const id of ["deals", "contacts"]) {
      const other = placement.get(id);
      if (!projects || !other) throw new Error("missing placement");
      const apart =
        projects.y >= other.y + other.height ||
        other.y >= projects.y + projects.height ||
        projects.x >= other.x + other.width ||
        other.x >= projects.x + projects.width;
      expect(apart).toBe(true);
    }
  });
});

describe("Configure edge geometry", () => {
  const route = {
    points: [
      { x: 150, y: 200 },
      { x: 150, y: 250 },
      { x: 150, y: 300 },
    ],
    label: { x: 150, y: 250 },
  };
  const anchors = { source: box(0, 0), target: box(0, 300) };

  it("moves the routed line with both lists when they move together", () => {
    const geometry = configureEdgeGeometry(route, anchors, box(100, 50), box(100, 350), 0);
    expect(geometry.label).toEqual({ x: 250, y: 300 });
    expect(geometry.path.startsWith("M 250 250")).toBe(true);
  });

  it("draws a direct line between the list borders after one list moved", () => {
    const geometry = configureEdgeGeometry(route, anchors, box(0, 0), box(600, 0), 0);
    expect(geometry.path).toBe("M 300 100 Q 450 100 600 100");
    expect(geometry.label).toEqual({ x: 450, y: 100 });
  });

  it("keeps a label on the edge when no list covers it", () => {
    const geometry = configureEdgeGeometry(route, anchors, box(0, 0), box(600, 0), 0, [box(0, 400)]);
    expect(geometry.label).toEqual({ x: 450, y: 100 });
  });

  it("moves a label that a list would cover to a visible point of its edge", () => {
    const cover = { x: 500, y: 50, width: 60, height: 100 };
    const obstacles = [box(0, 0), box(800, 0), cover];
    const geometry = configureEdgeGeometry(route, anchors, box(0, 0), box(800, 0), 0, obstacles);
    expect(geometry.label.y).toBe(100);
    const clear = (other: { x: number; width: number }) =>
      geometry.label.x <= other.x - 60 || geometry.label.x >= other.x + other.width + 60;
    expect(obstacles.every(clear)).toBe(true);
  });

  it("separates parallel relationships into lanes", () => {
    const first = configureEdgeGeometry(route, anchors, box(0, 0), box(600, 0), -0.5);
    const second = configureEdgeGeometry(route, anchors, box(0, 0), box(600, 0), 0.5);
    expect(first.label.y).not.toBe(second.label.y);
  });
});

describe("configureGraphViewport", () => {
  it("fits a 74-list model at desktop and phone widths while retaining the small-model minimum", () => {
    const data = {
      lists: Array.from({ length: 74 }, (_, index) => ({
        type: { id: `list-${index}` },
        fields: [],
      })),
      sources: [],
      edges: [],
    };
    const { positions } = configureGraphLayout(data as never, true, false);
    expect(positions.size).toBe(74);
    expect(configureGraphMinimumZoom(6)).toBe(0.1);
    for (const width of [1200, 390]) {
      const height = 820;
      const { x, y, zoom } = configureGraphViewport(positions, width, height);
      expect(zoom).toBeLessThan(0.1);
      for (const position of positions.values()) {
        expect(x + position.x * zoom).toBeGreaterThanOrEqual(-1);
        expect(y + position.y * zoom).toBeGreaterThanOrEqual(-1);
        expect(x + (position.x + position.width) * zoom).toBeLessThanOrEqual(width + 1);
        expect(y + (position.y + position.height) * zoom).toBeLessThanOrEqual(height + 1);
      }
    }
  });

  it("allows a 128-list phone overview below the ordinary graph zoom limit", () => {
    const data = {
      lists: Array.from({ length: 128 }, (_, index) => ({
        type: { id: `list-${index}` },
        fields: [],
      })),
      sources: [],
      edges: [],
    };
    const { positions } = configureGraphLayout(data as never, true, false);
    expect(configureGraphMinimumZoom(128)).toBe(0.001);
    const width = 390;
    const height = 820;
    const { x, y, zoom } = configureGraphViewport(positions, width, height);
    for (const position of positions.values()) {
      expect(x + position.x * zoom).toBeGreaterThanOrEqual(-1);
      expect(y + position.y * zoom).toBeGreaterThanOrEqual(-1);
      expect(x + (position.x + position.width) * zoom).toBeLessThanOrEqual(width + 1);
      expect(y + (position.y + position.height) * zoom).toBeLessThanOrEqual(height + 1);
    }
  });

  it("leaves room for the words on a connection that runs beside every list", () => {
    const positions = new Map([
      ["a", box(0, 0)],
      ["b", box(0, 900)],
    ]);
    const labels = [
      { x: -80, y: 500 },
      { x: 400, y: 500 },
    ];
    for (const width of [390, 500]) {
      const { x, zoom } = configureGraphViewport(positions, width, 700, labels);
      expect(x + (labels[0].x - 60) * zoom).toBeGreaterThanOrEqual(0);
      expect(x + (labels[1].x + 60) * zoom).toBeLessThanOrEqual(width);
    }
  });

  it("fits every list into the canvas on open", () => {
    const positions = new Map([
      ["a", { x: 0, y: 0, width: 300, height: 400 }],
      ["b", { x: 2400, y: 0, width: 300, height: 400 }],
      ["c", { x: 0, y: 1800, width: 300, height: 600 }],
    ]);
    for (const [width, height] of [
      [1440, 900],
      [390, 700],
    ]) {
      const { x, y, zoom } = configureGraphViewport(positions, width, height);
      for (const position of positions.values()) {
        expect(x + position.x * zoom).toBeGreaterThanOrEqual(0);
        expect(y + position.y * zoom).toBeGreaterThanOrEqual(0);
        expect(x + (position.x + position.width) * zoom).toBeLessThanOrEqual(width);
        expect(y + (position.y + position.height) * zoom).toBeLessThanOrEqual(height);
      }
    }
  });
});
