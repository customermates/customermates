"use client";

import type { ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { RecordGroupSummaryResult } from "@/features/records/record-grouping.schema";

import { observer } from "mobx-react-lite";
import { useClientReady } from "@/core/utils/use-client-ready";

import type { DataTableColumnStyle } from "./data-table-column-style";
import type { DataViewView } from "./data-view-state";

import { useColumnLabel } from "@/components/data-view/use-column-label";

import { DataColumnPhoneRows, type PhoneRowLayout } from "./data-column-phone-rows";
import { DataKanbanView } from "./data-kanban-view";
import { DataPhoneRows } from "./data-phone-rows";
import { useIsWiderThan } from "@/hooks/use-media-query";
import { useWorkspaceSlug, workspaceHref } from "@/i18n/navigation";
import { DataTable } from "./data-table";

type Props<E extends HasId> = {
  columns: ColumnDef<E>[];
  onRowClick?: (item: E) => void;
  rowHref?: (item: E) => string | undefined;
  rowActions?: (item: E) => ReactNode;
  rowFocusKey?: (item: E) => string | undefined;
  rowLabel?: (item: E) => string;
  renderCard?: (item: E) => ReactNode;
  phoneRow?: PhoneRowLayout;
  columnStyle?: (columnId: string) => DataTableColumnStyle | undefined;
  store: BaseDataViewStore<E>;
  totals?: RecordGroupSummaryResult[];
  view: DataViewView;
  footer?: ReactNode;
};

export const DataViewContent = observer(function DataViewContent<E extends HasId>({
  columns,
  onRowClick,
  rowHref,
  rowActions,
  rowFocusKey,
  rowLabel,
  renderCard,
  phoneRow,
  columnStyle,
  store,
  totals,
  view,
  footer,
}: Props<E>) {
  const interactive = useClientReady();
  const wide = useIsWiderThan("sm");
  const columnLabel = useColumnLabel();
  const workspace = useWorkspaceSlug();
  const href = rowHref
    ? (item: E) => {
        const target = rowHref(item);
        return target && workspaceHref(target, workspace);
      }
    : undefined;
  const byId = new Map(columns.map((column) => [column.id ?? "", column]));
  const resolvedColumns = store.orderedColumns
    .map((tableColumn) => byId.get(tableColumn.uid))
    .filter((column): column is ColumnDef<E> => column !== undefined)
    .map((column) => {
      const withHeader = column.header ? column : { ...column, header: columnLabel(column.id ?? "") };
      return column.id && store.sortableColumnIds.has(column.id)
        ? ({ ...withHeader, accessorKey: column.id } as ColumnDef<E>)
        : ({ ...withHeader, enableSorting: false } as ColumnDef<E>);
    });

  if (view === "table" && (renderCard || phoneRow) && !wide) {
    const rows = {
      className: "animate-page-result-in motion-reduce:animate-none",
      rowActions,
      rowFocusKey,
      rowLabel,
      store,
      onRowClick: interactive ? onRowClick : undefined,
      onRowHref: href,
    };
    return (
      <>
        {phoneRow ? (
          <DataColumnPhoneRows {...rows} columns={resolvedColumns} layout={phoneRow} />
        ) : (
          renderCard && <DataPhoneRows {...rows} renderCard={renderCard} />
        )}

        {footer}
      </>
    );
  }

  if (view === "table" || !renderCard) {
    return (
      <DataTable
        className="animate-page-result-in motion-reduce:animate-none"
        columnStyle={columnStyle}
        columns={resolvedColumns}
        footer={footer}
        rowActions={rowActions}
        rowFocusKey={rowFocusKey}
        store={store}
        totals={totals}
        onRowClick={interactive ? onRowClick : undefined}
        onRowHref={href}
      />
    );
  }

  return (
    <>
      <DataKanbanView
        cardActions={rowActions}
        cardHref={href}
        className="animate-page-result-in motion-reduce:animate-none"
        renderCard={renderCard}
        store={store}
        onCardClick={interactive ? onRowClick : undefined}
      />

      {footer}
    </>
  );
});
