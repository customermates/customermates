import type { ColumnDef } from "@tanstack/react-table";
import type { ComponentProps, ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { BaseDataViewStore } from "@/core/base/base-data-view.store";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, ...props }: ComponentProps<"a"> & { children: ReactNode }) => <a {...props}>{children}</a>,
}));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));

import { DataTable } from "../data-table";
import { RowActions } from "../row-actions";

type Item = { id: string; name: string };

const columns: ColumnDef<Item>[] = [{ id: "name", accessorKey: "name", header: "Name" }];

function listOf(items: Item[]): BaseDataViewStore<Item> {
  return {
    primaryColumnId: "name",
    columnsDefinition: [{ uid: "name" }],
    columnWidths: {},
    supportsSelection: false,
    hiddenColumns: [],
    isGrouped: false,
    isItemSelectable: () => true,
    isRefreshing: false,
    items,
    selectedIds: new Set<string>(),
  } as unknown as BaseDataViewStore<Item>;
}

const opened = vi.fn();

let container: HTMLDivElement;
let root: Root;

function render(name: string) {
  act(() =>
    root.render(
      <DataTable<Item>
        columns={columns}
        rowActions={(item) => <RowActions name={item.name} onOpen={() => opened(item.name)} />}
        store={listOf([{ id: "line", name }])}
      />,
    ),
  );
}

function trigger() {
  const button = container.querySelector<HTMLElement>("[data-record-row-actions] button");
  if (!button) throw new Error("The row has no menu button");
  return button;
}

function openMenu() {
  act(() => {
    trigger().dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true, cancelable: true }));
  });
}

function command() {
  return document.querySelector<HTMLElement>('[role="menuitem"]');
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("the menu of a row while its list refreshes", () => {
  it("stays open", () => {
    render("Onboarding");
    openMenu();
    const before = command();
    expect(before).not.toBeNull();

    render("Onboarding");

    expect(command()).toBe(before);
  });

  it("runs the chosen command for the row as it is after the refresh", async () => {
    render("Onboarding");
    openMenu();
    render("Onboarding, two days");
    const row = command();
    act(() => row?.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(opened.mock.calls).toEqual([["Onboarding, two days"]]);
  });

  it("keeps the keyboard focus on its button", () => {
    render("Onboarding");
    const button = trigger();
    act(() => button.focus());

    render("Onboarding");

    expect(document.activeElement).toBe(button);
  });
});
