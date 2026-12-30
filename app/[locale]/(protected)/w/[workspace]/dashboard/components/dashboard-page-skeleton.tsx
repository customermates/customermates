import { SkeletonShape as Shape } from "@/components/page-state/skeleton-shape";

import { DASHBOARD_GRID_MARGIN, DASHBOARD_ROW_HEIGHT } from "./grid.constants";
import { WIDGET_CARD_BODY_CLASS, WIDGET_CARD_HEADER_CLASS } from "./widget-card-frame";
import { cn } from "@/core/utils/cn";

type Props = { animated?: boolean; entrance?: boolean };

const NUMBER_ROWS = 2;
const CHART_ROWS = 7;
const NUMBER_CARDS = [0, 1, 2, 3];
const CHART_CARDS = [
  { id: 4, span: "@min-[961px]:col-span-5", bars: [45, 72, 58, 88, 64] },
  { id: 5, span: "@min-[961px]:col-span-7", bars: [38, 52, 66, 48, 80, 72, 90] },
];

function cardHeight(rows: number) {
  return rows * DASHBOARD_ROW_HEIGHT + (rows - 1) * DASHBOARD_GRID_MARGIN;
}

const CARD_CLASS = "flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs";
const SAVED_VIEWS = [0, 1, 2];

export function DashboardRouteSkeleton() {
  return (
    <div data-page-skeleton-loading className="flex w-full flex-col">
      <div
        className="flex gap-1 border-b border-border px-4 ps-[calc(1rem+var(--safe-left,0px))] pe-[calc(1rem+var(--safe-right,0px))] pt-1 pb-4"
        data-joins-top-bar=""
      >
        {SAVED_VIEWS.map((view) => (
          <Shape key={view} animated className="h-7 w-20 shrink-0 rounded-full" motionPhase={1} />
        ))}
      </div>

      <div className="p-4 md:p-6">
        <DashboardPageSkeleton />
      </div>
    </div>
  );
}

export function DashboardPageSkeleton({ animated = true, entrance = true }: Props) {
  return (
    <div
      data-dashboard-page-skeleton
      aria-hidden="true"
      className="@container"
      data-page-skeleton-empty={!animated || undefined}
      data-page-skeleton-loading={(animated && entrance) || undefined}
      data-skeleton-kind="dashboard"
    >
      <div
        className="grid grid-cols-1 content-start @min-[421px]:grid-cols-2 @min-[961px]:grid-cols-12"
        style={{ gap: DASHBOARD_GRID_MARGIN }}
      >
        {NUMBER_CARDS.map((card) => (
          <div
            key={card}
            className={cn(CARD_CLASS, "@min-[961px]:col-span-3")}
            data-dashboard-card={card}
            data-skeleton-group={card}
            style={{ height: cardHeight(NUMBER_ROWS) }}
          >
            <div className={cn("flex", WIDGET_CARD_HEADER_CLASS)}>
              <Shape breathe animated={animated} className="h-3.5 w-28" />
            </div>

            <div className={cn("flex flex-1 items-end", WIDGET_CARD_BODY_CLASS)}>
              <Shape animated={animated} className="h-7 w-24" motionPhase={1} />
            </div>
          </div>
        ))}

        {CHART_CARDS.map((card) => (
          <div
            key={card.id}
            className={cn(CARD_CLASS, "@min-[421px]:col-span-2", card.span)}
            data-dashboard-card={card.id}
            data-skeleton-group={card.id}
            style={{ height: cardHeight(CHART_ROWS) }}
          >
            <div className={cn("flex", WIDGET_CARD_HEADER_CLASS)}>
              <Shape breathe animated={animated} className="h-3.5 w-36" />

              <Shape animated={animated} className="h-2.5 w-20" motionPhase={1} />
            </div>

            <div className={cn("flex min-h-0 flex-1 items-end gap-3", WIDGET_CARD_BODY_CLASS)}>
              {card.bars.map((height, index) => (
                <Shape
                  key={index}
                  animated={animated}
                  breathe={index === 0}
                  className="flex-1"
                  motionPhase={index < 3 ? 2 : 3}
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
