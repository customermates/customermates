import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GetResult } from "../base-get.interactor";
import type { GetQueryParams } from "../base-get.schema";
import type { Grouping, GroupingResult } from "@/core/base/grouping/grouping.schema";
import type { RootStore } from "@/core/stores/root.store";

const { saveDataViewStateAction, selectDataViewAction } = vi.hoisted(() => ({
  saveDataViewStateAction: vi.fn(),
  selectDataViewAction: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/app/actions", () => ({
  saveDataViewStateAction,
  selectDataViewAction,
  bulkDeleteEntitiesAction: vi.fn(),
  bulkUpdateCustomFieldValuesAction: vi.fn(),
  getCustomColumnsByEntityTypeAction: vi.fn(),
  updateEntityCustomFieldValueAction: vi.fn(),
}));

import { BaseDataViewStore } from "../base-data-view.store";
import { ALL_VIEW_KEY, SURFACE } from "@/core/data-view/data-view-keys";
import { ViewMode } from "../base-query-builder";

type Item = { id: string };

const GROUPING_COLUMN_ID = "5b4c2ad0-52b1-4a9f-9d3a-1c5f2f5c9a01";

function groupingResult(grouping: Grouping | undefined): GroupingResult | undefined {
  if (!grouping) return undefined;

  return {
    grouping,
    kind: "customSingleSelect",
    supportsDragWriteBack: true,
    columnId: grouping.field,
    groups: [],
    total: 0,
  };
}

class TestStore extends BaseDataViewStore<Item> {
  requestedParams: (GetQueryParams | undefined)[] = [];
  storedViewMode: ViewMode = ViewMode.table;
  storedGrouping: Grouping | undefined = undefined;

  get columnsDefinition() {
    return [{ uid: "name" }, { uid: "stage" }];
  }

  protected refreshAction(params?: GetQueryParams): Promise<GetResult<Item>> {
    this.requestedParams.push(params);

    return Promise.resolve({
      items: [],
      p13nId: SURFACE.routines,
      pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 },
      views: [],
      activeViewKey: ALL_VIEW_KEY,
      viewPersistable: true,
      viewMode: params?.viewMode ?? this.storedViewMode,
      grouping: groupingResult(params?.grouping ?? this.storedGrouping),
    });
  }
}

function rootStore() {
  return {
    dataViewActions: { saveDataViewStateAction, selectDataViewAction },
    loadingOverlayStore: { isLoading: false },
    localeStore: { getTranslation: (key: string) => key },
  } as unknown as RootStore;
}

function hydrated(): TestStore {
  const store = new TestStore(rootStore());
  store.setItems({
    items: [],
    p13nId: SURFACE.routines,
    pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 },
    views: [],
    activeViewKey: ALL_VIEW_KEY,
    viewPersistable: true,
    viewMode: ViewMode.table,
  });
  store.requestedParams = [];
  return store;
}

describe("view mode survives the refresh that races its own persistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveDataViewStateAction.mockReset();
    saveDataViewStateAction.mockResolvedValue({ ok: true, data: { viewKey: ALL_VIEW_KEY } });
    selectDataViewAction.mockReset();
    selectDataViewAction.mockResolvedValue({ ok: true, data: { activeViewKey: ALL_VIEW_KEY } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends the live view mode on the refresh and saves it only when asked", async () => {
    const store = hydrated();

    store.setViewOptions({ viewMode: ViewMode.card, grouping: { field: GROUPING_COLUMN_ID } });

    expect(saveDataViewStateAction).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(0);

    expect(store.requestedParams).toHaveLength(1);
    expect(store.requestedParams[0]?.viewMode).toBe(ViewMode.card);
    expect(store.requestedParams[0]?.grouping).toEqual({ field: GROUPING_COLUMN_ID });
    expect(store.viewMode).toBe(ViewMode.card);
    expect(store.grouping).toEqual({ field: GROUPING_COLUMN_ID });

    await vi.advanceTimersByTimeAsync(1000);

    expect(saveDataViewStateAction).not.toHaveBeenCalled();
    await store.saveViewChanges();
    expect(saveDataViewStateAction).toHaveBeenCalledTimes(1);
    expect(saveDataViewStateAction.mock.calls[0]?.[0]?.state).toMatchObject({
      viewMode: ViewMode.card,
      grouping: { field: GROUPING_COLUMN_ID },
    });
    expect(store.viewMode).toBe(ViewMode.card);
  });

  it("applies a view mode the server resolved, on a store that is already ready", async () => {
    const store = hydrated();
    store.storedViewMode = ViewMode.card;
    store.storedGrouping = { field: GROUPING_COLUMN_ID };

    await store.refresh();

    expect(store.requestedParams[0]?.viewMode).toBe(ViewMode.table);
    expect(store.viewMode).toBe(ViewMode.table);

    store.setItems({
      items: [],
      p13nId: SURFACE.routines,
      viewMode: ViewMode.card,
      grouping: groupingResult({ field: GROUPING_COLUMN_ID }),
      viewPersistable: true,
    });

    expect(store.viewMode).toBe(ViewMode.card);
    expect(store.grouping).toEqual({ field: GROUPING_COLUMN_ID });
    expect(store.groupingResult?.columnId).toBe(GROUPING_COLUMN_ID);
  });
});

describe("board group sums after a regroup in table layout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveDataViewStateAction.mockReset();
    saveDataViewStateAction.mockResolvedValue({ ok: true, data: { viewKey: ALL_VIEW_KEY } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("refetches the groups when the layout switches back to board", async () => {
    const store = hydrated();

    store.setViewOptions({ grouping: { field: GROUPING_COLUMN_ID } });
    await vi.advanceTimersByTimeAsync(0);

    expect(store.requestedParams.at(-1)?.groupPage).toEqual({ perGroup: 10 });

    store.requestedParams = [];
    store.setViewOptions({ viewMode: ViewMode.card });
    await vi.advanceTimersByTimeAsync(0);

    expect(store.requestedParams).toHaveLength(1);
    expect(store.requestedParams[0]?.viewMode).toBe(ViewMode.card);
    expect(store.requestedParams[0]?.groupPage).toEqual({ perGroup: 10 });
  });

  it("does not refetch when the layout switches to table or to board without a grouping", async () => {
    const store = hydrated();

    store.setViewOptions({ viewMode: ViewMode.card });
    store.setViewOptions({ viewMode: ViewMode.table });
    await vi.advanceTimersByTimeAsync(0);

    expect(store.requestedParams).toHaveLength(0);
  });
});
