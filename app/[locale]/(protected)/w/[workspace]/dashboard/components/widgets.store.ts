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

type MutableLayouts = Record<string, LayoutItem[]>;

function geometryOf(widget: WidgetDto, cols: number, persisted?: { w: number; h: number }) {
  const displayType = isRecordWidget(widget) ? widget.displayOptions.displayType : undefined;
  return widgetLayoutGeometry(widget.kind, cols, persisted, displayType);
}

function hasSavedPlace(widget: WidgetDto, breakpoint: Breakpoint) {
  const place = widget.layout?.[breakpoint];
  return place?.x != null && place.y != null;
}

function changedPlaces(
  widgets: WidgetDto[],
  confirmed: UpdateWidgetLayoutsData["layouts"],
  desired: UpdateWidgetLayoutsData["layouts"],
) {
  const isSaved = (id: string, breakpoint: Breakpoint) =>
    widgets.some((widget) => widget.id === id && hasSavedPlace(widget, breakpoint));
  const written = new Map(
    BREAKPOINTS.map((breakpoint) => {
      const before = new Map(confirmed[breakpoint].map((item) => [item.i, JSON.stringify(item)]));
      const moved = desired[breakpoint].filter((item) => before.get(item.i) !== JSON.stringify(item));
      if (breakpoint === Breakpoint.lg || moved.length === 0) return [breakpoint, moved];
      return [breakpoint, desired[breakpoint].filter((item) => moved.includes(item) || !isSaved(item.i, breakpoint))];
    }),
  );
  const changed = new Set([...written.values()].flatMap((items) => items.map((item) => item.i)));
  const layouts = Object.fromEntries(
    BREAKPOINTS.map((breakpoint) => [
      breakpoint,
      desired[breakpoint].filter(
        (item) =>
          changed.has(item.i) &&
          (breakpoint === Breakpoint.lg || isSaved(item.i, breakpoint) || written.get(breakpoint)?.includes(item)),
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
  } | null = null;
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
    const layouts: MutableLayouts = { xs: [], sm: [], md: [], lg: [] };

    for (const breakpoint of [Breakpoint.lg, ...BREAKPOINTS.filter((entry) => entry !== Breakpoint.lg)]) {
      const cols = GRID_COLS[breakpoint];
      const derived: WidgetDto[] = [];
      this.items.forEach((widget) => {
        const layoutItem = widget.layout?.[breakpoint];
        const geometry = geometryOf(widget, cols, layoutItem);
        if (breakpoint !== Breakpoint.lg && !hasSavedPlace(widget, breakpoint)) {
          derived.push(widget);
          return;
        }
        let x = layoutItem?.x;
        let y = layoutItem?.y;
        if (x == null || y == null) {
          const spot = firstFreeSpot(layouts[breakpoint], cols, geometry.w, geometry.h);
          x ??= spot.x;
          y ??= spot.y;
        }
        layouts[breakpoint].push({ x: Math.min(x, Math.max(0, cols - geometry.w)), y, i: widget.id, ...geometry });
      });
      if (derived.length === 0) continue;
      const desktop = new Map(layouts.lg.map((item) => [item.i, item]));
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
        layouts[breakpoint],
      );
      const byId = new Map(derived.map((widget) => [widget.id, widget]));
      for (const rect of packed) {
        const widget = byId.get(rect.id);
        if (!widget) continue;
        const geometry = geometryOf(widget, cols, { w: rect.w, h: rect.h });
        layouts[breakpoint].push({ x: rect.x, y: rect.y, i: rect.id, ...geometry });
      }
    }
    for (const breakpoint of BREAKPOINTS) layouts[breakpoint] = settled(layouts[breakpoint]);

    const sameView = this.layoutViewKey === this.activeViewKey;
    const ownsPending = this.layoutWrite !== null && this.collectionActor === this.layoutActor && sameView;
    this.layouts = ownsPending ? this.rebaseLayouts(layouts, this.layouts) : layouts;
    this.confirmedLayouts = ownsPending ? this.rebaseLayouts(layouts, this.confirmedLayouts) : layouts;
    if (ownsPending && this.pendingLayout) {
      const pendingLayouts = this.rebaseLayouts(layouts, this.pendingLayout.layouts);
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

  onLayoutChange(_: Layout, layouts: ResponsiveLayouts) {
    if (!this.isReady) return;

    const payloadNew = this.normalizeLayouts(layouts);
    const payloadCurrent = this.normalizeLayouts(this.layouts);

    if (JSON.stringify(payloadNew) === JSON.stringify(payloadCurrent)) return;

    const snapshot: ResponsiveLayouts = Object.fromEntries(
      BREAKPOINTS.map((breakpoint) => [breakpoint, toJS(layouts[breakpoint] ?? []).map((item) => ({ ...item }))]),
    );
    this.layouts = snapshot;
    this.pendingLayout = {
      layouts: snapshot,
      payload: payloadNew,
      actor: this.layoutActor,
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
        const { changed, layouts } = changedPlaces(this.items, confirmed, pending.payload);
        if (changed.size === 0) continue;
        const expectedVersions = Object.fromEntries(
          this.items.filter((widget) => changed.has(widget.id)).map((widget) => [widget.id, widget.version]),
        );
        const result = await updateWidgetLayoutsAction({ layouts, expectedVersions });
        if (!ownsActor()) continue;
        if (result.ok) {
          const saved = new Map(result.data.map((widget) => [widget.id, widget]));
          const savedLayouts: ResponsiveLayouts = Object.fromEntries(
            BREAKPOINTS.map((breakpoint) => [
              breakpoint,
              this.items.flatMap((widget) => {
                const committed = saved.get(widget.id);
                const item =
                  committed && committed.version >= widget.version
                    ? committed.layout[breakpoint]
                    : widget.layout?.[breakpoint];
                return item ? [{ ...item, y: item.y ?? 0 }] : [];
              }),
            ]),
          );
          this.confirmedLayouts = this.rebaseLayouts(this.confirmedLayouts, savedLayouts);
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

  private rebaseLayouts(base: ResponsiveLayouts, desired: ResponsiveLayouts): ResponsiveLayouts {
    const widgets = new Map(this.items.map((widget) => [widget.id, widget]));
    return Object.fromEntries(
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
      payload[breakpoint] = (layouts[breakpoint] ?? []).map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));
    });

    return payload;
  }
}
