import type { Layout, LayoutItem, ResponsiveLayouts } from "react-grid-layout/legacy";
import type { SavedWidgetLayout, UpdateWidgetLayoutsData } from "@/features/widget/update-widget-layouts.interactor";
import { isRecordWidget, type WidgetDto } from "@/features/widget/widget.schema";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { RootStore } from "@/core/stores/root.store";

import { action, makeObservable, observable, reaction, runInAction, toJS } from "mobx";

import { getWidgetSummariesAction, refreshWidgetsAction, updateWidgetLayoutsAction } from "../actions";

import { GRID_COLS } from "./grid.constants";
import {
  firstFreeSpot,
  packBreakpointLayout,
  settleGrid,
  WIDGET_GRID_MAX_ROW,
  widgetLayoutGeometry,
} from "@/features/widget/widget-grid";
import {
  stepWidgetOnGrid,
  widgetGridPlace,
  widgetGridSteps,
  type WidgetGridPlace,
  type WidgetGridStep,
} from "@/features/widget/widget-grid-steps";
import { DisplayType } from "@/features/widget/widget-display.schema";

import { BaseDataViewStore } from "@/core/base/base-data-view.store";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { BREAKPOINTS } from "@/constants/breakpoints";
import { Breakpoint } from "@/core/types/breakpoint";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { actionData } from "@/core/utils/action-data";

function geometryOf(widget: WidgetDto, cols: number, persisted?: { w: number; h: number }) {
  const displayType = isRecordWidget(widget) ? widget.displayOptions.displayType : undefined;
  return widgetLayoutGeometry(widget.kind, cols, persisted, displayType);
}

function savedPlaces(widgets: WidgetDto[], breakpoint: Breakpoint): LayoutItem[] {
  const cols = GRID_COLS[breakpoint];
  return widgets.flatMap((widget) => {
    const place = widget.layout?.[breakpoint];
    if (place?.x == null || place.y == null) return [];
    const geometry = geometryOf(widget, cols, place);
    return [{ x: Math.min(place.x, Math.max(0, cols - geometry.w)), y: place.y, i: widget.id, ...geometry }];
  });
}

function placeOnly({ i, x, y, w, h }: LayoutItem) {
  return { i, x, y, w, h };
}

function changedPlaces(
  widgets: WidgetDto[],
  confirmed: UpdateWidgetLayoutsData["layouts"],
  shown: UpdateWidgetLayoutsData["layouts"],
  arranged: ReadonlySet<Breakpoint>,
) {
  const isArranged = (breakpoint: Breakpoint) => breakpoint === Breakpoint.lg || arranged.has(breakpoint);
  const saved = new Map(BREAKPOINTS.map((breakpoint) => [breakpoint, savedPlaces(widgets, breakpoint).map(placeOnly)]));
  const isSaved = (id: string, breakpoint: Breakpoint) => saved.get(breakpoint)?.some((item) => item.i === id);
  const desired = Object.fromEntries(
    BREAKPOINTS.map((breakpoint) => [
      breakpoint,
      isArranged(breakpoint) ? shown[breakpoint] : (saved.get(breakpoint) ?? []),
    ]),
  ) as UpdateWidgetLayoutsData["layouts"];
  const differing = (breakpoint: Breakpoint, places: UpdateWidgetLayoutsData["layouts"][Breakpoint]) => {
    const known = new Map(places.map((item) => [item.i, JSON.stringify(item)]));
    return isArranged(breakpoint)
      ? desired[breakpoint].filter((item) => known.get(item.i) !== JSON.stringify(item))
      : [];
  };
  const moved = new Map(BREAKPOINTS.map((breakpoint) => [breakpoint, differing(breakpoint, confirmed[breakpoint])]));
  const hasMoved = [...moved.values()].some((items) => items.length > 0);
  const written = new Map(
    BREAKPOINTS.map((breakpoint) => {
      const displaced = hasMoved ? differing(breakpoint, saved.get(breakpoint) ?? []) : [];
      return [breakpoint, new Set([...(moved.get(breakpoint) ?? []), ...displaced])];
    }),
  );
  const changed = new Set([...written.values()].flatMap((items) => [...items].map((item) => item.i)));
  const layouts = Object.fromEntries(
    BREAKPOINTS.map((breakpoint) => [
      breakpoint,
      desired[breakpoint].filter(
        (item) =>
          changed.has(item.i) &&
          (breakpoint === Breakpoint.lg || isSaved(item.i, breakpoint) || written.get(breakpoint)?.has(item)),
      ),
    ]),
  ) as UpdateWidgetLayoutsData["layouts"];
  return { changed, layouts };
}

