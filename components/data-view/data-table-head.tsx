"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { Prisma } from "@/generated/prisma";
import type { Header } from "@tanstack/react-table";
import type { useColumnArrangement } from "./use-column-arrangement";

import { flexRender } from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronsUpDown,
  EyeOff,
  MoveHorizontal,
  RotateCcw,
} from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ItemActions } from "@/components/ui/item-actions";
import { TableHead } from "@/components/ui/table";
import { useAfterOverlayClose } from "@/components/ui/use-after-overlay-close";
import { cn } from "@/core/utils/cn";

import { canStepColumn, type ColumnStep } from "./column-order";
import { ColumnResizeHandle } from "./column-resize-handle";
import { fixedWidthStyle, leastColumnWidth, type DataTableColumnStyle } from "./data-table-column-style";
import { columnResizeLabel, withoutColumnWidth, type LiveColumnWidth } from "./data-table-resize";

const MENU_CLASS = "min-w-52";

type Props<E extends HasId> = {
  header: Header<E, unknown>;
  store: BaseDataViewStore<E>;
  shown: readonly string[];
  columnStyle?: DataTableColumnStyle;
  live?: LiveColumnWidth;
  arrangement: Pick<ReturnType<typeof useColumnArrangement>, "hideColumn" | "moveColumn">;
  onLiveWidth: (live: LiveColumnWidth | undefined) => void;
};

export const DataTableHead = observer(function DataTableHead<E extends HasId>({
  header,
  store,
  shown,
  columnStyle,
  live,
  arrangement,
  onLiveWidth,
}: Props<E>) {
  const t = useTranslations();
  const nameRef = useRef<HTMLButtonElement>(null);
  const [changingWidth, setChangingWidth] = useState(false);
  const { defer, onCloseAutoFocus } = useAfterOverlayClose();

  const columnId = header.column.id;
  const canSort = header.column.getCanSort();
  const sorted = header.column.getIsSorted();
  const canArrange = store.canArrangeColumns && columnId !== store.primaryColumnId;
  const savedWidth = store.columnWidths[columnId];
  const liveWidth = live?.columnId === columnId ? live.currentWidth : undefined;
  const width = liveWidth ?? savedWidth;
  const title = flexRender(header.column.columnDef.header, header.getContext());
  const name = columnResizeLabel(
    columnId,
    header.column.columnDef.header,
    store.columnsDefinition.find((column) => column.uid === columnId)?.label,
  );

  const sortBy = (direction: Prisma.SortOrder) =>
    store.setQueryOptions({ sortDescriptor: { field: columnId, direction } });
  const resetWidth = () => store.setViewOptions({ columnWidths: withoutColumnWidth(store.columnWidths, columnId) });
  const canStep = (step: ColumnStep) => canStepColumn({ shown, columnId, step, pinned: store.primaryColumnId });
  const afterClose = (run: () => void, keepFocus = false) => defer(run, { keepFocus });

  const menu = (
    <>
      {canSort && (
        <>
          <DropdownMenuItem onSelect={() => afterClose(() => sortBy("asc"))}>
            <ArrowUp aria-hidden className="size-4" />

            {t("Common.sort.ascending")}
          </DropdownMenuItem>

          <DropdownMenuItem onSelect={() => afterClose(() => sortBy("desc"))}>
            <ArrowDown aria-hidden className="size-4" />

            {t("Common.sort.descending")}
          </DropdownMenuItem>

          <DropdownMenuSeparator />
        </>
      )}

      {canArrange && (
        <>
          <DropdownMenuItem
            disabled={!canStep("left")}
            onSelect={() => afterClose(() => arrangement.moveColumn(columnId, name, "left"))}
          >
            <ArrowLeft aria-hidden className="size-4" />

            {t("DataView.views.moveLeft")}
          </DropdownMenuItem>

          <DropdownMenuItem
            disabled={!canStep("right")}
            onSelect={() => afterClose(() => arrangement.moveColumn(columnId, name, "right"))}
          >
            <ArrowRight aria-hidden className="size-4" />

            {t("DataView.views.moveRight")}
          </DropdownMenuItem>

          <DropdownMenuSeparator />
        </>
      )}

      <DropdownMenuItem onSelect={() => afterClose(() => setChangingWidth(true), true)}>
        <MoveHorizontal aria-hidden className="size-4" />

        {t("DataView.changeWidth")}
      </DropdownMenuItem>

      <DropdownMenuItem disabled={savedWidth === undefined} onSelect={() => afterClose(resetWidth)}>
        <RotateCcw aria-hidden className="size-4" />

        {t("DataView.resetWidth")}
      </DropdownMenuItem>

      {canArrange && (
        <>
          <DropdownMenuSeparator />

          <DropdownMenuItem
            disabled={shown.length === 1}
            onSelect={() => afterClose(() => arrangement.hideColumn(columnId))}
          >
            <EyeOff aria-hidden className="size-4" />

            {t("DataView.hideColumn")}
          </DropdownMenuItem>
        </>
      )}
    </>
  );

  const nameButton = (
    <Button
      ref={nameRef}
      aria-keyshortcuts="Shift+F10"
      className="-ml-2 h-8 min-w-0 shrink justify-start !px-2 font-medium uppercase tracking-wide text-muted-foreground aria-expanded:bg-hover aria-expanded:text-foreground"
      data-column-name=""
      size="xs"
      type="button"
      variant="ghost"
      onClick={canSort ? () => sortBy(sorted === "asc" ? "desc" : "asc") : undefined}
    >
      <span className="min-w-0 truncate">{title}</span>

      {canSort &&
        (sorted === "asc" ? (
          <ArrowUp aria-hidden className="size-3 shrink-0" />
        ) : sorted === "desc" ? (
          <ArrowDown aria-hidden className="size-3 shrink-0" />
        ) : (
          <ChevronsUpDown aria-hidden className="size-3 shrink-0 opacity-50" />
        ))}
    </Button>
  );

  return (
    <ItemActions contentClassName={MENU_CLASS} menu={menu} onCloseAutoFocus={onCloseAutoFocus}>
      <TableHead
        aria-label={name}
        aria-sort={canSort ? (sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none") : undefined}
        className={cn(
          "group/resize-header relative cursor-pointer select-none",
          columnStyle?.align === "end" && "text-right [&_button]:ml-auto",
          columnStyle?.flexible && "w-full",
        )}
        data-column-id={columnId}
        style={width != null ? fixedWidthStyle(width) : { minWidth: leastColumnWidth(columnStyle) }}
      >
        <div className="-ml-2 flex min-w-0 items-center gap-1 overflow-hidden pl-2">
          {canSort ? (
            nameButton
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>{nameButton}</DropdownMenuTrigger>

              <DropdownMenuContent align="start" className={MENU_CLASS} onCloseAutoFocus={onCloseAutoFocus}>
                {menu}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <ColumnResizeHandle
          changing={changingWidth}
          className={columnId === shown.at(-1) ? "translate-x-0" : undefined}
          columnId={columnId}
          label={t("DataView.resizeColumn", { column: name })}
          liveWidth={liveWidth}
          measure={(handle) => handle.closest("th")?.getBoundingClientRect().width}
          onChangeEnd={(returnFocus) => {
            setChangingWidth(false);
            if (returnFocus) nameRef.current?.focus();
          }}
          onCommit={(next) => store.setViewOptions({ columnWidth: { uid: columnId, width: next } })}
          onLiveWidth={onLiveWidth}
          onReset={resetWidth}
        />
      </TableHead>
    </ItemActions>
  );
});
