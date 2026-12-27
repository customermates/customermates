"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { ReactNode } from "react";

import { useTranslations } from "next-intl";
import { useCallback, useRef } from "react";

import { ScrollReturnButton } from "@/components/scroll/scroll-return-button";
import { useScrollReturn } from "@/components/scroll/use-scroll-return";

import { DATA_VIEW_PAGE_CLASS_NAME } from "./data-view-geometry";

import { DataViewRefreshStatus } from "./data-view-refresh-status";
import { DataViewPagination } from "./header/data-view-pagination";
import { DataViewViewsRail } from "./views/data-view-views-rail";

type Props<E extends HasId> = {
  children: ReactNode;
  showPagination: boolean;
  store: BaseDataViewStore<E>;
};

export function DataViewLayout<E extends HasId>({ children, showPagination, store }: Props<E>) {
  const t = useTranslations();
  const scrollHostRef = useRef<HTMLDivElement>(null);
  const getScrollElement = useCallback(
    () =>
      scrollHostRef.current?.querySelector<HTMLElement>(
        "[data-slot=table-container],[data-slot=kanban-root],[data-slot=feed-container],[data-phone-rows]",
      ) ?? null,
    [],
  );
  const { isAway, returnToAnchor } = useScrollReturn({
    direction: "top",
    enabled: store.items.length > 0,
    getScrollElement,
  });

  return (
    <div className={DATA_VIEW_PAGE_CLASS_NAME}>
      <DataViewViewsRail joinsTopBar store={store} />

      <DataViewRefreshStatus getScrollElement={getScrollElement} store={store} />

      <div
        ref={scrollHostRef}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden *:data-[slot=table-container]:h-full *:data-[slot=table-container]:overflow-auto *:data-[slot=kanban-root]:h-full *:data-[slot=kanban-root]:overflow-auto *:data-[slot=feed-container]:h-full *:data-[slot=feed-container]:overflow-auto *:data-phone-rows:overflow-auto contain-[layout]"
      >
        {children}

        <ScrollReturnButton
          direction="top"
          isAway={isAway}
          label={t("Common.scroll.backToTop")}
          onReturn={returnToAnchor}
        />
      </div>

      {showPagination && <DataViewPagination store={store} />}
    </div>
  );
}