function settled(items: LayoutItem[]): LayoutItem[] {
  const places = new Map(settleGrid([], items).map((item) => [item.i, item]));
  return items.flatMap((item) => places.get(item.i) ?? []);
}

export class WidgetsStore extends BaseDataViewStore<WidgetDto> {
  layouts: ResponsiveLayouts = { xs: [], sm: [], md: [], lg: [] };
  breakpoint = Breakpoint.lg;
  layoutsRestored = 0;
  private confirmedLayouts: ResponsiveLayouts = this.layouts;
  private layoutItems: WidgetDto[] | null = null;
  private collectionActor: string | null = null;
  private layoutReceipts = new Map<string, SavedWidgetLayout>();
  private pendingLayout: {
    layouts: ResponsiveLayouts;
    payload: UpdateWidgetLayoutsData["layouts"];
    actor: string | null;
    arranged: ReadonlySet<Breakpoint>;
  } | null = null;
  private arranged = new Set<Breakpoint>();
  private layoutWrite: Promise<void> | null = null;
  private layoutViewKey: string | null = null;
  private layoutConflict = false;

  constructor(rootStore: RootStore) {
    super(rootStore);
    this.p13nId = SURFACE.dashboard;

    makeObservable(this, {
      layouts: observable,
      breakpoint: observable,
      layoutsRestored: observable,
      onLayoutChange: action,
      setBreakpoint: action,
      stepWidget: action,
    });
    reaction(
      () => this.items,
      () => {
        if (this.layoutItems !== this.items) runInAction(() => this.rebuildLayouts());
      },
    );
  }

  get columnsDefinition() {
    return [];
  }

  override get sharesViewState() {
    return false;
  }

  setItems(args: GetResult<WidgetDto>) {
    const current = new Map(this.items.map((widget) => [widget.id, widget]));
    if (this.collectionActor !== this.layoutActor) this.layoutReceipts.clear();
    super.setItems({
      ...args,
      items: args.items.map((widget) => {
        const known = current.get(widget.id);
        if (this.collectionActor === this.layoutActor && known && known.version > widget.version) return known;
        const receipt = this.layoutReceipts.get(widget.id);
        if (receipt && receipt.version > widget.version) return { ...widget, layout: receipt.layout };
        this.layoutReceipts.delete(widget.id);
        return widget;
      }),
    });
    this.rebuildLayouts();
  }

  private rebuildLayouts() {
    const ids = new Set(this.items.map((widget) => widget.id));
    for (const id of this.layoutReceipts.keys()) if (!ids.has(id)) this.layoutReceipts.delete(id);
    const large: LayoutItem[] = [];
    for (const widget of this.items) {
      const cols = GRID_COLS[Breakpoint.lg];
      const place = widget.layout?.lg;
      const geometry = geometryOf(widget, cols, place);
      let x = place?.x;
      let y = place?.y;
      if (x == null || y == null) {
        const spot = firstFreeSpot(large, cols, geometry.w, geometry.h);
        x ??= spot.x;
        y ??= spot.y;
      }
      large.push({ x: Math.min(x, Math.max(0, cols - geometry.w)), y, i: widget.id, ...geometry });
    }
    const layouts = this.withNarrowPlaces({ lg: settled(large) });

    const sameView = this.layoutViewKey === this.activeViewKey;
    const ownsPending = this.layoutWrite !== null && this.collectionActor === this.layoutActor && sameView;
    if (!ownsPending) this.arranged = new Set();
    this.layouts = ownsPending ? this.rebaseLayouts(layouts, this.layouts, this.arranged) : layouts;
    this.confirmedLayouts = ownsPending ? this.rebaseLayouts(layouts, this.confirmedLayouts) : layouts;
    if (ownsPending && this.pendingLayout) {
      const pendingLayouts = this.rebaseLayouts(layouts, this.pendingLayout.layouts, this.pendingLayout.arranged);
      this.pendingLayout = {
        ...this.pendingLayout,
        layouts: pendingLayouts,
        payload: this.normalizeLayouts(pendingLayouts),
      };
    } else if (!ownsPending && sameView) this.pendingLayout = null;
    this.collectionActor = this.layoutActor;
    this.layoutViewKey = this.activeViewKey;
    this.layoutItems = this.items;
  }

