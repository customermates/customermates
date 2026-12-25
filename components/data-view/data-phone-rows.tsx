"use client";

import type { ReactNode } from "react";
import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";

import { Fragment } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { AppChip } from "@/components/chip/app-chip";
import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { ITEM_REVEAL_GROUP_CLASS, ItemActions } from "@/components/ui/item-actions";
import { useNavigateToHref } from "@/components/shared/use-navigate-to-href";
import { cn } from "@/core/utils/cn";

import { DataViewItemLayout } from "./data-view-item-layout";
import { useGroupLabel, visibleGroups } from "./group-label";
import { isInteractiveClick } from "./is-interactive-click";

type Props<E extends HasId> = {
  store: BaseDataViewStore<E>;
  renderCard: (item: E) => ReactNode;
  header?: ReactNode;
  className?: string;
  onRowClick?: (item: E) => void;
  onRowSelect?: (item: E) => void;
  rowActions?: (item: E) => ReactNode;
  onRowHref?: (item: E) => string | undefined;
  rowFocusKey?: (item: E) => string | undefined;
  rowLabel?: (item: E) => string;
};

export const DataPhoneRows = observer(function DataPhoneRows<E extends HasId>({
  store,
  renderCard,
  header,
  className,
  onRowClick,
  onRowSelect,
  rowActions,
  onRowHref,
  rowFocusKey,
  rowLabel,
}: Props<E>) {
  const t = useTranslations();
  const navigateToHref = useNavigateToHref();
  const groupLabel = useGroupLabel(store.groupingResult);
  const groups = visibleGroups(store.groupingResult);
  const itemsById = new Map(store.items.map((item) => [item.id, item]));
  const renderPhoneRow = (item: E) => {
    const href = onRowHref?.(item);
    const label = rowLabel?.(item) ?? t("Common.actions.open");
    const open = () => {
      if (onRowSelect) onRowSelect(item);
      else if (onRowClick) onRowClick(item);
      else if (href) navigateToHref(href);
    };
    return (
      <ItemActions key={item.id} href={href}>
        <li
          className={cn(
            ITEM_REVEAL_GROUP_CLASS,
            "group/row relative px-4 py-3 transition-colors hover:bg-accent data-[state=selected]:bg-selected",
          )}
          data-focus-target={rowFocusKey?.(item)}
          data-row-id={item.id}
          data-state={store.selectedIds.has(item.id) ? "selected" : undefined}
        >
          {onRowSelect && <div className="absolute inset-0" role="presentation" onClick={open} />}

          {!onRowSelect && !href && onRowClick && (
            <button
              aria-label={label}
              className={cn("absolute inset-0", FOCUS_EDGE_CLASS)}
              type="button"
              onClick={open}
            />
          )}

          {!onRowSelect && href && (
            <a
              aria-label={label}
              className={cn("absolute inset-0", FOCUS_EDGE_CLASS)}
              href={href}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1) return;
                event.preventDefault();
                event.stopPropagation();
                open();
              }}
            />
          )}

          <div
            className="pointer-events-none relative [&_[data-add-property]]:pointer-events-auto [&_[data-chip-column]]:pointer-events-auto [&_[data-edit-target]]:pointer-events-auto [&_[data-in-place-editor]]:pointer-events-auto"
            role="presentation"
            onClick={(event) => {
              if (!event.currentTarget.contains(event.target as Node) || isInteractiveClick(event)) return;
              event.currentTarget.parentElement
                ?.querySelector<HTMLElement>(":scope > a, :scope > button")
                ?.focus({ preventScroll: true });
              open();
            }}
          >
            {renderCard(item)}
          </div>

          {rowActions && (
            <div className="absolute top-2 right-2">
              <DataViewItemLayout.Provider value="card">{rowActions(item)}</DataViewItemLayout.Provider>
            </div>
          )}
        </li>
      </ItemActions>
    );
  };
  return (
    <ul
      aria-busy={store.isRefreshing || undefined}
      className={cn(
        "divide-y divide-border border-b border-border transition-opacity",
        store.isRefreshing && "opacity-60 delay-200",
        className,
      )}
      data-phone-rows=""
      data-slot="table"
    >
      {header && <li className="px-4 py-2 text-xs text-muted-foreground">{header}</li>}

      {!store.isGrouped
        ? store.items.map(renderPhoneRow)
        : groups.map((group) => (
            <Fragment key={group.key}>
              <li className="flex items-center gap-2 bg-muted/40 px-4 py-2" data-slot="group-header-row">
                {group.color ? (
                  <AppChip size="sm" variant={group.color}>
                    <span className="truncate">{groupLabel(group)}</span>
                  </AppChip>
                ) : (
                  <span className="min-w-0 truncate text-sm font-medium">{groupLabel(group)}</span>
                )}

                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{group.count}</span>
              </li>

              {group.itemIds.flatMap((id) => {
                const item = itemsById.get(id);
                return item ? [renderPhoneRow(item)] : [];
              })}

              {group.hasMore && (
                <li className="px-2 py-1" data-slot="group-load-more">
                  <Button
                    disabled={store.isRefreshing}
                    size="sm"
                    type="button"
                    variant="ghost"
                    onClick={() => store.loadMoreInGroup(group.key)}
                  >
                    {t("Common.actions.loadMore")}
                  </Button>
                </li>
              )}
            </Fragment>
          ))}

      {store.isGrouped && store.groupingResult?.overflow && (
        <li className="px-4 py-2 text-xs text-muted-foreground" data-slot="group-overflow">
          {t("DataView.groupOverflow", { count: store.groupingResult.overflow.shown })}
        </li>
      )}
    </ul>
  );
});
