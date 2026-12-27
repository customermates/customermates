import type { BaseDataViewStore } from "@/core/base/base-data-view.store";
import type { DataViewGroup, GroupingResult } from "@/core/base/grouping/grouping.schema";
import type { CustomColumnDto } from "@/core/data-view/column-presentation.schema";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("mobx-react-lite", () => ({ observer: <T,>(component: T) => component }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));
vi.mock("@/components/shared/use-navigate-to-href", () => ({
  useNavigateToHref: () => vi.fn(),
}));
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => createElement("span", null, children),
  TooltipContent: () => null,
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ customColumnModalStore: { openForCreate: vi.fn(), openWithColumn: vi.fn() } }),
}));
vi.mock("@/components/data-view/use-filter-field-label", () => ({
  useFilterFieldLabel: () => (field: string) => field,
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => createElement("div", { "data-slot": "select" }, children),
  SelectContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) =>
    createElement("div", { "data-value": value }, children),
  SelectTrigger: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  SelectValue: () => null,
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    formatCurrency: (amount: number) => `eur:${amount}`,
    formatNumber: (value: number) => String(value),
    formatMonthYear: (date: Date) => `month:${date.toISOString()}`,
    formatDescriptiveShortDate: (date: Date) => `date:${date.toISOString()}`,
  }),
}));
vi.mock("@/components/data-view/use-column-label", () => ({ useColumnLabel: () => (uid: string) => uid }));

import { DataKanbanView } from "../data-kanban-view";
import { RowActions } from "../row-actions";

type Item = { id: string; name: string };

const renderCard = (item: Item) => item.name;

const ITEMS: Item[] = [
  { id: "e-won", name: "Won deal" },
  { id: "e-new", name: "New deal" },
  { id: "e-none", name: "Unset deal" },
];

const STORED_COLUMN_WHOSE_ARRAY_ORDER_DISAGREES_WITH_THE_SERVER = {
  id: "stage",
  label: "Stage",
  type: "singleSelect",
  options: {
    options: [
      { value: "won", label: "WON", color: "success", index: 2 },
      { value: "new", label: "NEW", color: "info", index: 0 },
    ],
  },
} as unknown as CustomColumnDto;

function group(overrides: Partial<DataViewGroup> & { key: string }): DataViewGroup {
  return {
    count: 0,
    labelKind: "value",
    isNoValue: false,
    materialised: true,
    itemIds: [],
    hasMore: false,
    ...overrides,
  };
}

const GROUPS: DataViewGroup[] = [
  group({ key: "new", count: 1, label: "NEW", color: "info", itemIds: ["e-new"] }),
  group({ key: "won", count: 4, label: "WON", color: "success", itemIds: ["e-won"], hasMore: true }),
  group({ key: "orphan", count: 1, labelKind: "unavailable" }),
  group({ key: "__empty__", count: 1, labelKind: "noValue", isNoValue: true, itemIds: ["e-none"] }),
];

function groupingResult(overrides: Partial<GroupingResult> = {}): GroupingResult {
  return {
    grouping: { field: "stage" },
    kind: "customSingleSelect",
    supportsDragWriteBack: true,
    columnId: "stage",
    groups: GROUPS,
    total: 6,
    ...overrides,
  };
}

export function boardStore(overrides: Partial<BaseDataViewStore<Item>> = {}): BaseDataViewStore<Item> {
  return {
    customColumns: [STORED_COLUMN_WHOSE_ARRAY_ORDER_DISAGREES_WITH_THE_SERVER],
    columnWidths: {},
    entityType: "deal",
    hiddenColumns: [],
    isGrouped: true,
    isRefreshing: false,
    items: ITEMS,
    itemName: (item: Item) => item.name,
    groupingResult: groupingResult(),
    loadMoreInGroup: vi.fn(),
    isBoardStrip: () => false,
    isGroupHidden: () => false,
    hideGroup: vi.fn(),
    toggleBoardStrip: vi.fn(),
    canCreateInGroup: () => false,
    createInGroup: vi.fn(),
    groupEditHref: () => undefined,
    moveItemBetweenGroups: vi.fn(),
    ...overrides,
  } as unknown as BaseDataViewStore<Item>;
}

const roots = new Set<Root>();

export function renderBoard(
  value: BaseDataViewStore<Item>,
  options: {
    onCardClick?: (item: Item) => void;
    cardHref?: (item: Item) => string | undefined;
    cardActions?: (item: Item) => ReactNode;
  } = {},
): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.add(root);
  act(() => {
    root.render(createElement(DataKanbanView<Item>, { renderCard, store: value, ...options }) as ReactNode);
  });

  return host;
}

function columnLabels(host: HTMLElement): string[] {
  return [...host.querySelectorAll('[data-slot="kanban-root"] > div > div')].map(
    (column) => column.firstElementChild?.firstElementChild?.textContent ?? "",
  );
}

afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  roots.clear();
  document.body.replaceChildren();
});