  private withNarrowPlaces(layouts: ResponsiveLayouts, arranged?: ReadonlySet<Breakpoint>): ResponsiveLayouts {
    const large = layouts.lg ?? [];
    return Object.fromEntries(
      BREAKPOINTS.map((breakpoint) => {
        const isKept = breakpoint === Breakpoint.lg || arranged?.has(breakpoint);
        return [breakpoint, isKept ? (layouts[breakpoint] ?? []) : this.narrowPlaces(breakpoint, large)];
      }),
    );
  }

  private narrowPlaces(breakpoint: Breakpoint, large: Layout): LayoutItem[] {
    const cols = GRID_COLS[breakpoint];
    const places = savedPlaces(this.items, breakpoint);
    const kept = new Set(places.map((item) => item.i));
    const open = new Map(this.items.filter((widget) => !kept.has(widget.id)).map((widget) => [widget.id, widget]));
    if (open.size === 0) return settled(places);
    const desktop = new Map(large.map((item) => [item.i, item]));
    const packed = packBreakpointLayout(
      this.items.map((widget) => {
        const lg = desktop.get(widget.id);
        return {
          id: widget.id,
          lg: lg ? { x: lg.x, y: lg.y, w: lg.w, h: lg.h } : { x: 0, y: WIDGET_GRID_MAX_ROW, w: cols, h: 6 },
          compact: isRecordWidget(widget) && widget.displayOptions.displayType === DisplayType.number,
        };
      }),
      cols,
      places,
    );
    for (const rect of packed) {
      const widget = open.get(rect.id);
      if (widget) places.push({ x: rect.x, y: rect.y, i: rect.id, ...geometryOf(widget, cols, rect) });
    }
    return settled(places);
  }

  onLayoutChange(_: Layout, layouts: ResponsiveLayouts) {
    if (!this.isReady) return;

    const payloadNew = this.normalizeLayouts(layouts);
    const payloadCurrent = this.normalizeLayouts(this.layouts);

    if (JSON.stringify(payloadNew) === JSON.stringify(payloadCurrent)) return;

    const snapshot: ResponsiveLayouts = Object.fromEntries(
      BREAKPOINTS.map((breakpoint) => [breakpoint, toJS(layouts[breakpoint] ?? []).map((item) => ({ ...item }))]),
    );
    for (const breakpoint of BREAKPOINTS) {
      if (breakpoint === Breakpoint.lg) continue;
      if (JSON.stringify(payloadNew[breakpoint]) !== JSON.stringify(payloadCurrent[breakpoint]))
        this.arranged.add(breakpoint);
    }
    const shown = this.withNarrowPlaces(snapshot, this.arranged);
    this.layouts = shown;
    this.pendingLayout = {
      layouts: shown,
      payload: this.normalizeLayouts(shown),
      actor: this.layoutActor,
      arranged: new Set(this.arranged),
    };
    this.startLayoutWrite();
  }

  setBreakpoint = (breakpoint: Breakpoint) => {
    this.breakpoint = breakpoint;
  };

  widgetSteps(id: string) {
    return widgetGridSteps(this.layouts[this.breakpoint] ?? [], id, GRID_COLS[this.breakpoint]);
  }

  stepWidget(id: string, step: WidgetGridStep): WidgetGridPlace | null {
    if (!this.isReady) return null;
    const cols = GRID_COLS[this.breakpoint];
    const layout = stepWidgetOnGrid(this.layouts[this.breakpoint] ?? [], id, step, cols);
    if (!layout) return null;
    this.onLayoutChange(layout, { ...this.layouts, [this.breakpoint]: layout });
    return widgetGridPlace(layout, id, cols);
  }

  private startLayoutWrite() {
    if (this.layoutWrite) return;
    this.layoutWrite = this.rootStore.loadingOverlayStore
      .withLoading(() => this.saveLayouts())
      .finally(() => {
        this.layoutWrite = null;
        if (!this.pendingLayout) this.arranged = new Set();
        if (this.layoutConflict) {
          this.layoutConflict = false;
          void this.refreshQuery().catch(reportApplicationError);
          return;
        }
        if (this.pendingLayout) this.startLayoutWrite();
      });
    void this.layoutWrite.catch(reportApplicationError);
  }

  private get layoutActor() {
    const user = this.rootStore.userStore?.user;
    return user ? `${user.companyId}:${user.id}` : null;
  }

