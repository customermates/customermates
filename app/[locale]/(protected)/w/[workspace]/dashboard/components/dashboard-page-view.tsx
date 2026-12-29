"use client";

import type { DiscoveredRecordTypes } from "@/features/records/discover-record-types.interactor";
import type { DashboardWidgets } from "@/features/widget/get-widgets.interactor";
import type { UnfinishedSetup } from "@/ee/workspace-setup/unfinished-setup";
import type { ExampleRecordsNotice as ExampleRecords } from "@/ee/workspace-setup/example-record.schema";
import type { ComponentType, ReactNode } from "react";
import type { Layout, ResponsiveLayouts } from "react-grid-layout/legacy";

import { BarChart3 } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isRecordCalendarWidget, isRecordWidget } from "@/features/widget/widget.schema";
import { WidgetDataDrawer, type WidgetDataSelection } from "./widget-data-drawer";
import type { RecordContributionGroup } from "@/features/records/record-contribution.schema";
import type { CalendarDate } from "@/features/record-calendar/calendar-date";

import "@/styles/react-grid-layout.css";

import { AgentStarterActions } from "@/app/components/agent-chat/suggested-questions";
import { ExampleRecordsNotice } from "@/app/components/example-records/example-records-notice";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { UnfinishedSetupNotice } from "@/app/components/workspace-setup/unfinished-setup-notice";
import { TopBarPrimaryButton } from "@/components/shared/top-bar-action-buttons";
import { useModalRegistration } from "@/components/modal/use-modal-registration";
import { PageState } from "@/components/page-state/page-state";
import { connectDataViewUrlSync } from "@/components/data-view/data-view-url-sync";
import { DataViewViewsRail } from "@/components/data-view/views/data-view-views-rail";
import { resolveResourcePageState } from "@/components/page-state/resource-page-state";
import { Button } from "@/components/ui/button";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { Breakpoint } from "@/core/types/breakpoint";
import { useTouchInput } from "@/hooks/use-touch-input";
import { useOpenCreateList } from "@/app/components/create-palette/use-open-create-list";

import { DashboardAccentContext, dashboardAccent } from "./dashboard-accent";
import { DashboardPageSkeleton } from "./dashboard-page-skeleton";
import { DASHBOARD_GRID_MARGIN, DASHBOARD_ROW_HEIGHT, GRID_BREAKPOINTS, GRID_COLS } from "./grid.constants";
import { useWidgetSteps } from "./use-widget-steps";
import { WidgetCard } from "./widget-card";
import {
  isInteractiveTarget,
  isWidgetOpeningClick,
  openWidgetEditor,
  WIDGET_INTERACTIVE_SELECTOR,
} from "./widget-interaction";
import { WidgetModal } from "./widget-modal";
import { WidgetModalStore } from "./widget-modal.store";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import type { FocusKind } from "@/components/focus/focus-href";
import { useFocusTarget } from "@/components/focus/focus-target";

function GridLoading() {
  const t = useTranslations();

  return (
    <PageState background={<DashboardPageSkeleton entrance={false} />} label={t("PageState.loading")} state="loading" />
  );
}

const ResponsiveGridLayout = dynamic(
  () =>
    import("react-grid-layout/legacy").then(
      ({ Responsive, WidthProvider }) => WidthProvider(Responsive) as ComponentType<any>,
    ),
  { ssr: false, loading: GridLoading },
);

type Props = {
  dashboard: DashboardWidgets;
  recordTypes?: DiscoveredRecordTypes;
  unfinishedSetup?: UnfinishedSetup | null;
  examples?: ExampleRecords | null;
};

const WIDGET_FOCUS_KINDS: FocusKind[] = ["widget"];

function layoutGeometry(layout: Layout) {
  return JSON.stringify(
    [...layout]
      .sort((left, right) => (left.i < right.i ? -1 : left.i > right.i ? 1 : 0))
      .map(({ i, x, y, w, h }) => ({ i, x, y, w, h })),
  );
}

