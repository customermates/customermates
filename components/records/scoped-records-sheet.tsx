"use client";

import type { ReactNode } from "react";
import type { Filter } from "@/core/base/base-get.schema";
import type { AppModalActionProps } from "@/components/modal/app-modal-action";
import type { RecordRow } from "@/features/records/record-presentation";
import type { RecordRef } from "@/features/records/record-model.schema";

import { useCallback, useEffect, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { ArrowUpRight } from "lucide-react";

import { AppModal, AppModalTitle } from "@/components/modal/app-modal";
import { DataViewContent } from "@/components/data-view/data-view-content";
import { FilterPopover } from "@/components/data-view/header/filter-popover";
import { DataViewDisplayOptions } from "@/components/data-view/header/data-view-display-options";
import { AppCardHeader } from "@/components/card/app-card-header";
import { DataViewPagination } from "@/components/data-view/header/data-view-pagination";
import { PageState } from "@/components/page-state/page-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useRootStore } from "@/core/stores/root-store.provider";
import { ViewMode } from "@/core/base/base-query-builder";
import { ALL_VIEW_KEY } from "@/core/data-view/data-view-keys";
import { DEFAULT_DATA_VIEW_PAGE_SIZE } from "@/core/data-view/data-view-state.schema";
import { actionData } from "@/core/utils/action-data";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { recordDisplayName } from "@/features/records/record-display-name";
import { recordListHref } from "@/features/records/record-list-href";
import { RecordExplorationStore } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-exploration.store";
import {
  useRecordCardRenderer,
  useRecordTableColumns,
} from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-table-columns";

import { RecordOperationProgress } from "./record-operation-progress";

export const ScopedRecordsTable = observer(function ScopedRecordsTable({
  store,
  emptyTitle,
  onOpen,
}: {
  store: RecordExplorationStore;
  emptyTitle: string;
  onOpen?: (ref: RecordRef, opener?: HTMLElement | null) => void;
}) {
  const t = useTranslations();
  const root = useRootStore();
  useEffect(
    () => (onOpen ? root.recordWorkspaceStore.subscribe(() => store.refresh(), store.versionReplaced) : undefined),
    [onOpen, root, store],
  );
  const openRecord = useCallback(
    (record: RecordRow, opener?: HTMLElement | null) => onOpen?.(record.ref, opener),
    [onOpen],
  );
  const openRelated = useCallback((ref: RecordRef) => onOpen?.(ref), [onOpen]);
  const columns = useRecordTableColumns(store, openRelated, onOpen ? { openRecord } : { linkRecords: false });
  const renderCard = useRecordCardRenderer(store, openRelated);
  const name = (record: RecordRow) =>
    recordDisplayName(
      record.fields.find((field) => field.fieldId === store.type?.primaryFieldId)?.result,
      store.type?.label,
      t,
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col border-t" data-linked-records="">
      {store.pendingBoardOperation && (
        <div className="px-6 py-3">
          <RecordOperationProgress
            operationId={store.pendingBoardOperation}
            onCompleted={store.boardOperationCompleted}
            onStopped={store.boardOperationStopped}
          />
        </div>
      )}

      <div
        className={cn(
          "relative min-h-44 flex-1 overflow-auto sm:overflow-hidden *:data-[slot=table-container]:h-full *:data-[slot=table-container]:overflow-auto [&_:is(th,td):first-child]:pl-6 [&_:is(th,td):last-child]:pr-6 [&_li[data-row-id]]:px-6",
          "print:overflow-visible print:*:data-[slot=table-container]:h-auto print:*:data-[slot=table-container]:overflow-visible",
        )}
        data-linked-records-table=""
      >
        {store.dataRequest.status === "refresh-error" ? (
          <PageState
            action={
              <Button variant="secondary" onClick={() => runUserAction(() => store.refresh())}>
                {t("ErrorCard.retry")}
              </Button>
            }
            state="error"
            title={t("ErrorCard.title")}
          />
        ) : store.items.length === 0 ? (
          <PageState state="empty" title={emptyTitle} />
        ) : (
          <DataViewContent
            columns={columns}
            renderCard={renderCard}
            rowHref={onOpen ? (record) => `/records/${record.ref.typeId}/${record.ref.recordId}` : undefined}
            rowLabel={name}
            store={store}
            view="table"
            onRowClick={onOpen ? openRecord : undefined}
          />
        )}
      </div>

      <DataViewPagination className="px-6" store={store} />
    </div>
  );
});

type ScopedRecordsSheetProps = {
  open: boolean;
  title: string;
  summary: (store: RecordExplorationStore | null) => ReactNode;
  typeId: string;
  filter: Filter | null;
  emptyTitle: string;
  idPrefix: string;
  opener: HTMLElement | null;
  fallback?: HTMLElement | null;
  lead?: ReactNode;
  actions?: AppModalActionProps[];
  closeOnOpen?: boolean;
  persistAppearance?: boolean;
  onClose: () => void;
};

export const ScopedRecordsSheet = observer(function ScopedRecordsSheet({
  open: isOpen,
  title,
  summary,
  typeId,
  filter,
  emptyTitle,
  idPrefix,
  opener,
  fallback,
  lead,
  actions = [],
  closeOnOpen = false,
  persistAppearance = false,
  onClose,
}: ScopedRecordsSheetProps) {
  const root = useRootStore();
  const t = useTranslations();
  const [store, setStore] = useState<{ filter: Filter; store: RecordExplorationStore } | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError(!filter);
    if (!filter) return;
    actionData(
      root.recordActions.getRecordPresentationAction(typeId, {
        filters: [filter],
        searchTerm: "",
        viewMode: ViewMode.table,
        grouping: null,
        page: 1,
        pageSize: DEFAULT_DATA_VIEW_PAGE_SIZE,
        viewId: ALL_VIEW_KEY,
      }),
    )
      .then((data) => {
        if (active)
          setStore({ filter, store: new RecordExplorationStore(root, data, [filter], { persistAppearance }) });
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(true);
          reportApplicationError(cause);
        }
      });
    return () => {
      active = false;
    };
  }, [filter, root, typeId, attempt, persistAppearance]);
  const current = store && store.filter === filter ? store.store : null;
  const open = useCallback(
    (ref: RecordRef, trigger?: HTMLElement | null) => {
      if (closeOnOpen) onClose();
      return root.recordWorkspaceStore.open(ref, closeOnOpen ? opener : (trigger ?? opener));
    },
    [closeOnOpen, onClose, root, opener],
  );
  const listHref =
    filter && recordListHref(typeId, [filter, ...(current?.filters ?? [])], { searchTerm: current?.searchTerm });
  return (
    <ScopedRecordsSheetFrame
      actions={[
        ...actions,
        ...(listHref
          ? [
              {
                id: "open-list",
                kind: "navigate" as const,
                icon: ArrowUpRight,
                label: t("RecordModel.openList"),
                href: listHref,
                onNavigate: onClose,
              },
            ]
          : []),
      ]}
      emptyTitle={emptyTitle}
      error={error ? { title: t("ErrorCard.title"), retry: () => setAttempt((value) => value + 1) } : null}
      fallback={fallback}
      idPrefix={idPrefix}
      lead={lead}
      open={isOpen}
      opener={opener}
      searchLabel={t("Common.filters.searchFields.records")}
      store={current}
      summary={summary(current)}
      title={title}
      onClose={onClose}
      onOpen={open}
    />
  );
});

