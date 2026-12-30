import type { UpdateWidgetLayoutsData } from "@/features/widget/update-widget-layouts.interactor";
import { WidgetKind } from "@/generated/prisma";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RootStore } from "@/core/stores/root.store";
import { Breakpoint } from "@/core/types/breakpoint";
import { DisplayType, type WidgetDto } from "@/features/widget/widget.schema";

const { getWidgetSummariesAction, refreshWidgetsAction, updateWidgetLayoutsAction, captureException } = vi.hoisted(
  () => ({
    getWidgetSummariesAction: vi.fn(),
    refreshWidgetsAction: vi.fn(),
    updateWidgetLayoutsAction: vi.fn(),
    captureException: vi.fn(),
  }),
);

vi.mock("../../actions", () => ({
  getWidgetSummariesAction,
  refreshWidgetsAction,
  updateWidgetLayoutsAction,
}));

vi.mock("@/core/observability/browser", () => ({ captureException }));

vi.mock("@/app/actions", () => ({
  bulkDeleteEntitiesAction: vi.fn(),
  bulkUpdateCustomFieldValuesAction: vi.fn(),
  getCustomColumnsByEntityTypeAction: vi.fn(),
  updateEntityCustomFieldValueAction: vi.fn(),
  upsertP13nAction: vi.fn(),
}));

import { SURFACE } from "@/core/data-view/data-view-keys";
import { registerApplicationErrorHandler } from "@/core/errors/report-application-error";
import { BREAKPOINTS } from "@/constants/breakpoints";
import { placeWidget, placeWidgets } from "@/features/widget/widget-grid";
import { GRID_COLS } from "../grid.constants";
import { WidgetsStore } from "../widgets.store";

const FIRST_ID = "00000000-0000-4000-8000-000000000001";
const SECOND_ID = "00000000-0000-4000-8000-000000000002";

function widget(id: string, x: number, y: number): WidgetDto {
  return {
    companyId: "company-1",
    version: 1,
    viewId: null,
    createdAt: new Date(0),
    data: null,
    status: "ready",
    groupOptions: [],
    displayOptions: { displayType: DisplayType.verticalBarChart },
    measure: {
      source: {
        typeId: "00000000-0000-4000-8000-000000000099",
        filters: [],
        relationships: [],
      },
      aggregation: "count",
      valueFieldId: null,
      groupBy: null,
      groupLimit: 100,
    },
    id,
    isTemplate: false,
    kind: WidgetKind.chart,
    layout: {
      lg: { h: 2, i: id, w: 3, x, y },
    },
    name: id,
    updatedAt: new Date(0),
    userId: "user-1",
  };
}

function fullWidth(id: string, y: number, breakpoints: readonly Breakpoint[] = BREAKPOINTS): WidgetDto {
  const layout = Object.fromEntries(
    breakpoints.map((breakpoint) => [breakpoint, { i: id, x: 0, y, w: GRID_COLS[breakpoint], h: 2 }]),
  );
  return { ...widget(id, 0, y), layout };
}

function layoutResult(layouts: UpdateWidgetLayoutsData["layouts"], version = 2) {
  const ids = new Set(Object.values(layouts).flatMap((items) => items.map((item) => item.i)));
  return {
    ok: true,
    data: [...ids].map((id) => ({
      id,
      version,
      layout: Object.fromEntries(
        Object.entries(layouts).map(([breakpoint, items]) => [breakpoint, items.find((item) => item.i === id)]),
      ),
    })),
  };
}

function reloadedAfter(root: RootStore, items: WidgetDto[], layouts: UpdateWidgetLayoutsData["layouts"]) {
  const saved = new Map(layoutResult(layouts).data.map((entry) => [entry.id, entry.layout]));
  const store = new WidgetsStore(root);
  store.setItems({
    items: items.map((item) => ({ ...item, layout: saved.get(item.id) ?? item.layout })) as WidgetDto[],
  });
  return store;
}