describe("board column order and labels", () => {
  it("renders the columns in the server's group order, not the stored option order", () => {
    const host = renderBoard(boardStore());

    expect(columnLabels(host)).toEqual(["NEW", "WON", "Common.inputs.unavailableSelection", "DataView.noValue"]);
  });

  it("makes the column chip an Edit field link only where the store offers one", () => {
    const plain = renderBoard(boardStore());
    expect(plain.querySelectorAll("[data-kanban-edit-option]")).toHaveLength(0);

    const editable = renderBoard(
      boardStore({ groupEditHref: (groupKey: string) => (groupKey === "new" ? "/configure" : undefined) }),
    );
    const links = editable.querySelectorAll("[data-kanban-edit-option]");
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe("NEW");
  });

  it("draws each column's cards from the group's own itemIds", () => {
    const host = renderBoard(boardStore());
    const cards = [...host.querySelectorAll('[data-slot="card"]')];

    expect(cards.map((card) => card.textContent)).toEqual(["New deal", "Won deal", "Unset deal"]);
  });

  it("shows the load-more button only where the server says the group has more", () => {
    const loadMoreInGroup = vi.fn();
    const host = renderBoard(boardStore({ loadMoreInGroup }));
    const buttons = [...host.querySelectorAll("button")].filter(
      (button) => button.textContent === "Common.actions.loadMore",
    );

    expect(buttons).toHaveLength(1);
    act(() => buttons[0].click());
    expect(loadMoreInGroup).toHaveBeenCalledWith("won");
  });

  it("opens a readable, non-draggable card by pointer or keyboard without disabling its navigation", () => {
    const onCardClick = vi.fn();
    const host = renderBoard(boardStore({ canMoveItemBetweenGroups: () => false }), { onCardClick });
    const card = host.querySelector<HTMLElement>('[data-item-id="e-new"]');

    expect(card).not.toBeNull();
    expect(card?.getAttribute("role")).toBe("button");
    expect(card?.getAttribute("tabindex")).toBe("0");
    expect(card?.hasAttribute("aria-disabled")).toBe(false);

    act(() => card?.click());
    expect(onCardClick).toHaveBeenCalledWith(ITEMS[1]);

    act(() => card?.focus());
    expect(document.activeElement).toBe(card);

    for (const key of ["Enter", " "]) {
      act(() => {
        card?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
      });
    }
    expect(onCardClick).toHaveBeenCalledTimes(3);
  });

  it("retains dnd keyboard attributes on a writable card", () => {
    const host = renderBoard(boardStore(), { onCardClick: vi.fn() });
    const card = host.querySelector<HTMLElement>('[data-item-id="e-new"]');

    expect(card?.getAttribute("role")).toBe("button");
    expect(card?.getAttribute("tabindex")).toBe("0");
    expect(card?.getAttribute("aria-describedby")).toBeTruthy();
    expect(card?.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("names a card by its record and its column instead of everything written on it", () => {
    const movable = renderBoard(boardStore(), { onCardClick: vi.fn() }).querySelector('[data-item-id="e-new"]');
    expect(movable?.getAttribute("aria-label")).toBe("New deal, NEW");
    expect(movable?.getAttribute("aria-roledescription")).toBe("DataView.calendar.movableEntry");

    const readable = renderBoard(boardStore({ canMoveItemBetweenGroups: () => false }), {
      onCardClick: vi.fn(),
    }).querySelector('[data-item-id="e-won"]');
    expect(readable?.getAttribute("aria-label")).toBe("Won deal, WON");
    expect(readable?.hasAttribute("aria-roledescription")).toBe(false);
  });

  it("insets a collapsed column from the top and the bottom edge by the expanded column header's padding", () => {
    const host = renderBoard(boardStore({ isBoardStrip: (groupKey: string) => groupKey === "won" }));
    const track = host.querySelector<HTMLElement>('[data-slot="kanban-root"] > div');
    const strip = host.querySelector<HTMLElement>('[data-kanban-strip][data-group-key="won"]');
    const header = host.querySelector<HTMLElement>(
      '[data-group-key="new"]:not([data-kanban-strip])',
    )?.firstElementChild;
    const inset = [...(header?.classList ?? [])].find((token) => token.startsWith("py-"))?.slice(3);
    const spacing = (element: Element | null | undefined, prefix: RegExp) =>
      [...(element?.classList ?? [])].filter((token) => prefix.test(token));

    expect(inset).toBeDefined();
    expect(strip?.classList).toContain("border-dashed");
    expect(spacing(strip, /^-?m[tby]?-/)).toEqual([`mt-${inset}`]);
    expect(spacing(track, /^p[tby]?-/)).toEqual([`pb-${inset}`]);
  });

  it("keeps an empty no-value column on the board so a card can be dragged back out of every group", () => {
    const host = renderBoard(
      boardStore({
        groupingResult: groupingResult({
          groups: [GROUPS[0], group({ key: "__empty__", count: 0, labelKind: "noValue", isNoValue: true })],
        }),
      }),
    );

    expect(columnLabels(host)).toEqual(["NEW", "DataView.noValue"]);
  });

  it("reads a date group's label off the bucket the server resolved", () => {
    const host = renderBoard(
      boardStore({
        groupingResult: groupingResult({
          grouping: { field: "createdAt", bucket: "month" },
          kind: "dateBucket",
          supportsDragWriteBack: false,
          columnId: undefined,
          groups: [
            group({ key: "later", count: 1, bucketRole: "later" }),
            group({ key: "month:x", count: 1, bucketRole: "window", bucketStart: "2026-09-01T00:00:00.000Z" }),
            group({ key: "earlier", count: 1, bucketRole: "earlier" }),
          ],
        }),
      }),
    );

    expect(columnLabels(host)).toEqual([
      "Common.dateBuckets.later",
      "month:2026-09-01T00:00:00.000Z",
      "Common.dateBuckets.earlier",
    ]);
  });

  it("falls back to the grouping prompt when the server resolved no grouping", () => {
    const host = renderBoard(
      boardStore({
        canManage: true,
        schemaSettingsHref: "/configure?typeId=00000000-0000-4000-8000-000000000001",
        currentGroupableFieldId: "",
        groupableFields: [],
        groupingResult: undefined,
        isGrouped: false,
        setViewOptions: vi.fn(),
      }),
    );

    expect(host.querySelector('[data-slot="kanban-root"] [data-page-state="empty"]')).not.toBeNull();
    expect(host.textContent).toContain("DataView.board.promptTitle");
    expect(host.textContent).toContain("DataView.board.createField");
    expect(host.querySelector('[data-slot="kanban-root"] [data-slot="select"]')).toBeNull();
  });
});

describe("a card that was just dropped", () => {
  const CLICKS_STOPPED_BY_DND_KIT_MS = 50;
  const onCardClick = vi.fn();
  const onDelete = vi.fn();
  let host: HTMLElement;

  const card = (id: string) => host.querySelector<HTMLElement>(`[data-item-id="${id}"]`);
  const mouse = (target: EventTarget | null | undefined, type: string, at = 0) =>
    act(async () => {
      target?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at, clientY: at }));
      await Promise.resolve();
    });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    onCardClick.mockReset();
    onDelete.mockReset();
    host = renderBoard(boardStore(), {
      onCardClick,
      cardActions: (item) => createElement(RowActions, { name: item.name, onDelete: () => onDelete(item.id) }),
    });

    await mouse(card("e-new"), "mousedown");
    await mouse(document, "mousemove", 20);
    await mouse(document, "mouseup", 20);
    vi.advanceTimersByTime(CLICKS_STOPPED_BY_DND_KIT_MS);
  });

  afterEach(() => vi.useRealTimers());

  it("is not opened by the click that ends the drag", async () => {
    await mouse(card("e-new"), "click");
    expect(onCardClick).not.toHaveBeenCalled();

    vi.advanceTimersByTime(400);
    await mouse(card("e-new"), "click");
    expect(onCardClick).toHaveBeenCalledExactlyOnceWith(ITEMS[1]);
  });

  it("answers a click in its menu at once", async () => {
    await mouse(card("e-new")?.querySelector('[data-slot="dropdown-menu-trigger"]'), "pointerdown");
    const entry = document.querySelector('[role="menuitem"]');
    expect(entry?.textContent).toBe("Common.actions.delete");
    await mouse(entry, "click");
    await act(() => vi.advanceTimersByTimeAsync(400));

    expect(onDelete).toHaveBeenCalledExactlyOnceWith("e-new");
  });

  it("does not keep another card from opening", async () => {
    await mouse(card("e-won"), "click");

    expect(onCardClick).toHaveBeenCalledExactlyOnceWith(ITEMS[0]);
  });

  const cancelMove = async () => {
    await mouse(card("e-won"), "mousedown");
    await mouse(document, "mousemove", 20);
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "Escape", key: "Escape" }));
    });
  };

  it("opens by keyboard when the browser ends the touch of a cancelled move itself", async () => {
    await cancelMove();
    await mouse(card("e-won"), "pointercancel");
    vi.advanceTimersByTime(CLICKS_STOPPED_BY_DND_KIT_MS);
    await mouse(card("e-won"), "click");

    expect(onCardClick).toHaveBeenCalledExactlyOnceWith(ITEMS[0]);
  });

  it("stays closed when its move is cancelled with Escape, however long the button is held", async () => {
    await cancelMove();
    vi.advanceTimersByTime(2000);
    await mouse(card("e-won"), "pointerup");
    await mouse(card("e-won"), "click");
    expect(onCardClick).not.toHaveBeenCalled();

    await mouse(card("e-won"), "pointerdown");
    await mouse(card("e-won"), "pointerup");
    await mouse(card("e-won"), "click");
    expect(onCardClick).toHaveBeenCalledExactlyOnceWith(ITEMS[0]);
  });
});
