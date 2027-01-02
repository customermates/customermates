"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { ResizablePanelDefinition } from "@/components/layout/resizable-panels";
import { ResizablePanels } from "@/components/layout/resizable-panels";
import { mergeStoredPanelSizes, readStoredPanelSizes } from "@/components/layout/resizable-panels.utils";
import { useP13nColumnWidths } from "@/components/shared/use-p13n-column-widths";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/core/utils/cn";

type DetailPanel = "details" | "activities";

export type EntityDetailPanelLayout = {
  initial?: Readonly<Record<string, number>>;
  p13nId?: string;
  persistenceScope: string;
};

const PANEL_SIZES: Record<DetailPanel, { minimumSize: number; defaultSize: number }> = {
  details: { minimumSize: 320, defaultSize: 640 },
  activities: { minimumSize: 320, defaultSize: 360 },
};

export function EntityDetailPanels({
  details,
  activities,
  summary,
  initialPanel = "details",
  panelLayout,
}: {
  details: ReactNode;
  activities?: ReactNode;
  summary?: ReactNode;
  initialPanel?: DetailPanel;
  panelLayout?: EntityDetailPanelLayout;
}) {
  const t = useTranslations();
  const id = useId();
  const [activePanel, setActivePanel] = useState<DetailPanel>(initialPanel);
  const [isSplit, setIsSplit] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  const hasTabs = Boolean(activities);
  const selectedPanel = activePanel === "activities" && !activities ? "details" : activePanel;
  useEffect(() => {
    const switcher = switcherRef.current;
    if (!switcher) return;
    const update = () => setIsSplit(getComputedStyle(switcher).display === "none");
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(switcher);
    return () => observer.disconnect();
  }, [hasTabs]);
  const panels: { key: DetailPanel; label: string; content: ReactNode }[] = [
    { key: "details", label: t("EntityDetail.overview"), content: details },
    ...(activities
      ? [{ key: "activities" as const, label: t("EntityTimeline.types.activities"), content: activities }]
      : []),
  ];
  const hasActivities = Boolean(activities);
  const panelIds = useMemo<DetailPanel[]>(
    () => ["details", ...(hasActivities ? ["activities" as const] : [])],
    [hasActivities],
  );
  const panelLayoutId = panelIds.join("-");
  const { columnWidths, commitColumnWidths } = useP13nColumnWidths({
    initial: panelLayout?.initial,
    p13nId: panelLayout?.p13nId,
    persistenceScope: panelLayout?.persistenceScope ?? "anonymous",
  });
  const initialPanelSizes = readStoredPanelSizes(columnWidths, panelLayoutId, panelIds);
  const savePanelSizes = useCallback(
    (sizes: readonly number[] | null) =>
      commitColumnWidths((current) => mergeStoredPanelSizes(current, panelLayoutId, panelIds, sizes)),
    [commitColumnWidths, panelIds, panelLayoutId],
  );
  const defaultTemplate = activities ? "minmax(0, 1fr) 1px 360px" : "minmax(0, 1fr)";
  const definitions: ResizablePanelDefinition[] = panels.map((panel) => ({
    id: panel.key,
    label: panel.label,
    controlId: `${id}-${panel.key}-panel`,
    minimumSize: PANEL_SIZES[panel.key].minimumSize,
    defaultSize: PANEL_SIZES[panel.key].defaultSize,
    element: (
      <div
        aria-label={hasTabs && isSplit ? panel.label : undefined}
        aria-labelledby={hasTabs && !isSplit ? `${id}-tab-${panel.key}` : undefined}
        className={cn(
          "min-w-0 scroll-pb-[var(--unsaved-changes-bar-space,0px)] flex-col bg-background",
          FOCUS_EDGE_CLASS,
          selectedPanel === panel.key ? "flex" : "hidden",
          "@6xl/detail:flex @6xl/detail:min-h-0 @6xl/detail:overflow-x-hidden @6xl/detail:overflow-y-auto",
          panel.key === "details" ? "print:block" : "print:hidden",
        )}
        data-detail-panel={panel.key}
        id={`${id}-${panel.key}-panel`}
        role={hasTabs ? (isSplit ? "region" : "tabpanel") : undefined}
        tabIndex={hasTabs && !isSplit ? 0 : undefined}
      >
        {panel.content}
      </div>
    ),
  }));
  return (
    <div className="@container/detail flex min-h-0 w-full flex-1 flex-col print:block print:[container-type:normal]">
      {summary}

      <div className="animate-page-result-in flex min-h-0 w-full flex-1 scroll-pt-12 scroll-pb-[var(--unsaved-changes-bar-space,0px)] flex-col overflow-y-auto motion-reduce:animate-none @6xl/detail:overflow-y-visible print:block print:overflow-visible">
        {hasTabs && (
          <div
            ref={switcherRef}
            data-detail-panel-switcher
            className="sticky top-0 z-10 bg-background @6xl/detail:hidden print:hidden"
          >
            <SegmentedControl
              idPrefix={id}
              items={panels.map((panel) => ({
                value: panel.key,
                label: panel.label,
                controls: `${id}-${panel.key}-panel`,
              }))}
              label={t("EntityDetail.panelSwitcher")}
              listClassName="mx-4 my-2 w-auto"
              value={selectedPanel}
              onValueChange={(value) => setActivePanel(value)}
            />
          </div>
        )}

        <ResizablePanels
          data-detail-grid
          className="grid grid-cols-1 contain-[layout] @6xl/detail:flex-1 @6xl/detail:min-h-0 @6xl/detail:grid-cols-[var(--panel-grid-template)] print:block print:contain-none"
          defaultTemplate={defaultTemplate}
          handleClassName="hidden @6xl/detail:flex"
          initialSizes={initialPanelSizes}
          panels={definitions}
          onSizesCommit={savePanelSizes}
        />
      </div>
    </div>
  );
}