describe("WidgetsStore refresh compatibility", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "vercel");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("offers its saved views before the first result, so their bar has its room in the server HTML", () => {
    const store = new WidgetsStore({} as RootStore);

    expect(store.isReady).toBe(false);
    expect(store.p13nId).toBe(SURFACE.dashboard);
  });

  it("rebuilds layouts through the setItems override and preserves custom columns", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { isLoading: false },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    store.setItems({ items: [widget(FIRST_ID, 0, 0)] });
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(SECOND_ID, 6, 4)],
      },
    });

    await store.refresh();

    expect(store.items.map(({ id }) => id)).toEqual([SECOND_ID]);
    expect(store.layouts.lg).toEqual([{ h: 2, i: SECOND_ID, minH: 2, w: 3, x: 6, y: 0 }]);
    expect(store.layouts.lg).not.toEqual(expect.arrayContaining([expect.objectContaining({ i: FIRST_ID })]));
    expect(store.isReady).toBe(true);
    expect(store.isRefreshing).toBe(false);
    expect(store.dataRequest).toEqual({ status: "ready" });
  });

  it("derives missing narrow breakpoints as full rows: metrics two to a row on md, charts beneath", () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { isLoading: false },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    const metric = (id: string, x: number) =>
      ({
        ...widget(id, x, 0),
        displayOptions: { displayType: DisplayType.number },
        layout: { lg: { i: id, x, y: 0, w: 4, h: 2 } },
      }) as WidgetDto;
    const chartId = "00000000-0000-4000-8000-000000000003";
    store.setItems({
      items: [
        metric(FIRST_ID, 0),
        metric(SECOND_ID, 4),
        { ...widget(chartId, 8, 0), layout: { lg: { i: chartId, x: 8, y: 0, w: 4, h: 7 } } },
      ],
    });
    const geometry = (breakpoint: "md" | "sm" | "xs") =>
      store.layouts[breakpoint]?.map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));
    expect(geometry("md")).toEqual([
      { i: FIRST_ID, x: 0, y: 0, w: 4, h: 2 },
      { i: SECOND_ID, x: 4, y: 0, w: 4, h: 2 },
      { i: chartId, x: 0, y: 2, w: 8, h: 7 },
    ]);
    expect(geometry("sm")?.map(({ w }) => w)).toEqual([2, 2, 4]);
    expect(geometry("xs")?.map(({ x, w }) => [x, w])).toEqual([
      [0, 2],
      [0, 2],
      [0, 2],
    ]);
  });

  it.each([
    ["is moved on a computer", "lg", 2, { x: 3, y: 4, w: 6, h: 2 }],
    ["is resized on a computer", "lg", 2, { x: 0, y: 4, w: 4, h: 3 }],
    ["changes places with the one above it on a phone", "xs", 2, { x: 0, y: 2, w: 2, h: 2 }],
  ] as const)("shows the same phone order after a reload when a widget %s", async (_, breakpoint, index, place) => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { withLoading: (run: () => Promise<unknown>) => run() },
    } as unknown as RootStore;
    const ids = ["1", "2", "3", "4"].map((digit) => `00000000-0000-4000-8000-00000000000${digit}`);
    const items = ids.map((id, row) => ({
      ...widget(id, 0, row * 2),
      layout: { lg: { i: id, x: 0, y: row * 2, w: 6, h: 2 } },
    }));
    const phoneOrder = (store: WidgetsStore) =>
      [...(store.layouts.xs ?? [])].sort((left, right) => left.y - right.y).map(({ i }) => i);
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items } });
    await store.refresh();
    expect(phoneOrder(store)).toEqual(ids);
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts)),
    );

    const above = { x: 0, y: 4, w: 2, h: 2 };
    store.onLayoutChange([], {
      ...store.layouts,
      [breakpoint]: (store.layouts[breakpoint] ?? []).map((item) => {
        if (item.i === ids[index]) return { ...item, ...place };
        return breakpoint === "xs" && item.i === ids[index - 1] ? { ...item, ...above } : item;
      }),
    });
    await vi.waitFor(() => expect(store.items[index]?.version).toBe(2));
    const [{ expectedVersions, layouts }] = updateWidgetLayoutsAction.mock.calls[0] as [UpdateWidgetLayoutsData];
    if (breakpoint === "lg") expect(expectedVersions).toEqual({ [ids[index]]: 1 });
    const shown = phoneOrder(store);

    const saved = new Map(layoutResult(layouts).data.map((entry) => [entry.id, entry.layout]));
    const reloaded = new WidgetsStore(root);
    reloaded.setItems({ items: items.map((item) => ({ ...item, layout: saved.get(item.id) ?? item.layout })) });
    expect(phoneOrder(reloaded)).toEqual(shown);
  });

  it("puts widgets without a phone place back between the ones that have one", () => {
    const store = new WidgetsStore({
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { isLoading: false },
    } as unknown as RootStore);
    const thirdId = "00000000-0000-4000-8000-000000000003";
    const xs = { i: SECOND_ID, x: 0, y: 2, w: 2, h: 2 };
    const second = widget(SECOND_ID, 0, 2);
    store.setItems({
      items: [widget(FIRST_ID, 0, 0), { ...second, layout: { ...second.layout, xs } }, widget(thirdId, 0, 4)],
    });

    expect(Object.fromEntries((store.layouts.xs ?? []).map(({ i, y }) => [i, y]))).toEqual({
      [FIRST_ID]: 0,
      [SECOND_ID]: 2,
      [thirdId]: 4,
    });
  });

  it("shows a new widget last on a phone after another one was deleted", () => {
    const store = new WidgetsStore({
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { isLoading: false },
    } as unknown as RootStore);
    const stacked = (id: string, row: number, phoneRow?: number) => {
      const xs = phoneRow === undefined ? {} : { xs: { i: id, x: 0, y: phoneRow, w: 2, h: 2 } };
      const item = widget(id, 0, row);
      return { ...item, layout: { ...item.layout, ...xs } } as WidgetDto;
    };
    const newId = "00000000-0000-4000-8000-000000000009";
    store.setItems({ items: [stacked(newId, 4), stacked(FIRST_ID, 0, 2), stacked(SECOND_ID, 2, 4)] });

    const phone = [...(store.layouts.xs ?? [])].sort((left, right) => left.y - right.y).map(({ i }) => i);
    expect(phone).toEqual([FIRST_ID, SECOND_ID, newId]);
  });

  it("reports a rejected layout write instead of leaving the dropped promise unhandled", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    const initial = widget(FIRST_ID, 0, 0);
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items: [initial] } });
    await store.refresh();

    const error = new Error("layout write failed");
    updateWidgetLayoutsAction.mockRejectedValueOnce(error);
    const seen: unknown[] = [];
    const unregister = registerApplicationErrorHandler((reported) => seen.push(reported));
    const before = JSON.parse(JSON.stringify(store.layouts)) as typeof store.layouts;
    const moved = {
      ...store.layouts,
      lg: [{ h: 2, i: FIRST_ID, w: 3, x: 1, y: 0 }],
    };

    try {
      store.onLayoutChange([], moved);

      await vi.waitFor(() => expect(seen).toEqual([error]));
      expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(1);
      expect(store.layouts).toEqual(before);
      expect(store.layouts).not.toEqual(moved);
      await vi.waitFor(() => expect(captureException).toHaveBeenCalledExactlyOnceWith(error));
    } finally {
      unregister();
    }
  });

  it("sends the expected widget versions and reloads the dashboard after a version conflict", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { withLoading: (run: () => Promise<unknown>) => run() },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items: [widget(FIRST_ID, 0, 0)] } });
    await store.refresh();

    updateWidgetLayoutsAction.mockResolvedValueOnce({
      ok: false,
      code: "widgetLayoutChanged",
      error: { errors: ["The dashboard changed in the meantime."] },
    });
    const elsewhere = { ...widget(FIRST_ID, 6, 0), version: 2 };
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items: [elsewhere] } });

    store.onLayoutChange([], { ...store.layouts, lg: [{ h: 2, i: FIRST_ID, w: 3, x: 1, y: 0 }] });

    await vi.waitFor(() => expect(refreshWidgetsAction).toHaveBeenCalledTimes(2));
    expect(updateWidgetLayoutsAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ expectedVersions: { [FIRST_ID]: 1 } }),
    );
    await vi.waitFor(() =>
      expect(store.layouts.lg).toEqual([expect.objectContaining({ h: 2, i: FIRST_ID, w: 3, x: 6, y: 0 })]),
    );
    expect(store.items[0]?.version).toBe(2);
  });

  it("reverts the layout when the server rejects the write without throwing", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    const initial = widget(FIRST_ID, 0, 0);
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items: [initial] } });
    await store.refresh();

    updateWidgetLayoutsAction.mockResolvedValueOnce({
      ok: false,
      error: { errors: ["nope"] },
    });
    const before = JSON.parse(JSON.stringify(store.layouts)) as typeof store.layouts;
    const moved = {
      ...store.layouts,
      lg: [{ h: 2, i: FIRST_ID, w: 3, x: 1, y: 0 }],
    };

    store.onLayoutChange([], moved);

    await vi.waitFor(() => expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(store.layouts).toEqual(before));
    expect(store.layouts).not.toEqual(moved);
  });

  it("serializes layout writes and persists only the newest queued arrangement", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(FIRST_ID, 0, 0)],
      },
    });
    await store.refresh();
    const first = Promise.withResolvers<unknown>();
    updateWidgetLayoutsAction
      .mockReturnValueOnce(first.promise)
      .mockImplementation(({ layouts }: UpdateWidgetLayoutsData) => Promise.resolve(layoutResult(layouts, 3)));
    const move = (x: number) => ({
      ...store.layouts,
      lg: [{ h: 2, i: FIRST_ID, w: 3, x, y: 0 }],
    });
    store.onLayoutChange([], move(1));
    store.onLayoutChange([], move(2));
    const final = move(3);
    store.onLayoutChange([], final);
    expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(1);
    first.resolve(layoutResult(updateWidgetLayoutsAction.mock.calls[0][0].layouts));
    await vi.waitFor(() => expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(2));
    expect(updateWidgetLayoutsAction.mock.calls[1][0].layouts.lg).toEqual(final.lg);
    expect(store.layouts).toEqual(final);
  });

  it("still saves a queued arrangement when the dashboard view changes during a layout write", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(FIRST_ID, 0, 0)],
        activeViewKey: "__all__",
      },
    });
    await store.refresh();
    const first = Promise.withResolvers<unknown>();
    updateWidgetLayoutsAction
      .mockReturnValueOnce(first.promise)
      .mockImplementation(({ layouts }: UpdateWidgetLayoutsData) => Promise.resolve(layoutResult(layouts, 3)));
    const move = (x: number) => ({
      ...store.layouts,
      lg: [{ h: 2, i: FIRST_ID, w: 3, x, y: 0 }],
    });
    store.onLayoutChange([], move(1));
    const queued = move(2);
    store.onLayoutChange([], queued);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(SECOND_ID, 0, 0)],
        activeViewKey: "00000000-0000-4000-8000-0000000000aa",
      },
    });
    await store.refresh();
    first.resolve(layoutResult(updateWidgetLayoutsAction.mock.calls[0][0].layouts));
    await vi.waitFor(() => expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(2));
    expect(updateWidgetLayoutsAction.mock.calls[1][0].layouts.lg).toEqual(queued.lg);
    expect(store.items.map(({ id }) => id)).toEqual([SECOND_ID]);
  });

  it("keeps a queued layout after failure and rolls back a later failure to the last successful arrangement", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(FIRST_ID, 0, 0)],
      },
    });
    await store.refresh();
    const first = Promise.withResolvers<unknown>();
    const second = Promise.withResolvers<unknown>();
    const seen: unknown[] = [];
    const unregister = registerApplicationErrorHandler((error) => seen.push(error));
    try {
      updateWidgetLayoutsAction.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      store.onLayoutChange([], {
        ...store.layouts,
        lg: [{ h: 2, i: FIRST_ID, w: 3, x: 1, y: 0 }],
      });
      const latest = {
        ...store.layouts,
        lg: [{ h: 2, i: FIRST_ID, minH: 2, w: 3, x: 2, y: 0 }],
      };
      store.onLayoutChange([], latest);
      const error = new Error("Earlier layout failed");
      first.reject(error);
      await vi.waitFor(() => expect(seen).toEqual([error]));
      await vi.waitFor(() => expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(2));
      expect(store.layouts).toEqual(latest);
      second.resolve(layoutResult(updateWidgetLayoutsAction.mock.calls[1][0].layouts, 3));
      await vi.waitFor(() => expect(store.layouts).toEqual(latest));
      const failure = new Error("Latest layout failed");
      updateWidgetLayoutsAction.mockRejectedValueOnce(failure);
      store.onLayoutChange([], {
        ...latest,
        lg: [{ h: 2, i: FIRST_ID, w: 3, x: 3, y: 0 }],
      });
      await vi.waitFor(() => expect(seen).toEqual([error, failure]));
      expect(store.layouts).toEqual(latest);
    } finally {
      unregister();
    }
  });

  it("rebases queued layouts onto current widgets and rejects another actor's queued writes", async () => {
    for (const replacement of ["collection", "actor"] as const) {
      updateWidgetLayoutsAction.mockReset();
      const root = {
        userStore: { user: { id: "user-1", companyId: "company-1" } },
        localeStore: { getTranslation: (key: string) => key },
        loadingOverlayStore: {
          withLoading: (run: () => Promise<unknown>) => run(),
        },
      } as unknown as RootStore;
      const store = new WidgetsStore(root);
      refreshWidgetsAction.mockResolvedValueOnce({
        ok: true,
        data: {
          items: [widget(FIRST_ID, 0, 0)],
        },
      });
      await store.refresh();
      const pending = Promise.withResolvers<unknown>();
      updateWidgetLayoutsAction
        .mockReturnValueOnce(pending.promise)
        .mockImplementation(({ layouts }: UpdateWidgetLayoutsData) => Promise.resolve(layoutResult(layouts, 3)));
      store.onLayoutChange([], {
        ...store.layouts,
        lg: [{ h: 2, i: FIRST_ID, w: 3, x: 1, y: 0 }],
      });
      store.onLayoutChange([], {
        ...store.layouts,
        lg: [{ h: 2, i: FIRST_ID, w: 3, x: 2, y: 0 }],
      });
      if (replacement === "collection") store.setItems({ items: [widget(SECOND_ID, 6, 4)] });
      else {
        const actor = root.userStore.user;
        if (!actor) throw new Error("The fixture requires an authenticated actor");
        root.userStore.user = { ...actor, id: "user-2" };
      }
      const current = JSON.parse(JSON.stringify(store.layouts)) as typeof store.layouts;
      const seen: unknown[] = [];
      const unregister = registerApplicationErrorHandler((error) => seen.push(error));
      try {
        pending.reject(new Error("Superseded layout failed"));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(store.layouts).toEqual(current);
        expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(1);
        expect(seen).toEqual([]);
      } finally {
        unregister();
      }
    }
  });

  it("saves a step from the menu as a drag is saved, on the grid that is shown, and takes it back when refused", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { withLoading: (run: () => Promise<unknown>) => run() },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    expect(store.stepWidget(FIRST_ID, "moveRight")).toBeNull();
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: { items: [widget(FIRST_ID, 0, 0), widget(SECOND_ID, 3, 0)] },
    });
    await store.refresh();
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts)),
    );

    expect(store.stepWidget(FIRST_ID, "moveLeft")).toBeNull();
    expect(updateWidgetLayoutsAction).not.toHaveBeenCalled();
    expect(store.stepWidget(FIRST_ID, "moveRight")).toMatchObject({ column: 4, columns: 12, place: 2, total: 2 });
    await vi.waitFor(() => expect(store.items.map(({ version }) => version)).toEqual([2, 2]));
    const [saved] = updateWidgetLayoutsAction.mock.calls[0] as [UpdateWidgetLayoutsData];
    expect(saved.expectedVersions).toEqual({ [FIRST_ID]: 1, [SECOND_ID]: 1 });
    expect(saved.layouts.lg).toEqual([
      { i: FIRST_ID, x: 3, y: 0, w: 3, h: 2 },
      { i: SECOND_ID, x: 0, y: 0, w: 3, h: 2 },
    ]);
    expect(saved.layouts).toMatchObject({ xs: [], sm: [], md: [] });

    store.setBreakpoint(Breakpoint.xs);
    const confirmed = JSON.parse(JSON.stringify(store.layouts)) as typeof store.layouts;
    updateWidgetLayoutsAction.mockResolvedValueOnce({ ok: false, error: { errors: ["nope"] } });
    expect(store.stepWidget(FIRST_ID, "moveUp")).toMatchObject({ columns: 2, place: 1, total: 2 });
    expect(updateWidgetLayoutsAction.mock.calls[1][0].layouts.lg).toEqual(saved.layouts.lg);
    expect(store.layoutsRestored).toBe(0);
    await vi.waitFor(() => expect(store.layouts).toEqual(confirmed));
    expect(store.layoutsRestored).toBe(1);
  });

  it("shows the same order again after the first move on a phone, though no widget had a place there", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { withLoading: (run: () => Promise<unknown>) => run() },
    } as unknown as RootStore;
    const ids = ["1", "2", "3", "4"].map((digit) => `00000000-0000-4000-8000-00000000000${digit}`);
    const items = ids.map((id, index) => fullWidth(id, index * 2, [Breakpoint.lg]));
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items } });
    await store.refresh();
    store.setBreakpoint(Breakpoint.xs);
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts)),
    );

    expect(store.stepWidget(ids[3], "moveUp")).toMatchObject({ place: 3, total: 4 });
    await vi.waitFor(() => expect(store.items.map(({ version }) => version)).toEqual([2, 2, 2, 2]));
    const rows = (shown: WidgetsStore) => shown.layouts.xs?.map(({ i, y }) => [i, y]);
    expect(rows(store)).toEqual([
      [ids[0], 0],
      [ids[1], 2],
      [ids[2], 6],
      [ids[3], 4],
    ]);

    const [{ layouts }] = updateWidgetLayoutsAction.mock.calls[0] as [UpdateWidgetLayoutsData];
    expect(layouts).toMatchObject({ sm: [], md: [] });
    expect(rows(reloadedAfter(root, items, layouts))).toEqual(rows(store));
  });

  it.each([
    ["no widget has a place on a phone", [Breakpoint.lg]],
    ["every widget has a place on a phone", [Breakpoint.lg, Breakpoint.xs]],
  ])("writes only the widget resized on a computer and keeps the phone order when %s", async (_, breakpoints) => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { withLoading: (run: () => Promise<unknown>) => run() },
    } as unknown as RootStore;
    const ids = ["1", "2", "3"].map((digit) => `00000000-0000-4000-8000-00000000000${digit}`);
    const items = ids.map((id, index) => fullWidth(id, index * 2, breakpoints));
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items } });
    await store.refresh();
    const phone = JSON.parse(JSON.stringify(store.layouts.xs)) as typeof store.layouts.xs;
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts)),
    );

    expect(store.stepWidget(ids[2], "narrower")).toMatchObject({ width: 11, columns: 12 });
    await vi.waitFor(() => expect(store.items.map(({ version }) => version)).toEqual([1, 1, 2]));
    const [{ expectedVersions, layouts }] = updateWidgetLayoutsAction.mock.calls[0] as [UpdateWidgetLayoutsData];
    expect(expectedVersions).toEqual({ [ids[2]]: 1 });
    expect(layouts).toEqual({
      xs: breakpoints.includes(Breakpoint.xs) ? [{ i: ids[2], x: 0, y: 4, w: 2, h: 2 }] : [],
      sm: [],
      md: [],
      lg: [{ i: ids[2], x: 0, y: 4, w: 11, h: 2 }],
    });
    expect(store.layouts.xs).toEqual(phone);
    expect(reloadedAfter(root, items, layouts).layouts.xs).toEqual(phone);
  });

  describe("a widget moved in a wide window whose narrow widths nobody has arranged", () => {
    const thirdId = "00000000-0000-4000-8000-000000000003";
    const fourthId = "00000000-0000-4000-8000-000000000004";
    const ids = [FIRST_ID, SECOND_ID, thirdId, fourthId];
    const items = () => ids.map((id, index) => widget(id, index * 3, 0));
    const narrow = [Breakpoint.md, Breakpoint.sm, Breakpoint.xs] as const;
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { withLoading: (run: () => Promise<unknown>) => run() },
    } as unknown as RootStore;
    const places = (store: WidgetsStore, breakpoint: Breakpoint) =>
      Object.fromEntries((store.layouts[breakpoint] ?? []).map(({ i, x, y, w, h }) => [i, [x, y, w, h]]));
    const order = (store: WidgetsStore, breakpoint: Breakpoint) =>
      [...(store.layouts[breakpoint] ?? [])]
        .sort((left, right) => left.y - right.y || left.x - right.x)
        .map(({ i }) => i);

    async function shownDashboard(shown = items()) {
      const store = new WidgetsStore(root);
      refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items: shown } });
      await store.refresh();
      return store;
    }

    it("has its new place in the narrower widths at once, and after a reload, without writing them", async () => {
      const store = await shownDashboard();
      expect(order(store, Breakpoint.md)).toEqual(ids);
      updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
        Promise.resolve(layoutResult(layouts)),
      );

      store.stepWidget(FIRST_ID, "moveRight");
      const moved = [SECOND_ID, FIRST_ID, thirdId, fourthId];
      for (const breakpoint of narrow) expect(order(store, breakpoint)).toEqual(moved);
      await vi.waitFor(() => expect(store.items[0]?.version).toBe(2));

      const [{ layouts }] = updateWidgetLayoutsAction.mock.calls[0] as [UpdateWidgetLayoutsData];
      expect(layouts).toMatchObject({ xs: [], sm: [], md: [] });
      const reloaded = reloadedAfter(root, items(), layouts);
      for (const breakpoint of narrow) expect(places(reloaded, breakpoint)).toEqual(places(store, breakpoint));
    });

    it("keeps that place when another widget is moved in a narrower width before a reload", async () => {
      const store = await shownDashboard();
      updateWidgetLayoutsAction.mockImplementation(({ layouts }: UpdateWidgetLayoutsData) =>
        Promise.resolve(layoutResult(layouts, updateWidgetLayoutsAction.mock.calls.length + 1)),
      );
      store.stepWidget(FIRST_ID, "moveRight");
      await vi.waitFor(() => expect(store.items[0]?.version).toBe(2));

      store.setBreakpoint(Breakpoint.md);
      store.stepWidget(fourthId, "moveLeft");
      await vi.waitFor(() => expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(2));
      const arranged = [SECOND_ID, FIRST_ID, fourthId, thirdId];
      expect(order(store, Breakpoint.md)).toEqual(arranged);

      const [{ layouts }] = updateWidgetLayoutsAction.mock.calls[1] as [UpdateWidgetLayoutsData];
      expect(layouts.md).toHaveLength(ids.length);
      expect(layouts).toMatchObject({ xs: [], sm: [] });
      const reloaded = reloadedAfter(root, items(), layouts);
      expect(order(reloaded, Breakpoint.md)).toEqual(arranged);
    });

    it("leaves an arrangement of a narrower width alone, also while that one is being saved", async () => {
      const store = await shownDashboard();
      const first = Promise.withResolvers<unknown>();
      updateWidgetLayoutsAction
        .mockReturnValueOnce(first.promise)
        .mockImplementation(({ layouts }: UpdateWidgetLayoutsData) => Promise.resolve(layoutResult(layouts, 3)));
      store.setBreakpoint(Breakpoint.md);
      store.stepWidget(fourthId, "moveLeft");
      const arranged = places(store, Breakpoint.md);

      store.setBreakpoint(Breakpoint.lg);
      store.stepWidget(FIRST_ID, "moveRight");
      expect(places(store, Breakpoint.md)).toEqual(arranged);
      expect(order(store, Breakpoint.xs)).toEqual([SECOND_ID, FIRST_ID, thirdId, fourthId]);
      first.resolve(layoutResult(updateWidgetLayoutsAction.mock.calls[0][0].layouts));
      await vi.waitFor(() => expect(store.items[0]?.version).toBe(3));

      store.stepWidget(SECOND_ID, "moveRight");
      await vi.waitFor(() => expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(3));
      expect(places(store, Breakpoint.md)).toEqual(arranged);
    });

    it("goes back in every width when the move is refused", async () => {
      const store = await shownDashboard();
      const before = narrow.map((breakpoint) => places(store, breakpoint));
      updateWidgetLayoutsAction.mockResolvedValueOnce({ ok: false, error: { errors: ["nope"] } });

      store.stepWidget(FIRST_ID, "moveRight");
      expect(places(store, Breakpoint.md)).not.toEqual(before[0]);
      await vi.waitFor(() => expect(store.layoutsRestored).toBe(1));
      expect(narrow.map((breakpoint) => places(store, breakpoint))).toEqual(before);
    });

    function savingServer(widgets: WidgetDto[]) {
      const stored = new Map(widgets.map((item) => [item.id, item]));
      updateWidgetLayoutsAction.mockReset();
      updateWidgetLayoutsAction.mockImplementation(({ layouts, expectedVersions }: UpdateWidgetLayoutsData) => {
        const placed = placeWidgets({
          widgets: [...stored.values()],
          requested: layouts.lg.map(({ i, ...placement }) => ({ id: i, kind: WidgetKind.chart, placement })),
        });
        if (!placed.ok) return Promise.resolve({ ok: false, error: { errors: [placed.reason] } });
        const { data } = layoutResult(layouts);
        const saved = data.map((entry) => ({ ...entry, version: expectedVersions[entry.id] + 1 }));
        for (const { id, version, layout } of saved)
          stored.set(id, { ...stored.get(id), version, layout } as unknown as WidgetDto);
        return Promise.resolve({ ok: true, data: saved });
      });
      return stored;
    }

    function expectReloadShowsTheSame(store: WidgetsStore, stored: Map<string, WidgetDto>, message?: string) {
      const reloaded = new WidgetsStore(root);
      reloaded.setItems({ items: [...stored.values()] });
      for (const breakpoint of BREAKPOINTS) {
        expect(places(reloaded, breakpoint), `${message ?? "reload"}, ${breakpoint}`).toEqual(
          places(store, breakpoint),
        );
      }
    }

    it("keeps the order on the screen after a reload when a widget is resized after another was deleted", async () => {
      const halves = ids.map((id, index) => ({
        ...widget(id, 0, 0),
        layout: { lg: { i: id, x: (index % 2) * 6, y: Math.floor(index / 2) * 2, w: 6, h: 2 } },
      }));
      const store = await shownDashboard(halves.map((item) => ({ ...item })));
      const stored = savingServer(halves);
      stored.delete(SECOND_ID);
      await store.removeItem(SECOND_ID);

      store.stepWidget(thirdId, "wider");
      await vi.waitFor(() => expect(store.items.find(({ id }) => id === thirdId)?.version).toBe(2));
      expect(store.layoutsRestored).toBe(0);
      expectReloadShowsTheSame(store, stored);
    });

    it("shows what a reload shows, after any moves, deletions and new widgets in any width", async () => {
      let seed = 11;
      const pick = (count: number) => {
        seed = (seed * 48271) % 2147483647;
        return seed % count;
      };
      const steps = ["moveLeft", "moveRight", "moveUp", "moveDown", "wider", "narrower", "taller", "shorter"] as const;
      const displayTypes = [DisplayType.number, DisplayType.areaChart, DisplayType.verticalBarChart] as const;
      for (let run = 0; run < 60; run++) {
        const store = await shownDashboard(items());
        const stored = savingServer(items());
        const arrangedLater = pick(6);
        let added = ids.length;
        for (let move = 0; move < 8; move++) {
          const shown = store.items.map(({ id }) => id);
          const target = shown[pick(shown.length)];
          const kind = pick(6);
          if (kind === 0 && shown.length > 2) {
            stored.delete(target);
            await store.removeItem(target);
          } else if (kind === 1) {
            added += 1;
            const id = `00000000-0000-4000-8000-${String(added).padStart(12, "0")}`;
            const displayType = displayTypes[pick(displayTypes.length)];
            const placed = placeWidget({ id, kind: WidgetKind.chart, displayType, widgets: [...stored.values()] });
            if (!placed.ok) throw new Error(placed.reason);
            const created = { ...widget(id, 0, 0), layout: { lg: { i: id, ...placed.placement } } };
            stored.set(id, created);
            await store.upsertItem({ ...created });
          }
          store.setBreakpoint(move < arrangedLater ? Breakpoint.lg : BREAKPOINTS[pick(4)]);
          const left = store.items.map(({ id }) => id);
          store.stepWidget(left[pick(left.length)], steps[pick(steps.length)]);
          await new Promise((resolve) => setTimeout(resolve, 0));
          expect(store.layoutsRestored, `run ${run}, move ${move}`).toBe(0);
          expectReloadShowsTheSame(store, stored, `run ${run}, move ${move}`);
        }
      }
    });
  });

  it("sends places the server accepts for a move on a phone after a widget was deleted", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { withLoading: (run: () => Promise<unknown>) => run() },
    } as unknown as RootStore;
    const deleted = "00000000-0000-4000-8000-000000000009";
    const thirdId = "00000000-0000-4000-8000-000000000003";
    const items = [FIRST_ID, deleted, SECOND_ID, thirdId].map((id, index) => fullWidth(id, index * 2));
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({ ok: true, data: { items } });
    await store.refresh();
    await store.removeItem(deleted);
    store.setBreakpoint(Breakpoint.xs);
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts)),
    );

    expect(store.stepWidget(FIRST_ID, "moveDown")).toMatchObject({ place: 2, total: 3 });
    const [{ layouts }] = updateWidgetLayoutsAction.mock.calls[0] as [UpdateWidgetLayoutsData];
    expect(layouts.xs.map(({ i }) => i)).toEqual([FIRST_ID, SECOND_ID, thirdId]);
    expect(
      placeWidgets({
        widgets: items.filter(({ id }) => id !== deleted),
        requested: layouts.lg.map(({ i, ...placement }) => ({ id: i, kind: WidgetKind.chart, placement })),
      }),
    ).toEqual({ ok: true });
  });

  it("retains pending positions across a same-collection data refresh and a subsequent removal", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(FIRST_ID, 0, 0), widget(SECOND_ID, 6, 4)],
      },
    });
    await store.refresh();
    const first = Promise.withResolvers<unknown>();
    const second = Promise.withResolvers<unknown>();
    updateWidgetLayoutsAction.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const move = (x: number) => ({
      ...store.layouts,
      lg: store.layouts.lg?.map((item) => (item.i === FIRST_ID ? { ...item, x } : item)),
    });
    store.onLayoutChange([], move(1));
    store.onLayoutChange([], move(2));
    store.setItems({
      items: [widget(FIRST_ID, 0, 0), widget(SECOND_ID, 6, 4)],
    });
    expect(store.layouts.lg?.find((item) => item.i === FIRST_ID)?.x).toBe(2);
    await store.removeItem(SECOND_ID);
    expect(store.layouts.lg?.map((item) => item.i)).toEqual([FIRST_ID]);
    first.resolve(layoutResult(updateWidgetLayoutsAction.mock.calls[0][0].layouts));
    await vi.waitFor(() => expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(2));
    expect(updateWidgetLayoutsAction.mock.calls[1][0].layouts.lg).toEqual([{ i: FIRST_ID, x: 2, y: 0, w: 3, h: 2 }]);
    second.resolve({
      ok: false,
      error: { errors: ["Rejected latest layout"] },
    });
    await vi.waitFor(() => expect(store.layouts.lg?.find((item) => item.i === FIRST_ID)?.x).toBe(1));
    expect(store.layouts.lg?.map((item) => item.i)).toEqual([FIRST_ID]);
  });

  it("retains confirmed positions after a completed save followed by removing another widget", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(FIRST_ID, 0, 0), widget(SECOND_ID, 6, 0)],
      },
    });
    await store.refresh();
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts)),
    );
    store.onLayoutChange([], {
      ...store.layouts,
      lg: store.layouts.lg?.map((item) => (item.i === FIRST_ID ? { ...item, x: 2 } : item)),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updateWidgetLayoutsAction.mock.calls[0][0].layouts.lg.map((item: { i: string }) => item.i)).toEqual([
      FIRST_ID,
    ]);
    expect(store.items.find((item) => item.id === SECOND_ID)?.version).toBe(1);
    await store.removeItem(SECOND_ID);
    expect(store.layouts.lg?.map((item) => ({ i: item.i, x: item.x }))).toEqual([{ i: FIRST_ID, x: 2 }]);
    expect(updateWidgetLayoutsAction).toHaveBeenCalledTimes(1);
  });

  it("rejects a pre-save refresh and stale server props after a confirmed layout write", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(FIRST_ID, 0, 0)],
      },
    });
    await store.refresh();
    const read = Promise.withResolvers<{ ok: true; data: { items: WidgetDto[] } }>();
    refreshWidgetsAction.mockReturnValueOnce(read.promise);
    const refreshing = store.refresh();
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts)),
    );
    store.onLayoutChange([], {
      ...store.layouts,
      lg: [{ h: 2, i: FIRST_ID, w: 3, x: 2, y: 0 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    read.resolve({ ok: true, data: { items: [widget(FIRST_ID, 0, 0)] } });
    await refreshing;
    expect(store.layouts.lg?.find((item) => item.i === FIRST_ID)?.x).toBe(2);
    store.setItems({ items: [widget(FIRST_ID, 0, 0)] });
    expect(store.layouts.lg?.find((item) => item.i === FIRST_ID)?.x).toBe(2);
    const newer = { ...widget(FIRST_ID, 4, 0), version: 3 };
    store.setItems({ items: [newer] });
    expect(store.layouts.lg?.find((item) => item.i === FIRST_ID)?.x).toBe(4);
  });

  it("retains layout receipts without pretending that an unseen configuration version was read", async () => {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: {
        withLoading: (run: () => Promise<unknown>) => run(),
      },
    } as unknown as RootStore;
    const store = new WidgetsStore(root);
    refreshWidgetsAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [widget(FIRST_ID, 0, 0)],
      },
    });
    await store.refresh();
    updateWidgetLayoutsAction.mockImplementationOnce(({ layouts }: UpdateWidgetLayoutsData) =>
      Promise.resolve(layoutResult(layouts, 4)),
    );
    store.onLayoutChange([], {
      ...store.layouts,
      lg: [{ h: 2, i: FIRST_ID, w: 3, x: 2, y: 0 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.items[0].version).toBe(1);
    store.setItems({
      items: [
        {
          ...widget(FIRST_ID, 0, 0),
          version: 3,
          name: "Concurrent configuration",
        },
      ],
    });
    expect(store.items[0]).toMatchObject({
      name: "Concurrent configuration",
      version: 3,
      layout: { lg: { x: 2 } },
    });
    store.setItems({
      items: [
        {
          ...widget(FIRST_ID, 2, 0),
          version: 4,
          name: "Confirmed configuration",
        },
      ],
    });
    expect(store.items[0]).toMatchObject({
      name: "Confirmed configuration",
      version: 4,
      layout: { lg: { x: 2 } },
    });
  });
});

