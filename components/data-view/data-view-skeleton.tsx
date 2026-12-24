import type { ComponentProps } from "react";

import {
  DATA_KANBAN_CARDS_CLASS_NAME,
  DATA_KANBAN_COLUMN_CLASS_NAME,
  DATA_KANBAN_HEADER_CLASS_NAME,
  DATA_KANBAN_ROOT_CLASS_NAME,
  DATA_KANBAN_TRACK_CLASS_NAME,
  DATA_VIEW_PAGINATION_RAIL_CLASS_NAME,
} from "@/components/data-view/data-view-geometry";
import { SkeletonShape as Shape, type SkeletonMotionPhase } from "@/components/page-state/skeleton-shape";
import { cn } from "@/core/utils/cn";

export type DataViewSkeletonSpec =
  | {
      view: "table";
      tableVariant: "contact" | "entity" | "member" | "plain";
      phoneRows?: boolean;
    }
  | { identity: "avatar" | "text"; view: "board" }
  | { toolbar?: boolean; view: "calendar" };

type Props = ComponentProps<"div"> & {
  animated?: boolean;
  spec: DataViewSkeletonSpec;
};

const TABLE_ROWS = Array.from({ length: 18 }, (_, index) => index);
const TABLE_HEADERS = Array.from({ length: 4 }, (_, index) => index);
const TABLE_COLUMNS = Array.from({ length: 3 }, (_, index) => index);
const PHONE_ROWS = Array.from({ length: 12 }, (_, index) => index);
const CARD_ROWS = Array.from({ length: 4 }, (_, index) => index);
const BOARD_COLUMNS = Array.from({ length: 3 }, (_, index) => index);
const BOARD_CARDS = Array.from({ length: 3 }, (_, index) => index);
const CALENDAR_DAYS = Array.from({ length: 35 }, (_, index) => index);
const CALENDAR_WEEKDAYS = Array.from({ length: 7 }, (_, index) => index);

function CardBodySkeleton({
  animated,
  identity,
  rows = 4,
}: {
  animated: boolean;
  identity: "avatar" | "text";
  rows?: number;
}) {
  return (
    <div className="space-y-2">
      <div className={cn("flex items-center gap-2", identity === "avatar" ? "h-6" : "h-5")}>
        {identity === "avatar" && <Shape animated={animated} className="size-6 shrink-0 rounded-md" />}

        <Shape breathe animated={animated} className="h-3 w-2/3" motionPhase={1} />
      </div>

      {CARD_ROWS.slice(0, rows).map((row) => {
        const motionPhase = Math.min(row + 2, 3) as SkeletonMotionPhase;
        return (
          <div key={row} className="flex h-5 items-center justify-between gap-3">
            <Shape animated={animated} className="h-2.5 w-16 shrink-0" motionPhase={motionPhase} />

            <Shape animated={animated} className="h-3 w-20 max-w-[50%]" motionPhase={motionPhase} />
          </div>
        );
      })}
    </div>
  );
}

function PhoneRowsSkeleton({ animated, member }: { animated: boolean; member: boolean }) {
  return (
    <div
      className="h-full min-h-0 divide-y divide-border overflow-auto border-b border-border sm:hidden"
      data-skeleton-scroll-owner="rows"
    >
      {PHONE_ROWS.map((row) => (
        <div key={row} className="space-y-1 px-4 py-3" data-skeleton-group={row % 4}>
          <div className={cn("flex items-center justify-between gap-3", member ? "h-9" : "h-5")}>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {member && <Shape animated={animated} className="size-6 shrink-0 rounded-md" motionPhase={1} />}

              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Shape breathe animated={animated} className="h-3 w-3/5" motionPhase={1} />

                {member && <Shape animated={animated} className="h-2.5 w-4/5" motionPhase={2} />}
              </div>
            </div>

            <Shape animated={animated} className="h-5 w-14 shrink-0 rounded-full" motionPhase={2} />
          </div>

          <div className="flex h-4 items-center gap-3">
            <Shape animated={animated} className="h-2.5 w-24" motionPhase={2} />

            <Shape animated={animated} className="h-2.5 w-20" motionPhase={3} />
          </div>
        </div>
      ))}
    </div>
  );
}

