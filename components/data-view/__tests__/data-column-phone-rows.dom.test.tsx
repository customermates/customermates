import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { BaseDataViewStore } from "@/core/base/base-data-view.store";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const screen = vi.hoisted(() => ({ wide: false }));

vi.mock("mobx-react-lite", () => ({ observer: <T,>(component: T) => component }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { name?: string; id?: number }) =>
    values?.name || values?.id ? `${key}(${values.name ?? values.id})` : key,
}));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => screen.wide }));
vi.mock("@/core/utils/use-client-ready", () => ({ useClientReady: () => true }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));

import { DataViewContent } from "../data-view-content";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

type Item = { id: string; name: string };

const ITEMS: Item[] = [
  { id: "a", name: "Remind me of the renewals" },
  { id: "b", name: "Draft replies" },
];

const columns: ColumnDef<Item>[] = [
  { id: "name", header: "Name", cell: ({ row }) => row.original.name },
  { id: "starts", header: "Starts", cell: () => "Every Monday" },
  { id: "lastRun", header: "Last run", cell: () => "December 21" },
  { id: "enabled", header: "Status", cell: () => "Active" },
  { id: "owner", header: "Owner", cell: () => "Clara" },
];

const phoneRow = { details: ["starts", "lastRun"], labelled: ["lastRun"], status: "enabled" };

function listStore({
  hidden = [],
  groupedBy,
  selected,
}: { hidden?: string[]; groupedBy?: string; selected?: string[] } = {}) {
  const ordered = columns.map((column) => ({ uid: column.id ?? "" }));
  return {
    primaryColumnId: "name",
    columnsDefinition: ordered,
    orderedColumns: ordered,
    visibleColumns: ordered.filter((column) => !hidden.includes(column.uid)),
    hiddenColumns: hidden,
    columnWidths: {},
    sortableColumnIds: new Set<string>(),
    items: ITEMS,
    isGrouped: Boolean(groupedBy),
    isGroupCollapsed: () => false,
    groupingResult: groupedBy
      ? {
          grouping: { field: groupedBy },
          groups: [{ key: "on", label: "On", count: 2, itemIds: ["a", "b"], hasMore: false }],
        }
      : undefined,
    supportsSelection: selected !== undefined,
    selectedIds: new Set(selected),
    isItemSelectable: () => true,
    itemName: (item: Item): string | null => item.name,
    toggleItemSelection: vi.fn(),
    setPageSelection: vi.fn(),
  };
}

type ListStore = ReturnType<typeof listStore>;

let root: Root | undefined;

function show(
  store: ListStore,
  props: { onRowClick?: (item: Item) => void; phoneRow?: typeof phoneRow & { stacked?: boolean } } = {},
) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      createElement(DataViewContent<Item>, {
        columns,
        phoneRow,
        rowLabel: (item: Item) => item.name,
        store: store as unknown as BaseDataViewStore<Item>,
        view: "table",
        ...props,
      }) as ReactNode,
    );
  });
  return host;
}

const rowsOf = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-phone-rows] [data-row-id]")];

const visibleText = (row: HTMLElement) => {
  const copy = row.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll(".sr-only")) hidden.remove();
  return copy.textContent;
};

const press = (target: Element | null | undefined) => act(() => (target as HTMLElement).click());

beforeEach(() => {
  screen.wide = false;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

describe("a list on a phone", () => {
  it("shows every entry as a row with its name, its status and the values its layout names", () => {
    const host = show(listStore());

    expect(host.querySelector("table")).toBeNull();
    const [first] = rowsOf(host);
    expect(rowsOf(host)).toHaveLength(2);
    expect(first.querySelector("[data-phone-row-title]")?.textContent).toBe("Remind me of the renewals");
    expect(first.querySelector("[data-phone-row-status]")?.textContent).toBe("Active");
    expect(first.textContent).toContain("Every Monday");
    expect(first.textContent).not.toContain("Clara");
  });

  it("names every value for a screen reader, and for the eye where the value alone is not clear", () => {
    const [first] = rowsOf(show(listStore()));

    expect([...first.querySelectorAll("dt")].map((label) => label.textContent)).toEqual(["Starts", "Last run"]);
    expect(visibleText(first)).not.toContain("Starts");
    expect(visibleText(first)).toContain("Last runDecember 21");
  });

  it("gives every value a line of its own where the layout asks for it, so that all rows look alike", () => {
    const lines = (host: HTMLElement) => host.querySelectorAll("[data-row-id='a'] dl > .w-full").length;

    expect(lines(show(listStore()))).toBe(0);
    act(() => root?.unmount());
    expect(lines(show(listStore(), { phoneRow: { ...phoneRow, stacked: true } }))).toBe(2);
  });

  it("leaves out what the person has hidden and what the list is grouped by", () => {
    const withoutStart = rowsOf(show(listStore({ hidden: ["starts"] })))[0];
    expect(withoutStart.textContent).not.toContain("Every Monday");
    expect(withoutStart.textContent).toContain("December 21");
    act(() => root?.unmount());

    const grouped = rowsOf(show(listStore({ groupedBy: "enabled" })))[0];
    expect(grouped.querySelector("[data-phone-row-status]")).toBeNull();
  });

  it("opens an entry by its name", () => {
    const onRowClick = vi.fn();
    const [, second] = rowsOf(show(listStore(), { onRowClick }));

    press(second.querySelector('button[aria-label="Draft replies"]'));
    expect(onRowClick).toHaveBeenCalledExactlyOnceWith(ITEMS[1]);
  });

  it("keeps the boxes of a list whose entries can be selected", () => {
    const store = listStore({ selected: [] });
    const host = show(store);

    press(rowsOf(host)[0].querySelector('[role="checkbox"]'));
    expect(store.toggleItemSelection).toHaveBeenCalledExactlyOnceWith("a");

    press(host.querySelector('[role="checkbox"][aria-label="DataView.selectAllRows"]'));
    expect(store.setPageSelection).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("names the box of an entry after the entry, and after its position when it has no name", () => {
    const store = listStore({ selected: [] });
    store.itemName = (item) => (item.id === "a" ? item.name : null);
    const host = show(store);

    const names = rowsOf(host).map((row) => row.querySelector('[role="checkbox"]')?.getAttribute("aria-label"));
    expect(names).toEqual(["DataView.selectNamed(Remind me of the renewals)", "DataView.selectRow(2)"]);
  });

  it("selects by a press anywhere on the row once something is selected, and leaves its box as the only control", () => {
    const store = listStore({ selected: ["a"] });
    const onRowClick = vi.fn();
    const host = show(store, { onRowClick });
    const second = rowsOf(host)[1];

    press(second.firstElementChild);
    press(second.querySelector("[data-phone-row-title]"));
    expect(store.toggleItemSelection.mock.calls).toEqual([["b"], ["b"]]);
    expect(onRowClick).not.toHaveBeenCalled();
    expect([...second.querySelectorAll("a, button")].map((control) => control.getAttribute("role"))).toEqual([
      "checkbox",
    ]);
    expect(rowsOf(host).map((row) => row.dataset.state)).toEqual(["selected", undefined]);
    expect(
      host.querySelector('[role="checkbox"][aria-label="DataView.selectAllRows"]')?.getAttribute("aria-checked"),
    ).toBe("mixed");
  });

  it("stays a table where there is room for one", () => {
    screen.wide = true;
    const host = show(listStore());

    expect(host.querySelector("table")).not.toBeNull();
    expect(host.querySelector("[data-phone-rows]")).toBeNull();
  });
});
