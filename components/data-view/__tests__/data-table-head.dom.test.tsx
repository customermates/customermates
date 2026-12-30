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
vi.mock("@/i18n/navigation", () => ({ IntlLink: () => null }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));

import { BaseDataViewStore } from "@/core/base/base-data-view.store";

import { DataTable } from "../data-table";

type Item = { id: string };

const COLUMNS: Record<string, ColumnDef<Item>> = {
  name: { id: "name", accessorKey: "id", header: "Name" },
  city: { id: "city", accessorKey: "id", header: "City" },
  deals: { id: "deals", header: "Deals", enableSorting: false },
  stage: { id: "stage", accessorKey: "id", header: "Stage" },
};

const SORT = ["Common.sort.ascending", "Common.sort.descending"];
const MOVE = ["DataView.views.moveLeft", "DataView.views.moveRight"];
const WIDTH = ["DataView.changeWidth", "DataView.resetWidth"];
const HIDE = ["DataView.hideColumn"];

class ListStore extends BaseDataViewStore<Item> {
  asked: GetQueryParams[] = [];
  arrangeable = true;

  get columnsDefinition() {
    return ["name", "city", "deals", "stage"].map((uid) => ({ uid, sortable: uid !== "deals" }));
  }

  override get canArrangeColumns() {
    return this.arrangeable;
  }

  protected override canPersistViewState() {
    return false;
  }

  protected refreshAction(params?: GetQueryParams) {
    this.asked.push(params ?? {});
    return new Promise<GetResult<Item>>(() => undefined);
  }
}

const List = observer(function List({ store }: { store: ListStore }) {
  return <DataTable columns={store.orderedColumns.map(({ uid }) => COLUMNS[uid])} store={store} />;
});

let root: Root;
let store: ListStore;

const heads = () => [...document.querySelectorAll<HTMLElement>("thead th")];
const head = (name: string) => heads().find((each) => each.getAttribute("aria-label") === name) as HTMLElement;
const nameOf = (column: string) => head(column).querySelector("button") as HTMLButtonElement;
const edgeOf = (column: string) => head(column).querySelector('[data-slot="column-resize-handle"]') as HTMLElement;
const order = () => heads().map((each) => each.getAttribute("aria-label"));
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const labels = () => items().map((item) => item.textContent);
const status = () => document.querySelector("[data-column-status]")?.textContent;

const item = (label: string) => items().find((each) => each.textContent === label);
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

function press(target: Element | null, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => void target?.dispatchEvent(event));
  return event;
}

async function openMenu(column: string) {
  act(() => nameOf(column).focus());
  press(nameOf(column), "F10", { shiftKey: true });
  await settle();
}

async function choose(label: string) {
  act(() => item(label)?.click());
  await settle();
}

async function changeWidth(column: string) {
  await openMenu(column);
  await choose("DataView.changeWidth");
  await settle();
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal(
    "ResizeObserver",
    vi.fn(function observer() {
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    }),
  );
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(HTMLTableCellElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 32));
  store = new ListStore({ localeStore: { getTranslation: (key: string) => key } } as unknown as RootStore);
  store.setItems({ items: [{ id: "First" }], pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 } });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<List store={store} />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the head of a column", () => {
  it("is one stop for the keyboard, its name, which says how its menu opens", () => {
    for (const each of heads()) {
      const stops = [...each.querySelectorAll<HTMLElement>("*")].filter((element) => element.tabIndex >= 0);
      expect(stops).toEqual([each.querySelector("button")]);
      expect(stops[0].getAttribute("aria-keyshortcuts")).toBe("Shift+F10");
    }
    expect(edgeOf("City").getAttribute("aria-hidden")).toBe("true");
    expect(edgeOf("City").hasAttribute("tabindex")).toBe(false);
  });

  it("sorts on a click, and opens the menu where a column cannot be sorted", async () => {
    act(() => nameOf("City").click());
    expect(store.asked.at(-1)?.sortDescriptor).toEqual({ field: "city", direction: "asc" });
    expect(items()).toEqual([]);

    const deals = nameOf("Deals");
    expect(deals.getAttribute("aria-haspopup")).toBe("menu");
    act(() => deals.focus());
    press(deals, "Enter");
    await settle();
    expect(labels()).toEqual([...MOVE, ...WIDTH, ...HIDE]);
    expect(deals.getAttribute("aria-expanded")).toBe("true");

    press(document.activeElement, "Escape");
    await settle();
    expect(items()).toEqual([]);
    expect(document.activeElement).toBe(deals);
  });

  it("offers in its menu what a column can do", async () => {
    await openMenu("City");
    expect(labels()).toEqual([...SORT, ...MOVE, ...WIDTH, ...HIDE]);
    await choose("Common.sort.descending");
    expect(store.asked.at(-1)?.sortDescriptor).toEqual({ field: "city", direction: "desc" });
    expect(document.activeElement).toBe(nameOf("City"));
  });

  it("leaves out moving and hiding for the column that always comes first, and where nothing brings a column back", async () => {
    await openMenu("Name");
    expect(labels()).toEqual([...SORT, ...WIDTH]);
    press(document.activeElement, "Escape");
    await settle();

    store.arrangeable = false;
    act(() => root.render(<List key="again" store={store} />));
    await openMenu("City");
    expect(labels()).toEqual([...SORT, ...WIDTH]);
  });
});

