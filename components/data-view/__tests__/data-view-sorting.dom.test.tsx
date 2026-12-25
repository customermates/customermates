import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { RootStore } from "@/core/stores/root.store";
import type { ColumnDef } from "@tanstack/react-table";
import type { Root } from "react-dom/client";

import { act } from "react";
import { observer } from "mobx-react-lite";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/app/actions", () => ({}));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));
vi.mock("../views/data-view-views-rail", () => ({ DataViewViewsRail: () => null }));

import { BaseDataViewStore } from "@/core/base/base-data-view.store";

import { DataPhoneRows } from "../data-phone-rows";
import { DataTable } from "../data-table";
import { DataViewLayout } from "../data-view-layout";
import { resolveDataViewPageState } from "../data-view-state";

type Item = { id: string };

const COLUMNS: ColumnDef<Item>[] = [
  { id: "name", accessorKey: "id", header: "Name", cell: ({ row }) => row.original.id },
];

let answer: (result: GetResult<Item>) => void;
let asked: GetQueryParams[];

class ListStore extends BaseDataViewStore<Item> {
  get columnsDefinition() {
    return [{ uid: "name", label: "Name", sortable: true }];
  }

  protected refreshAction(params?: GetQueryParams) {
    asked.push(params ?? {});
    return new Promise<GetResult<Item>>((resolve) => (answer = resolve));
  }
}

function page(first: string, number: number, sortDescriptor?: GetResult<Item>["sortDescriptor"]): GetResult<Item> {
  return {
    items: [{ id: first }],
    pagination: { page: number, pageSize: 25, total: 30, totalPages: 2 },
    sortDescriptor,
  };
}

const ListPage = observer(function ListPage({ phone, store }: { phone?: boolean; store: ListStore }) {
  const state = resolveDataViewPageState({
    explicitlyUnpaginated: false,
    hasActiveQuery: false,
    itemCount: store.items.length,
    request: store.dataRequest,
    total: store.pagination?.total,
  });
  return (
    <DataViewLayout showPagination={state === "content"} store={store}>
      {state !== "content" && <p>{state}</p>}

      {state === "content" && !phone && <DataTable columns={COLUMNS} store={store} />}

      {state === "content" && phone && <DataPhoneRows renderCard={(item) => item.id} store={store} />}
    </DataViewLayout>
  );
});

let root: Root;
let store: ListStore;

const table = () => document.querySelector("table");
const message = () => document.querySelector("[data-list-refresh-status]")?.textContent;
const head = () => document.querySelector<HTMLButtonElement>("th button");
const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="Common.table.${name}"]`);

function press(target: HTMLButtonElement | null) {
  act(() => {
    target?.focus();
    target?.click();
  });
}

const finish = (result: GetResult<Item>) =>
  act(async () => {
    answer(result);
    await Promise.resolve();
  });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  asked = [];
  store = new ListStore({ localeStore: { getTranslation: (key: string) => key } } as unknown as RootStore);
  store.setItems(page("First", 1));
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<ListPage store={store} />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("a list that is being sorted or turned over", () => {
  it("keeps the keyboard on the head of the column and says how it is sorted", async () => {
    const name = head();
    press(name);

    expect(document.activeElement).toBe(name);
    expect(name?.isConnected).toBe(true);
    expect(table()?.getAttribute("aria-busy")).toBe("true");
    expect(message()).toBe("");

    await finish(page("Alpha", 1, { field: "name", direction: "asc" }));

    expect(document.activeElement).toBe(name);
    expect(table()?.hasAttribute("aria-busy")).toBe(false);
    expect(table()?.textContent).toContain("Alpha");
    expect(message()).toBe("Common.table.sortedAscending:Name");

    press(name);
    expect(asked.at(-1)?.sortDescriptor).toEqual({ field: "name", direction: "desc" });
    await finish(page("Zulu", 1, { field: "name", direction: "desc" }));

    expect(document.activeElement).toBe(name);
    expect(message()).toBe("Common.table.sortedDescending:Name");
  });

  it("turns to the last page, says which rows it shows, starts at their top and keeps the button", async () => {
    const next = button("nextPage");
    const list = document.querySelector<HTMLElement>('[data-slot="table-container"]');
    if (list) list.scrollTop = 300;
    press(next);
    await finish(page("Last", 2));

    expect(document.activeElement).toBe(next);
    expect(next?.disabled).toBe(false);
    expect(next?.getAttribute("aria-disabled")).toBe("true");
    expect(message()).toBe("Common.table.paginationRange:26,30,30");
    expect(list?.scrollTop).toBe(0);

    press(next);
    expect(asked).toHaveLength(1);
  });

  it("says on a phone too that the entries of the next page are on their way", async () => {
    act(() => root.render(<ListPage phone store={store} />));
    const rows = () => document.querySelector("[data-phone-rows]");
    expect(rows()?.hasAttribute("aria-busy")).toBe(false);

    press(button("nextPage"));
    expect(rows()?.textContent).toContain("First");
    expect(rows()?.getAttribute("aria-busy")).toBe("true");

    await finish(page("Last", 2));
    expect(rows()?.textContent).toContain("Last");
    expect(rows()?.hasAttribute("aria-busy")).toBe(false);
  });

  it("still makes room for a search, which finds other rows", async () => {
    act(() => store.setQueryOptions({ searchTerm: "harbour" }));
    expect(table()).toBeNull();

    act(() => store.setQueryOptions({ sortDescriptor: { field: "name", direction: "asc" } }));
    expect(table()).toBeNull();

    await finish(page("Harbour", 1, { field: "name", direction: "asc" }));
    expect(table()).not.toBeNull();
    expect(message()).toBe("");
  });
});
