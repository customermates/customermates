import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  widths: [] as number[],
  reportLater: (_breakpoint: string) => {},
}));

vi.mock("react-grid-layout/legacy", () => ({
  Responsive: ({ width, onBreakpointChange }: { width: number; onBreakpointChange: (breakpoint: string) => void }) => {
    harness.widths.push(width);
    harness.reportLater = onBreakpointChange;
    return null;
  },
}));

import { DashboardGrid } from "../dashboard-grid";

let host: HTMLDivElement;
let root: Root;
let resizeTo: (width: number) => void;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  harness.widths = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(report: ResizeObserverCallback) {
        resizeTo = (width) =>
          report([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      observe() {}
      disconnect() {}
    },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function show(width: number) {
  const onBreakpointChange = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, width, 0));
  act(() =>
    root.render(
      <DashboardGrid onBreakpointChange={onBreakpointChange}>
        <div key="card" />
      </DashboardGrid>,
    ),
  );
  return onBreakpointChange;
}

it("draws at the width of its place from the first drawing on, and follows it", () => {
  show(1095);
  expect(new Set(harness.widths)).toEqual(new Set([1095]));

  act(() => resizeTo(700));
  expect(harness.widths.at(-1)).toBe(700);
});

it.each([
  [1095, "lg"],
  [800, "md"],
  [500, "sm"],
  [358, "xs"],
])("reports the breakpoint it starts with at %i px, and a later one", (width, breakpoint) => {
  const onBreakpointChange = show(width);
  expect(onBreakpointChange.mock.calls).toEqual([[breakpoint]]);

  harness.reportLater("later");
  expect(onBreakpointChange).toHaveBeenLastCalledWith("later");
});
