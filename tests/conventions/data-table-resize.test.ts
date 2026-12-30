import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../components/data-view/${path}`, import.meta.url), "utf8");
const dataTableSource = read("data-table.tsx");
const headSource = read("data-table-head.tsx");
const boardSource = read("data-kanban-view.tsx");
const handleSource = read("column-resize-handle.tsx");

describe("shared data-table resize contract", () => {
  it("starts custom pointer resizing from the rendered header width", () => {
    expect(headSource).toContain('measure={(handle) => handle.closest("th")?.getBoundingClientRect().width}');
    expect(handleSource).toContain("setPointerCapture(event.pointerId)");
    expect(handleSource).toContain("onPointerCancel={cancel}");
    expect(dataTableSource).not.toContain("getResizeHandler()");
  });

  it("shows the edge from anywhere on the header, and hands it the keyboard only while the width is changed", () => {
    expect(handleSource).toContain('data-slot="column-resize-handle"');
    expect(handleSource).toContain('data-slot="column-resize-indicator"');
    expect(handleSource).toContain("group-hover/resize-header:opacity-100");
    expect(headSource).toContain("group/resize-header");
    expect(handleSource).toContain("w-0.5 rounded-full bg-foreground/45");
    expect(handleSource).toContain("group-data-[state=changing]/resize-handle:bg-foreground ");
    expect(handleSource).toContain("any-pointer-coarse:w-6 any-pointer-coarse:opacity-100");
    expect(handleSource).not.toContain("resize-handle:bg-primary");
    expect(handleSource).not.toContain("ring-primary");
    expect(handleSource).toContain("tabIndex={changing ? -1 : undefined}");
    expect(handleSource).toContain("keyboardColumnWidth(liveWidth, event.key, event.shiftKey)");
    expect(dataTableSource).toContain("isOwnColumn(header.column.id) ? (");
  });

  it("applies the same draft width to header and body cells before persisting", () => {
    expect(headSource).toContain("fixedWidthStyle(width)");
    expect(dataTableSource).toContain("fixedWidthStyle(liveWidth)");
    expect(handleSource).toContain("shouldCommitColumnResize(session)");
    expect(headSource).toContain("withoutColumnWidth(store.columnWidths, columnId)");
    expect(handleSource).toContain('if (session.pointerType !== "touch" || session.hasMoved) return;');
  });

  it("keeps board columns at one fixed width without lane resizing", () => {
    expect(boardSource).not.toContain("ColumnResizeHandle");
    expect(boardSource).not.toContain("columnWidths");
  });
});