const DashboardPageViewContent = observer(function DashboardPageView({
  dashboard,
  recordTypes,
  unfinishedSetup = null,
  examples = null,
}: Props) {
  const root = useRootStore();
  const { widgetsStore, recordWorkspaceStore } = root;
  const [widgetModalStore] = useState(() => new WidgetModalStore(root, recordTypes));

  useModalRegistration(widgetModalStore);
  useEffect(() => widgetModalStore.connect(), [widgetModalStore]);
  const { items, layouts } = widgetsStore;
  const accent = useMemo(() => dashboardAccent(items), [items]);
  const readOnlyView = widgetsStore.isActiveViewShared;
  const canAddWidget = widgetModalStore.availableKinds.length > 0 && !readOnlyView;
  const navigation = recordWorkspaceStore.navigation;
  const needsFirstList = navigation?.canManageSchema === true && !navigation.hasLists;
  const openCreateList = useOpenCreateList();
  const [data, setData] = useState<{ selection: WidgetDataSelection; open: boolean; opening: number } | null>(null);
  const openData = useCallback(
    (selection: WidgetDataSelection) =>
      setData((current) => ({ selection, open: true, opening: (current?.opening ?? 0) + 1 })),
    [],
  );
  const closeData = useCallback(() => setData((current) => current && { ...current, open: false }), []);
  const editWidget = useCallback(
    (id: string) => runUserAction(() => openWidgetEditor(widgetModalStore, id)),
    [widgetModalStore],
  );
  const inspectWidget = useCallback(
    (id: string, group: RecordContributionGroup | null = null, label: string | null = null) => {
      const widget = widgetsStore.items.find((item) => item.id === id);
      if (!widget || !isRecordWidget(widget)) {
        if (widgetsStore.isActiveViewShared) return;
        return editWidget(id);
      }
      openData({
        kind: "measure",
        widget,
        group,
        label,
        opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      });
    },
    [widgetsStore, editWidget, openData],
  );
  const inspectCalendarDay = useCallback(
    (id: string, date: CalendarDate, label: string, opener: HTMLElement) => {
      const widget = widgetsStore.items.find((item) => item.id === id);
      if (widget && isRecordCalendarWidget(widget)) openData({ kind: "calendarDay", widget, date, label, opener });
    },
    [widgetsStore, openData],
  );
  useEffect(() => {
    if (recordTypes) widgetModalStore.setRecordTypes(recordTypes);
  }, [recordTypes, widgetModalStore]);
  const touchInput = useTouchInput();
  const pointerStart = useRef<{
    id: string;
    x: number;
    y: number;
    interactive: boolean;
    opener: HTMLElement | null;
  } | null>(null);
  const t = useTranslations();

  useLayoutEffect(() => widgetsStore.setItems(dashboard), [dashboard, widgetsStore]);
  useEffect(() => connectDataViewUrlSync(widgetsStore), [widgetsStore]);

  const gridHost = useRef<HTMLDivElement>(null);
  const { announcement, stepWidget } = useWidgetSteps(gridHost);
  const layoutEditStart = useRef<string | null>(null);
  const layoutEdited = useRef(false);
  const handleLayoutStart = useCallback((layout: Layout) => {
    layoutEditStart.current = layoutGeometry(layout);
  }, []);
  const handleLayoutEdit = useCallback((layout: Layout) => {
    layoutEdited.current = layoutEditStart.current !== null && layoutEditStart.current !== layoutGeometry(layout);
    layoutEditStart.current = null;
  }, []);
  useEffect(() => {
    const host = gridHost.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    let width = host.clientWidth;
    const observer = new ResizeObserver(() => {
      if (host.clientWidth === width) return;
      width = host.clientWidth;
      window.dispatchEvent(new Event("resize"));
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || items.length === 0) return;
    const first = requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
      requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    });
    return () => cancelAnimationFrame(first);
  }, [items.length]);

  useEffect(() => {
    function onPointerUp(event: PointerEvent) {
      if (!pointerStart.current) return;
      const { id, x, y, interactive, opener } = pointerStart.current;
      pointerStart.current = null;
      if (
        isWidgetOpeningClick({
          startX: x,
          startY: y,
          endX: event.clientX,
          endY: event.clientY,
          startedOnInteractive: interactive,
        })
      ) {
        opener?.focus({ preventScroll: true });
        inspectWidget(id);
      }
    }
    document.addEventListener("pointerup", onPointerUp);
    return () => document.removeEventListener("pointerup", onPointerUp);
  }, [inspectWidget]);

  const handlePointerDown = useCallback((id: string, event: React.PointerEvent) => {
    if (event.button !== 0 || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) {
      pointerStart.current = null;
      return;
    }
    pointerStart.current = {
      id,
      x: event.clientX,
      y: event.clientY,
      interactive: isInteractiveTarget(event.target),
      opener: event.currentTarget.querySelector<HTMLElement>(
        '[data-slot="widget-card-open"], [data-slot="widget-card-edit"] button',
      ),
    };
  }, []);
  const pageState = resolveResourcePageState(widgetsStore.dataRequest, items.length);
  useEffect(() => {
    if (pageState === "content") return () => widgetsStore.setBreakpoint(Breakpoint.lg);
  }, [pageState, widgetsStore]);
  useFocusTarget(
    WIDGET_FOCUS_KINDS,
    (target) => {
      if (!widgetsStore.isActiveViewShared) editWidget(target.id);
      return true;
    },
    pageState === "content",
  );
  const topBarActions = useMemo(
    () =>
      pageState !== "loading" && pageState !== "error" && canAddWidget ? (
        <TopBarPrimaryButton
          anchorId="dashboard-add-widget"
          label={t("Dashboard.addCard")}
          onClick={() => widgetModalStore.add(t("Dashboard.activityWidget.title"))}
        />
      ) : null,
    [canAddWidget, pageState, t, widgetModalStore],
  );
  useSetTopBarActions(topBarActions);

  let body: ReactNode;
  switch (pageState) {
    case "loading":
      body = <PageState background={<DashboardPageSkeleton />} label={t("PageState.loading")} state="loading" />;
      break;
    case "error":
      body = (
        <PageState
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => runUserAction(() => widgetsStore.refreshQuery().catch(() => undefined))}
            >
              {t("ErrorCard.retry")}
            </Button>
          }
          description={t("ErrorCard.contactSupport")}
          state="error"
          title={t("ErrorCard.title")}
        />
      );
      break;
    case "true-empty":
      body = (
        <PageState
          action={
            needsFirstList ? (
              <Button size="sm" variant="secondary" onClick={(event) => openCreateList(event.currentTarget)}>
                {t("RecordModel.createList")}
              </Button>
            ) : readOnlyView ? undefined : (
              <AgentStarterActions
                fallback={
                  canAddWidget ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => widgetModalStore.add(t("Dashboard.activityWidget.title"))}
                    >
                      {t("Dashboard.addCard")}
                    </Button>
                  ) : undefined
                }
                pageId="dashboard"
                state="empty"
                surface="page"
              />
            )
          }
          background={<DashboardPageSkeleton animated={false} />}
          description={
            needsFirstList ? t("Common.emptyState.dashboardNoListsBody") : t("Common.emptyState.dashboardBody")
          }
          icon={BarChart3}
          state="empty"
          title={t("Common.emptyState.dashboardTitle")}
        />
      );
      break;
    case "content":
      body = (
        <ResponsiveGridLayout
          breakpoints={GRID_BREAKPOINTS}
          className={
            touchInput
              ? "layout touch-scrollable animate-page-result-in motion-reduce:animate-none"
              : "layout animate-page-result-in motion-reduce:animate-none"
          }
          cols={GRID_COLS}
          compactType="vertical"
          containerPadding={[0, 0]}
          draggableCancel={WIDGET_INTERACTIVE_SELECTOR}
          isDraggable={!touchInput && !readOnlyView}
          isResizable={!readOnlyView}
          layouts={layouts}
          margin={[DASHBOARD_GRID_MARGIN, DASHBOARD_GRID_MARGIN]}
          resizeHandles={["n", "s", "e", "w", "ne", "nw", "se", "sw"]}
          rowHeight={DASHBOARD_ROW_HEIGHT}
          onBreakpointChange={widgetsStore.setBreakpoint}
          onDragStart={handleLayoutStart}
          onDragStop={handleLayoutEdit}
          onLayoutChange={(layout: Layout, nextLayouts: ResponsiveLayouts) => {
            if (!layoutEdited.current || readOnlyView) return;
            layoutEdited.current = false;
            widgetsStore.onLayoutChange(layout, nextLayouts);
          }}
          onResizeStart={handleLayoutStart}
          onResizeStop={handleLayoutEdit}
        >
          {items.map((widget) => (
            <div
              key={widget.id}
              data-focus-target={`widget:${widget.id}`}
              onPointerDown={(event) => handlePointerDown(widget.id, event)}
            >
              <WidgetCard
                readOnly={readOnlyView}
                widget={widget}
                onEdit={() => editWidget(widget.id)}
                onInspect={
                  isRecordWidget(widget) ? (group, label) => inspectWidget(widget.id, group, label) : undefined
                }
                onInspectDay={(date, label, opener) => inspectCalendarDay(widget.id, date, label, opener)}
                onStep={(step) => stepWidget(widget, step)}
              />
            </div>
          ))}
        </ResponsiveGridLayout>
      );
      break;
    default: {
      const exhaustive: never = pageState;
      body = exhaustive;
    }
  }

  return (
    <DashboardAccentContext.Provider value={accent}>
      {data && (
        <WidgetDataDrawer
          key={data.opening}
          open={data.open}
          readOnly={readOnlyView}
          selection={data.selection}
          onClose={closeData}
          onEdit={() => editWidget(data.selection.widget.id)}
          onSelect={(group, label) =>
            setData((current) =>
              current?.selection.kind === "measure"
                ? { ...current, selection: { ...current.selection, group, label } }
                : current,
            )
          }
          onSelectDay={(date, label) =>
            setData((current) =>
              current?.selection.kind === "calendarDay"
                ? { ...current, selection: { ...current.selection, date, label } }
                : current,
            )
          }
        />
      )}

      <DataViewViewsRail
        joinsTopBar
        allLabel={t("Dashboard.mainView")}
        deleteNotice={async (view) => {
          const widgets = await widgetsStore.widgetNamesOfView(view.id);
          return {
            message: t("Dashboard.deleteView", { name: view.name, count: widgets.length }),
            details: widgets,
          };
        }}
        store={widgetsStore}
      />

      <UnfinishedSetupNotice className="mx-4 mt-3 w-auto md:mx-6" initial={unfinishedSetup} />

      <ExampleRecordsNotice className="mx-4 mt-3 w-auto md:mx-6" initial={examples} onChanged={widgetsStore.refresh} />

      <div ref={gridHost} className="relative flex w-full flex-1 flex-col gap-4 p-4 md:gap-6 md:p-6">
        {body}
      </div>

      <span aria-live="polite" className="sr-only" data-widget-steps-status="" role="status">
        {announcement}
      </span>

      <WidgetModal store={widgetModalStore} />
    </DashboardAccentContext.Provider>
  );
});

export const DashboardPageView = serverRenderedClient(DashboardPageViewContent);
