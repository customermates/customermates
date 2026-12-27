"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";

import { useTranslations } from "next-intl";

import { DEFAULT_DATA_VIEW_PAGE_SIZE } from "@/core/data-view/data-view-state.schema";

export function usePageRange<E extends HasId>(store: BaseDataViewStore<E>) {
  const t = useTranslations();
  const { page = 1, pageSize = DEFAULT_DATA_VIEW_PAGE_SIZE, total } = store.pagination ?? {};
  if (total === undefined) return "";
  if (total === 0) return t("Common.table.paginationEmpty");
  return t("Common.table.paginationRange", {
    from: (page - 1) * pageSize + 1,
    to: Math.min(page * pageSize, total),
    total,
  });
}