describe("moving and hiding a column with the keyboard", () => {
  it("moves it by one place, says where it is now and keeps the focus on it", async () => {
    await openMenu("City");
    expect(item(MOVE[0])?.hasAttribute("data-disabled")).toBe(true);
    await choose(MOVE[1]);

    expect(order()).toEqual(["Name", "Deals", "City", "Stage"]);
    expect(store.columnOrder).toEqual(["deals", "city", "stage"]);
    expect(status()).toBe("DataView.sortMoved:City,3,4");
    expect(document.activeElement).toBe(nameOf("City"));

    await openMenu("City");
    await choose(MOVE[0]);
    expect(order()).toEqual(["Name", "City", "Deals", "Stage"]);
    expect(status()).toBe("DataView.sortMoved:City,2,4");
  });

  it("gives the focus to the column that takes the place of a hidden one, at the end to the one before", async () => {
    await openMenu("City");
    await choose(HIDE[0]);
    expect(order()).toEqual(["Name", "Deals", "Stage"]);
    expect(store.hiddenColumns).toEqual(["city"]);
    expect(document.activeElement).toBe(nameOf("Deals"));

    await openMenu("Stage");
    await choose(HIDE[0]);
    expect(document.activeElement).toBe(nameOf("Deals"));
  });
});

describe("changing the width with the keyboard", () => {
  it("marks the edge, follows the arrow keys and saves with Enter only", async () => {
    await changeWidth("City");
    const edge = edgeOf("City");
    expect(document.activeElement).toBe(edge);
    expect(edge.getAttribute("role")).toBe("separator");
    expect(edge.getAttribute("aria-label")).toBe("DataView.resizeColumn:City");
    expect(edge.hasAttribute("aria-hidden")).toBe(false);
    expect(edge.getAttribute("aria-valuenow")).toBe("200");

    press(edge, "ArrowRight");
    press(edge, "ArrowRight", { shiftKey: true });
    press(edge, "ArrowLeft");
    expect(edge.getAttribute("aria-valuenow")).toBe("230");
    expect(edge.getAttribute("aria-valuetext")).toBe("DataView.columnWidth:230");
    expect(head("City").style.width).toBe("230px");
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain("DataView.changeWidthHint");
    expect(store.columnWidths).toEqual({});

    press(edge, "Enter");
    expect(store.columnWidths).toEqual({ city: 230 });
    expect(document.activeElement).toBe(nameOf("City"));
    expect(edge.getAttribute("aria-hidden")).toBe("true");
  });

  it("takes the width back with Escape, which belongs to the edge and closes nothing around it", async () => {
    await changeWidth("City");
    const edge = edgeOf("City");
    expect(edge.hasAttribute("data-local-escape")).toBe(true);
    press(edge, "Home");
    expect(head("City").style.width).toBe("80px");

    expect(press(edge, "Escape").defaultPrevented).toBe(true);
    expect(head("City").style.width).toBe("");
    expect(store.columnWidths).toEqual({});
    expect(document.activeElement).toBe(nameOf("City"));
  });

  it("takes the width back when somebody goes on elsewhere, and leaves the focus there", async () => {
    await changeWidth("City");
    press(edgeOf("City"), "ArrowRight");
    act(() => nameOf("Stage").focus());

    expect(head("City").style.width).toBe("");
    expect(store.columnWidths).toEqual({});
    expect(document.activeElement).toBe(nameOf("Stage"));
  });

  it("resets a saved width, and offers that only where there is one", async () => {
    act(() => store.setViewOptions({ columnWidth: { uid: "city", width: 320 } }));
    await openMenu("Stage");
    expect(item(WIDTH[1])?.hasAttribute("data-disabled")).toBe(true);
    press(document.activeElement, "Escape");
    await settle();

    await openMenu("City");
    await choose(WIDTH[1]);
    expect(store.columnWidths).toEqual({});
    expect(document.activeElement).toBe(nameOf("City"));
  });
});