describe("WidgetsStore widgets of a view", () => {
  const VIEW_ID = "00000000-0000-4000-8000-0000000000a1";
  const OTHER_VIEW_ID = "00000000-0000-4000-8000-0000000000a2";

  function store() {
    const root = {
      localeStore: { getTranslation: (key: string) => key },
      loadingOverlayStore: { isLoading: false },
    } as unknown as RootStore;
    const widgets = new WidgetsStore(root);
    widgets.setItems({ items: [widget(FIRST_ID, 0, 0)] });
    return widgets;
  }

  beforeEach(() => vi.resetAllMocks());

  it("names the loaded widgets of the active view without a request", async () => {
    const widgets = store();

    expect(await widgets.widgetNamesOfView("__all__")).toEqual([FIRST_ID]);
    expect(getWidgetSummariesAction).not.toHaveBeenCalled();
  });

  it("reads the widgets of another view and leaves the shown dashboard unchanged", async () => {
    const widgets = store();
    getWidgetSummariesAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [
          { ...widget(SECOND_ID, 0, 0), viewId: VIEW_ID, name: "Berlin starter" },
          { ...widget(FIRST_ID, 3, 0), viewId: VIEW_ID, name: "Berlin via API" },
        ],
        activeViewKey: VIEW_ID,
      },
    });

    expect(await widgets.widgetNamesOfView(VIEW_ID)).toEqual(["Berlin starter", "Berlin via API"]);
    expect(getWidgetSummariesAction).toHaveBeenCalledExactlyOnceWith(VIEW_ID);
    expect(widgets.items.map(({ id }) => id)).toEqual([FIRST_ID]);
    expect(widgets.activeViewKey).toBe("__all__");
  });

  it("names no widgets when the view can no longer be read", async () => {
    const widgets = store();
    getWidgetSummariesAction.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [{ ...widget(SECOND_ID, 0, 0), viewId: OTHER_VIEW_ID, name: "Other view widget" }],
        activeViewKey: OTHER_VIEW_ID,
      },
    });

    expect(await widgets.widgetNamesOfView(VIEW_ID)).toEqual([]);
  });
});
