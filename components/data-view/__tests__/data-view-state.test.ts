import { describe, expect, it } from "vitest";

import { ViewMode } from "@/core/base/base-query-builder";

import { resolveDataViewPageState, resolveDataViewView } from "../data-view-state";

it("does not render unloaded values as empty cells and permits retry after a failed projection read", () => {
  const input = {
    request: { status: "ready" as const },
    itemCount: 1,
    hasActiveQuery: false,
    explicitlyUnpaginated: false,
    hasRequiredData: false,
  };
  expect(resolveDataViewPageState(input)).toBe("loading");
  expect(
    resolveDataViewPageState({ ...input, request: { status: "refresh-error", error: new Error("offline") } }),
  ).toBe("error");
  expect(
    resolveDataViewPageState({
      ...input,
      hasRequiredData: true,
      request: { status: "refresh-error", error: new Error("offline") },
    }),
  ).toBe("content");
});

const READY = {
  explicitlyUnpaginated: false,
  hasActiveQuery: false,
  itemCount: 0,
  request: { status: "ready" } as const,
  total: 0,
};

describe("data-view page state", () => {
  it("surfaces a refresh failure when no prior rows are usable", () => {
    const failure = new Error("failed");

    expect(resolveDataViewPageState({ ...READY, request: { status: "refresh-error", error: failure } })).toBe("error");
  });

  it.each([{ status: "uninitialized" } as const, { status: "refreshing" } as const])(
    "uses a loading skeleton while $status",
    (request) => {
      expect(resolveDataViewPageState({ ...READY, request })).toBe("loading");
    },
  );

  it("keeps the rows that are shown while they are sorted or paged, and loads when there are none", () => {
    const request = { status: "refreshing", keepsRows: true } as const;

    expect(resolveDataViewPageState({ ...READY, itemCount: 2, request })).toBe("content");
    expect(resolveDataViewPageState({ ...READY, request })).toBe("loading");
  });

  it("keeps a failed refresh on usable prior content", () => {
    expect(
      resolveDataViewPageState({
        ...READY,
        itemCount: 2,
        request: { status: "refresh-error", error: new Error("failed") },
      }),
    ).toBe("content");
  });

  it("gives active search and filters precedence over a zero total", () => {
    expect(resolveDataViewPageState({ ...READY, hasActiveQuery: true })).toBe("filtered-empty");
  });

  it("requires a proven workspace-wide zero for paginated true-empty", () => {
    expect(resolveDataViewPageState(READY)).toBe("true-empty");
    expect(resolveDataViewPageState({ ...READY, total: 7 })).toBe("content");
    expect(resolveDataViewPageState({ ...READY, total: undefined })).toBe("content");
  });

  it("allows item count only for an explicitly unpaginated store", () => {
    expect(resolveDataViewPageState({ ...READY, explicitlyUnpaginated: true, total: undefined })).toBe("true-empty");
  });

  it("never hides loaded rows behind an empty state", () => {
    expect(resolveDataViewPageState({ ...READY, hasActiveQuery: true, itemCount: 1 })).toBe("content");
  });

  it("keeps a grouped surface on its group rows when every group is collapsed", () => {
    expect(resolveDataViewPageState({ ...READY, hasActiveQuery: true, isGrouped: true, total: 3 })).toBe("content");
  });

  it("still empties a grouped surface whose query matched nothing at all", () => {
    expect(resolveDataViewPageState({ ...READY, hasActiveQuery: true, isGrouped: true, total: 0 })).toBe(
      "filtered-empty",
    );
  });

  it("renders the board only for a card view mode on a surface that can board", () => {
    expect(resolveDataViewView(ViewMode.table, true)).toBe("table");
    expect(resolveDataViewView(ViewMode.card, true)).toBe("board");
  });

  it("falls back to the table when the surface cannot board", () => {
    expect(resolveDataViewView(ViewMode.card, false)).toBe("table");
    expect(resolveDataViewView(ViewMode.table, false)).toBe("table");
  });

  it("renders the calendar only for a calendar view mode on a surface whose calendar settings resolve", () => {
    expect(resolveDataViewView(ViewMode.calendar, true, true)).toBe("calendar");
    expect(resolveDataViewView(ViewMode.calendar, false, true)).toBe("calendar");
    expect(resolveDataViewView(ViewMode.calendar, true, false)).toBe("table");
    expect(resolveDataViewView(ViewMode.calendar, true)).toBe("table");
    expect(resolveDataViewView(ViewMode.card, true, true)).toBe("board");
  });
});