  private async saveLayouts() {
    while (this.pendingLayout) {
      const pending = this.pendingLayout;
      this.pendingLayout = null;
      const ownsActor = () => pending.actor === this.layoutActor && pending.actor === this.collectionActor;
      if (!ownsActor()) continue;
      try {
        const confirmed = this.normalizeLayouts(this.confirmedLayouts);
        const { changed, layouts } = changedPlaces(this.items, confirmed, pending.payload, pending.arranged);
        if (changed.size === 0) continue;
        const expectedVersions = Object.fromEntries(
          this.items.filter((widget) => changed.has(widget.id)).map((widget) => [widget.id, widget.version]),
        );
        const result = await updateWidgetLayoutsAction({ layouts, expectedVersions });
        if (!ownsActor()) continue;
        if (result.ok) {
          const saved = new Map(result.data.map((widget) => [widget.id, widget]));
          runInAction(() => {
            for (const widget of this.items) {
              const committed = saved.get(widget.id);
              if (committed && committed.version >= widget.version) {
                this.layoutReceipts.set(widget.id, committed);
                if (committed.version <= widget.version + 1) widget.version = committed.version;
                widget.layout = committed.layout;
              }
            }
          });
          const large = this.items.flatMap(({ layout }) => (layout?.lg ? [{ ...layout.lg, y: layout.lg.y ?? 0 }] : []));
          this.confirmedLayouts = this.rebaseLayouts(this.confirmedLayouts, { lg: large });
        } else if (result.code === CustomErrorCode.widgetLayoutChanged) {
          this.pendingLayout = null;
          this.layoutConflict = true;
          this.restoreLayouts(this.confirmedLayouts);
          toastZodErrorTree(result.error);
        } else {
          if (!this.pendingLayout) this.restoreLayouts(this.confirmedLayouts);
          if (this.hasCurrentWidgets(pending.layouts)) toastZodErrorTree(result.error);
        }
      } catch (error) {
        if (!ownsActor()) continue;
        if (!this.pendingLayout) this.restoreLayouts(this.confirmedLayouts);
        if (this.hasCurrentWidgets(pending.layouts)) reportApplicationError(error);
      }
    }
  }

  private hasCurrentWidgets(layouts: ResponsiveLayouts) {
    const ids = new Set(this.items.map((widget) => widget.id));
    return BREAKPOINTS.some((breakpoint) => (layouts[breakpoint] ?? []).some((item) => ids.has(item.i)));
  }

  private rebaseLayouts(
    base: ResponsiveLayouts,
    desired: ResponsiveLayouts,
    arranged?: ReadonlySet<Breakpoint>,
  ): ResponsiveLayouts {
    const widgets = new Map(this.items.map((widget) => [widget.id, widget]));
    const rebased = Object.fromEntries(
      BREAKPOINTS.map((breakpoint) => {
        const overrides = new Map((desired[breakpoint] ?? []).map((item) => [item.i, item]));
        const cols = GRID_COLS[breakpoint];
        return [
          breakpoint,
          settled(
            (base[breakpoint] ?? []).flatMap((item) => {
              const widget = widgets.get(item.i);
              if (!widget) return [];
              const preferred = overrides.get(item.i) ?? item;
              const geometry = geometryOf(widget, cols, preferred);
              return [
                { i: item.i, x: Math.min(preferred.x, Math.max(0, cols - geometry.w)), y: preferred.y, ...geometry },
              ];
            }),
          ),
        ];
      }),
    );
    return this.withNarrowPlaces(rebased, arranged);
  }

  private restoreLayouts(layouts: ResponsiveLayouts) {
    runInAction(() => {
      this.layouts = layouts;
      this.layoutsRestored += 1;
    });
  }

  protected async refreshAction(params?: GetQueryParams) {
    return actionData(refreshWidgetsAction(params?.viewId));
  }

  async widgetNamesOfView(viewId: string): Promise<string[]> {
    if (this.activeViewKey === viewId) return this.items.map((widget) => widget.name);
    const dashboard = await actionData(getWidgetSummariesAction(viewId));
    return dashboard.activeViewKey === viewId ? dashboard.items.map((widget) => widget.name) : [];
  }

  private normalizeLayouts(layouts: ResponsiveLayouts): UpdateWidgetLayoutsData["layouts"] {
    const payload: UpdateWidgetLayoutsData["layouts"] = { xs: [], sm: [], md: [], lg: [] };

    BREAKPOINTS.forEach((breakpoint) => {
      payload[breakpoint] = (layouts[breakpoint] ?? []).map(placeOnly);
    });

    return payload;
  }
}
