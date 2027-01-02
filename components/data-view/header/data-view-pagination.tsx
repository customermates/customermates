"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { DataViewPageSize } from "@/core/data-view/data-view-state.schema";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/core/utils/cn";
import { DATA_VIEW_PAGE_SIZES, DEFAULT_DATA_VIEW_PAGE_SIZE } from "@/core/data-view/data-view-state.schema";
import { DATA_VIEW_PAGINATION_RAIL_CLASS_NAME } from "../data-view-geometry";
import { usePageRange } from "../use-page-range";

const PAGE_BUTTON_CLASS =
  "text-muted-foreground hover:text-foreground aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted-foreground aria-disabled:active:scale-100";

type Props<E extends HasId> = {
  store: BaseDataViewStore<E>;
  className?: string;
};

export const DataViewPagination = observer(function DataViewPagination<E extends HasId>({
  store,
  className,
}: Props<E>) {
  const t = useTranslations();
  const page = store.pagination?.page ?? 1;
  const pageSize = store.pagination?.pageSize ?? DEFAULT_DATA_VIEW_PAGE_SIZE;
  const totalPages = store.pagination?.totalPages ?? 1;
  const summary = usePageRange(store);

  function setPage(next: number) {
    if (next < 1 || next > totalPages) return;
    store.setQueryOptions({ pagination: { page: next, pageSize } });
  }

  function setPageSize(next: number) {
    store.setQueryOptions({
      pagination: { page: 1, pageSize: next as DataViewPageSize },
    });
  }

  return (
    <div className={cn(DATA_VIEW_PAGINATION_RAIL_CLASS_NAME, className)}>
      <div className="text-muted-foreground truncate text-sm">{summary}</div>

      <div className="flex shrink-0 items-center gap-0.5 print:hidden">
        <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
          <SelectTrigger
            aria-label={t("Common.table.rowsPerPage")}
            className="text-muted-foreground hover:text-foreground hover:bg-accent w-auto gap-1 border-0 bg-transparent px-2 shadow-none"
            size="sm"
          >
            <SelectValue>{pageSize}</SelectValue>
          </SelectTrigger>

          <SelectContent align="end">
            {DATA_VIEW_PAGE_SIZES.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {size}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          aria-disabled={page <= 1 || undefined}
          aria-label={t("Common.table.previousPage")}
          className={PAGE_BUTTON_CLASS}
          size="icon-sm"
          variant="ghost"
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft className="size-4" />
        </Button>

        <Button
          aria-disabled={page >= totalPages || undefined}
          aria-label={t("Common.table.nextPage")}
          className={PAGE_BUTTON_CLASS}
          size="icon-sm"
          variant="ghost"
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
});
