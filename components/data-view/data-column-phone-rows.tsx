"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { ComponentProps } from "react";
import type { HasId } from "@/core/base/base-data-view.store";

import { flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { cn } from "@/core/utils/cn";

import { DataPhoneRows } from "./data-phone-rows";
import { SelectAllCheckbox, SelectRowCheckbox } from "./selection-checkbox";

export type PhoneRowLayout = {
  details: readonly string[];
  labelled?: readonly string[];
  stacked?: boolean;
  status?: string;
};

type Props<E extends HasId> = Omit<ComponentProps<typeof DataPhoneRows<E>>, "header" | "renderCard" | "onRowSelect"> & {
  columns: ColumnDef<E>[];
  layout: PhoneRowLayout;
};

export const DataColumnPhoneRows = observer(function DataColumnPhoneRows<E extends HasId>({
  columns,
  layout,
  store,
  rowActions,
  ...props
}: Props<E>) {
  const t = useTranslations();
  const table = useReactTable<E>({
    data: store.items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
  });
  const rows = new Map(table.getRowModel().rows.map((row) => [row.original.id, row]));
  const headers = new Map(table.getFlatHeaders().map((header) => [header.column.id, header]));
  const groupedBy = store.isGrouped ? store.groupingResult?.grouping.field : undefined;
  const shown = store.visibleColumns.map((column) => column.uid).filter((uid) => uid !== groupedBy);
  const details = shown.filter((uid) => layout.details.includes(uid));
  const status = shown.find((uid) => uid === layout.status);
  const selecting = store.supportsSelection && store.selectedIds.size > 0;

  const label = (uid: string) => {
    const header = headers.get(uid);
    return header && flexRender(header.column.columnDef.header, header.getContext());
  };

  const renderCard = (item: E) => {
    const row = rows.get(item.id);
    if (!row) return null;
    const cells = new Map(row.getAllCells().map((cell) => [cell.column.id, cell]));
    const value = (uid?: string) => {
      const cell = uid ? cells.get(uid) : undefined;
      return cell && flexRender(cell.column.columnDef.cell, cell.getContext());
    };
    return (
      <div
        className={cn(
          "flex gap-3 [&_:is(a,button,[data-row-control])]:pointer-events-auto [&_.truncate:not([data-slot=badge]_*)]:line-clamp-3 [&_.truncate:not([data-slot=badge]_*)]:whitespace-normal [&_.truncate:not([data-slot=badge]_*)]:wrap-anywhere",
          rowActions && "fine-hover:pr-8",
        )}
      >
        {store.supportsSelection && (
          <SelectRowCheckbox className="mt-0.5 before:size-10" item={item} position={row.index + 1} store={store} />
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className={cn("flex items-start justify-between gap-3", rowActions?.(item) && "touch-input:pr-7")}>
            <div className="min-w-0 text-sm font-medium" data-phone-row-title="">
              {value(store.primaryColumnId)}
            </div>

            {status && (
              <div className="flex min-h-5 shrink-0 items-center" data-phone-row-status="">
                {value(status)}
              </div>
            )}
          </div>

          {details.length > 0 && (
            <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground [&_.text-sm]:text-xs">
              {details.map((uid) => (
                <div
                  key={uid}
                  className={cn(
                    "flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 has-data-empty-value:hidden has-data-[slot=chip-stack]:w-full",
                    layout.stacked && "w-full",
                  )}
                >
                  <dt className={layout.labelled?.includes(uid) ? "shrink-0" : "sr-only"}>{label(uid)}</dt>

                  <dd className="min-w-0 grow">{value(uid)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    );
  };

  return (
    <DataPhoneRows
      {...props}
      header={
        store.supportsSelection && (
          <label className="flex items-center gap-3">
            <SelectAllCheckbox store={store} />

            {t("DataView.selectAllRows")}
          </label>
        )
      }
      renderCard={renderCard}
      rowActions={rowActions}
      store={store}
      onRowSelect={selecting ? (item) => store.toggleItemSelection(item.id) : undefined}
    />
  );
});
