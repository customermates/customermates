"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { ComponentType, ReactNode } from "react";
import type { DataViewView } from "@/components/data-view/data-view-state";
import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { GetResult } from "@/core/base/base-get.interactor";

import { observer } from "mobx-react-lite";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { DataViewContent } from "@/components/data-view/data-view-content";
import { DataViewEmpty } from "@/components/data-view/data-view-empty";
import { DataViewLayout } from "@/components/data-view/data-view-layout";
import { resolveDataViewPageState, resolveDataViewView } from "@/components/data-view/data-view-state";
import { DataViewToolbar } from "@/components/data-view/data-view-toolbar";
import { useDataViewSync } from "@/components/data-view/use-data-view-sync";
import { PageState } from "@/components/page-state/page-state";
import { Button } from "@/components/ui/button";

type Props<Row extends HasId> = {
  anchorScope: string;
  columns: ColumnDef<Row>[];
  descriptor: { title: string; body: string };
  initialRows: GetResult<Row>;
  renderModal?: (row: Row | null, onClose: () => void) => ReactNode;
  searchLabel: string;
  skeleton: ComponentType<{ animated?: boolean; view?: DataViewView }>;
  store: BaseDataViewStore<Row>;
};

export const OperatorListPage = observer(function OperatorListPage<Row extends HasId>({
  anchorScope,
  columns,
  descriptor,
  initialRows,
  renderModal,
  searchLabel,
  skeleton: Skeleton,
  store,
}: Props<Row>) {
  const t = useTranslations();
  const [selected, setSelected] = useState<Row | null>(null);

  useDataViewSync(store, initialRows);
  const view = resolveDataViewView(store.viewMode, store.canBoard);
  const pageState = resolveDataViewPageState({
    explicitlyUnpaginated: false,
    hasActiveQuery: Boolean(store.searchTerm?.trim()) || (store.filters?.length ?? 0) > 0,
    isGrouped: store.isGrouped,
    itemCount: store.items.length,
    request: store.dataRequest,
    total: store.pagination?.total,
  });
  const topBarNode = useMemo(
    () => <DataViewToolbar anchorScope={anchorScope} searchLabel={searchLabel} store={store} />,
    [anchorScope, searchLabel, store],
  );
  useSetTopBarActions(topBarNode);
  let body: ReactNode;
  switch (pageState) {
    case "error":
      body = (
        <PageState
          action={
            <Button size="sm" variant="secondary" onClick={() => store.setQueryOptions({ forceRefresh: true })}>
              {t("ErrorCard.retry")}
            </Button>
          }
          description={t("ErrorCard.contactSupport")}
          state="error"
          title={t("ErrorCard.title")}
        />
      );
      break;
    case "loading":
      body = <PageState background={<Skeleton view={view} />} label={t("PageState.loading")} state="loading" />;
      break;
    case "filtered-empty":
      body = <DataViewEmpty descriptor={descriptor} reason="filtered" store={store} />;
      break;
    case "true-empty":
      body = (
        <DataViewEmpty
          background={<Skeleton animated={false} view={view} />}
          descriptor={descriptor}
          reason="true-empty"
          store={store}
        />
      );
      break;
    case "content":
      body = (
        <DataViewContent
          columns={columns}
          store={store}
          view={view}
          onRowClick={renderModal ? (row) => setSelected(row) : undefined}
        />
      );
      break;
    default: {
      const exhaustive: never = pageState;
      body = exhaustive;
    }
  }
  const current = selected ? (store.items.find((row) => row.id === selected.id) ?? null) : null;

  return (
    <DataViewLayout showPagination={pageState === "content" && view !== "board" && !store.isGrouped} store={store}>
      {body}

      {renderModal?.(current, () => setSelected(null))}
    </DataViewLayout>
  );
});
