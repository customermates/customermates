"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useColumnLabel } from "./use-column-label";
import { usePageRange } from "./use-page-range";

type Props<E extends HasId> = {
  store: BaseDataViewStore<E>;
  getScrollElement: () => HTMLElement | null;
};

export const DataViewRefreshStatus = observer(function DataViewRefreshStatus<E extends HasId>({
  store,
  getScrollElement,
}: Props<E>) {
  const t = useTranslations();
  const columnLabel = useColumnLabel();
  const pageRange = usePageRange(store);
  const [message, setMessage] = useState("");
  const { dataRequest, sortDescriptor } = store;
  const keepsRows = dataRequest?.status === "refreshing" && dataRequest.keepsRows === true;
  const settled = dataRequest?.status === "ready";
  const sortedBy = sortDescriptor && `${sortDescriptor.field}:${sortDescriptor.direction}`;
  const shown = useRef({ keptRows: false, sortedBy });

  function sortMessage() {
    if (!sortDescriptor) return "";
    const { field, direction } = sortDescriptor;
    const column = store.columnsDefinition.find((entry) => entry.uid === field)?.label ?? columnLabel(field);
    return direction === "desc"
      ? t("Common.table.sortedDescending", { column })
      : t("Common.table.sortedAscending", { column });
  }

  useEffect(() => {
    if (keepsRows) {
      shown.current.keptRows = true;
      setMessage("");
      return;
    }
    if (!settled) return;
    if (shown.current.keptRows) {
      setMessage(sortedBy !== shown.current.sortedBy ? sortMessage() : pageRange);
      const list = getScrollElement();
      if (list) list.scrollTop = 0;
    }
    shown.current = { keptRows: false, sortedBy };
  }, [keepsRows, settled, sortedBy]);

  return (
    <span aria-live="polite" className="sr-only" data-list-refresh-status="" role="status">
      {message}
    </span>
  );
});