type ScopedRecordsSheetFrameProps = {
  open: boolean;
  title: string;
  summary: ReactNode;
  store: RecordExplorationStore | null;
  error: { title: string; retry?: () => void } | null;
  emptyTitle: string;
  idPrefix: string;
  searchLabel?: string;
  opener: HTMLElement | null;
  fallback?: HTMLElement | null;
  lead?: ReactNode;
  actions?: AppModalActionProps[];
  onOpen?: (ref: RecordRef, opener?: HTMLElement | null) => void;
  onClose: () => void;
};

export const ScopedRecordsSheetFrame = observer(function ScopedRecordsSheetFrame({
  open,
  title,
  summary,
  store,
  error,
  emptyTitle,
  idPrefix,
  searchLabel,
  opener,
  fallback,
  lead,
  actions = [],
  onOpen,
  onClose,
}: ScopedRecordsSheetFrameProps) {
  const t = useTranslations();
  return (
    <AppModal
      sheet
      titleInContent
      actions={actions}
      bodyClassName="flex min-h-0 flex-col overflow-hidden p-0"
      controls={
        store
          ? {
              slots: 2,
              node: (
                <>
                  <FilterPopover compact id={`${idPrefix}-filter`} searchLabel={searchLabel} store={store} />

                  <DataViewDisplayOptions
                    compact
                    active={store.hasLayoutChanges}
                    anchorScope={idPrefix}
                    id={`${idPrefix}-display-options`}
                    store={store}
                  />
                </>
              ),
            }
          : undefined
      }
      focusReturnFallback={fallback}
      focusReturnTarget={opener}
      open={open}
      title={title}
      onClose={onClose}
    >
      <AppCardHeader className="flex-col items-start gap-1 pb-4">
        <AppModalTitle className="w-full truncate text-lg font-semibold">{title}</AppModalTitle>

        <p
          className="line-clamp-2 w-full text-sm text-muted-foreground"
          data-linked-records-summary=""
          id={`${idPrefix}-summary`}
        >
          {summary}
        </p>
      </AppCardHeader>

      {lead}

      {error ? (
        <PageState
          action={
            error.retry ? (
              <Button variant="secondary" onClick={error.retry}>
                {t("ErrorCard.retry")}
              </Button>
            ) : undefined
          }
          state="error"
          title={error.title}
        />
      ) : store ? (
        <ScopedRecordsTable emptyTitle={emptyTitle} store={store} onOpen={onOpen} />
      ) : (
        <div aria-label={t("Loading.text")} className="space-y-3 px-6 py-3" role="status">
          <Skeleton className="h-9" />

          <Skeleton className="h-48" />
        </div>
      )}
    </AppModal>
  );
});