function TableSkeleton({
  animated,
  className,
  variant,
}: {
  animated: boolean;
  className?: string;
  variant: "contact" | "entity" | "member" | "plain";
}) {
  const hasSelection = variant === "contact" || variant === "entity";
  const hasIdentity = variant === "contact" || variant === "member";
  const rowHeight = variant === "member" ? "h-[3.25rem]" : "h-10";
  const columns = hasSelection
    ? "grid-cols-[2.5rem_minmax(12rem,2fr)_repeat(3,minmax(7rem,1fr))]"
    : "grid-cols-[minmax(12rem,2fr)_repeat(3,minmax(7rem,1fr))]";

  return (
    <div className={cn("h-full min-h-0 overflow-auto", className)} data-skeleton-scroll-owner="table">
      <div className="min-w-[48rem]">
        <div className={cn("grid h-8 items-center border-b", columns)}>
          {hasSelection && (
            <div className="px-3">
              <Shape animated={animated} className="size-4 rounded-[4px]" />
            </div>
          )}

          {TABLE_HEADERS.map((cell) => (
            <div key={cell} className="px-3">
              <Shape animated={animated} breathe={cell === 0} className={cn("h-2.5", cell === 0 ? "w-20" : "w-16")} />
            </div>
          ))}
        </div>

        {TABLE_ROWS.map((row) => (
          <div
            key={row}
            className={cn("grid items-center border-b last:border-b-0", columns, rowHeight)}
            data-skeleton-group={row % 4}
          >
            {hasSelection && (
              <div className="px-3">
                <Shape animated={animated} className="size-4 rounded-[4px]" />
              </div>
            )}

            <div className="flex items-center gap-2 px-3">
              {hasIdentity && <Shape animated={animated} className="size-6 shrink-0 rounded-md" motionPhase={1} />}

              <div className={cn("flex min-w-0 flex-1 flex-col", variant === "member" && "gap-1")}>
                <Shape breathe animated={animated} className="h-3 w-28" motionPhase={1} />

                {variant === "member" && <Shape animated={animated} className="h-2.5 w-36" motionPhase={2} />}
              </div>
            </div>

            {TABLE_COLUMNS.map((cell) => (
              <div key={cell} className="px-3">
                <Shape
                  animated={animated}
                  className={cn("h-3", cell === 1 ? "w-20" : "w-16")}
                  motionPhase={cell < 2 ? 2 : 3}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function BoardSkeleton({ animated, identity }: { animated: boolean; identity: "avatar" | "text" }) {
  return (
    <div
      className={cn(DATA_KANBAN_ROOT_CLASS_NAME, "h-full")}
      data-skeleton-scroll-owner="board"
      data-slot="kanban-root"
    >
      <div className={DATA_KANBAN_TRACK_CLASS_NAME}>
        {BOARD_COLUMNS.map((column) => (
          <div key={column} className={DATA_KANBAN_COLUMN_CLASS_NAME} data-skeleton-group={column % 4}>
            <div className={DATA_KANBAN_HEADER_CLASS_NAME}>
              <Shape breathe animated={animated} className="h-6 w-28 rounded-full" motionPhase={1} />
            </div>

            <div className={DATA_KANBAN_CARDS_CLASS_NAME}>
              {BOARD_CARDS.map((card) => (
                <div key={card} className="flex flex-col gap-2 rounded-xl border border-border bg-card py-3 shadow-xs">
                  <div className="px-3">
                    <CardBodySkeleton animated={animated} identity={identity} rows={card === 0 ? 4 : 3} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CalendarSkeleton({ animated, toolbar }: { animated: boolean; toolbar: boolean }) {
  return (
    <div className="flex h-full min-h-0 flex-col" data-skeleton-scroll-owner="calendar">
      {toolbar && (
        <div data-skeleton-toolbar className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <Shape animated={animated} className="size-8 rounded-md" motionPhase={1} />

          <Shape animated={animated} className="h-8 w-16 rounded-md" motionPhase={1} />

          <Shape animated={animated} className="size-8 rounded-md" motionPhase={1} />

          <Shape breathe animated={animated} className="ml-2 h-3.5 w-32" motionPhase={2} />

          <Shape animated={animated} className="ml-auto hidden h-8 w-56 rounded-lg sm:block" motionPhase={3} />
        </div>
      )}

      <div className="grid shrink-0 grid-cols-7 border-b">
        {CALENDAR_WEEKDAYS.map((day) => (
          <div key={day} className="p-2">
            <Shape animated={animated} className="h-2.5 w-8" motionPhase={2} />
          </div>
        ))}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-5">
        {CALENDAR_DAYS.map((day) => (
          <div
            key={day}
            className="flex min-h-16 flex-col gap-1.5 border-r border-b p-1.5 [&:nth-child(7n)]:border-r-0"
            data-skeleton-group={day % 4}
          >
            <Shape animated={animated} className="h-2.5 w-4" motionPhase={2} />

            {day % 3 === 1 && <Shape breathe animated={animated} className="h-4 w-full rounded-sm" motionPhase={3} />}

            {day % 5 === 2 && <Shape animated={animated} className="h-4 w-2/3 rounded-sm" motionPhase={3} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function PaginationSkeleton({ animated }: { animated: boolean }) {
  return (
    <div data-skeleton-pagination className={DATA_VIEW_PAGINATION_RAIL_CLASS_NAME} data-skeleton-group="3">
      <Shape breathe animated={animated} className="h-3 w-32" />

      <div className="flex items-center gap-0.5">
        <Shape animated={animated} className="h-8 w-14 rounded-md" motionPhase={1} />

        <Shape animated={animated} className="size-8 rounded-md" motionPhase={2} />

        <Shape animated={animated} className="size-8 rounded-md" motionPhase={3} />

        <Shape animated={animated} className="size-8 rounded-md" motionPhase={3} />
      </div>
    </div>
  );
}

export function DataViewSkeleton({ animated = true, className, spec, ...props }: Props) {
  return (
    <div
      aria-hidden="true"
      className={cn("flex size-full min-h-0 flex-col", className)}
      data-page-skeleton-empty={!animated || undefined}
      data-page-skeleton-loading={animated || undefined}
      data-skeleton-kind="data-view"
      data-skeleton-variant={
        spec.view === "table" ? spec.tableVariant : spec.view === "board" ? spec.identity : spec.view
      }
      data-skeleton-view={spec.view}
      {...props}
    >
      <div className="min-h-0 flex-1">
        {spec.view === "table" ? (
          <>
            {spec.phoneRows && <PhoneRowsSkeleton animated={animated} member={spec.tableVariant === "member"} />}

            <TableSkeleton
              animated={animated}
              className={spec.phoneRows ? "max-sm:hidden" : undefined}
              variant={spec.tableVariant}
            />
          </>
        ) : spec.view === "board" ? (
          <BoardSkeleton animated={animated} identity={spec.identity} />
        ) : (
          <CalendarSkeleton animated={animated} toolbar={spec.toolbar ?? true} />
        )}
      </div>

      {animated && spec.view === "table" && <PaginationSkeleton animated={animated} />}
    </div>
  );
}
