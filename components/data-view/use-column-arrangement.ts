"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { RefObject } from "react";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { useFocusAfterRemoval } from "@/components/ui/use-focus-after-removal";

import { stepColumn, type ColumnStep } from "./column-order";

export function useColumnArrangement<E extends HasId>(
  store: BaseDataViewStore<E>,
  shown: readonly string[],
  table: RefObject<HTMLTableElement | null>,
) {
  const t = useTranslations();
  const focusAfterRemoval = useFocusAfterRemoval();
  const [moved, setMoved] = useState<{ columnId: string; name: string; place: number; total: number }>();
  const isStillThere = moved && shown.length === moved.total && shown[moved.place - 1] === moved.columnId;

  useEffect(() => {
    if (!moved) return;
    table.current
      ?.querySelector(`[data-column-id="${CSS.escape(moved.columnId)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [moved, table]);

  function moveColumn(columnId: string, name: string, step: ColumnStep) {
    const columnOrder = stepColumn({
      order: store.orderedColumns.map(({ uid }) => uid),
      shown,
      columnId,
      step,
      pinned: store.primaryColumnId,
    });
    if (!columnOrder) return;
    store.arrangeColumns({ columnOrder });
    const place = shown.indexOf(columnId) + (step === "left" ? 0 : 2);
    setMoved({ columnId, name, place, total: shown.length });
  }

  function hideColumn(columnId: string) {
    store.arrangeColumns({ hiddenColumns: [...store.hiddenColumns, columnId] });
    focusAfterRemoval({
      container: () => table.current,
      selector: "[data-column-name]",
      index: shown.indexOf(columnId),
      fallback: () => null,
    });
  }

  const announcement = isStillThere
    ? t("DataView.sortMoved", { name: moved.name, place: moved.place, total: moved.total })
    : "";
  return { announcement, hideColumn, moveColumn };
}
