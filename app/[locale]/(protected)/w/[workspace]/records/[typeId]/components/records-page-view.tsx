"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { BellRing, Settings2 } from "lucide-react";

import type { ReactNode } from "react";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";
import type { RecordRow } from "@/features/records/record-presentation";
import type { RecordRef } from "@/features/records/record-model.schema";

import { recordSurfaceKey } from "@/core/data-view/data-view-keys";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useApplyOnChange } from "@/hooks/use-apply-on-change";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { DataViewContent } from "@/components/data-view/data-view-content";
import { DataViewLayout } from "@/components/data-view/data-view-layout";
import { DataViewToolbar } from "@/components/data-view/data-view-toolbar";
import { ListShareDialogs, ListShareRows, type ListShareTarget } from "@/components/data-view/views/list-share-menu";
import { DataViewEmpty } from "@/components/data-view/data-view-empty";
import {
  resolveDataViewPageState,
  resolveDataViewView,
  type DataViewPageState,
  type DataViewView,
} from "@/components/data-view/data-view-state";
import { useDataViewSync } from "@/components/data-view/use-data-view-sync";
import { PageState } from "@/components/page-state/page-state";
import { Button } from "@/components/ui/button";
import { NUMBER_VALUE_TYPES, RecordsStore } from "./records.store";
import { RecordsPageSkeleton } from "./records-page-skeleton";
import { useRecordCardRenderer, useRecordTableColumns } from "./record-table-columns";
import type { DataTableColumnStyle } from "@/components/data-view/data-table-column-style";
import type { RecordFieldView } from "@/features/records/record-model.schema";
import { RowActions } from "@/components/data-view/row-actions";
import { recordDisplayName } from "@/features/records/record-display-name";
import { useImportRequest } from "./use-import-request";
import { useRecordDeletion } from "./use-record-deletion";
import { useRecordRouteReady } from "@/components/records/use-record-route-ready";
import { RecordOperationProgress } from "@/components/records/record-operation-progress";
import { useRecordExport } from "@/features/data-transfer/export/use-record-export";
import { RecordImportDialog } from "./record-import-dialog";
import { RecordCalendarView } from "./record-calendar-view";
import { useClientReady } from "@/core/utils/use-client-ready";
import { RecordMassActions } from "./record-mass-actions";
import { automationOffers } from "./record-offers";
import { canStartAutomation } from "@/app/[locale]/(protected)/w/[workspace]/automations/components/automation-prefill";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";

const END_ALIGNED_TYPES: RecordFieldView["valueType"][] = [
  ...NUMBER_VALUE_TYPES,
  "date",
  "dateTime",
  "dateRange",
  "dateTimeRange",
];

function recordRowName(store: RecordsStore, record: RecordRow, t: ReturnType<typeof useTranslations>) {
  const title = record.fields.find((field) => field.fieldId === store.type?.primaryFieldId)?.result;
  return recordDisplayName(title, store.type?.label, t);
}

type RecordsPageState = DataViewPageState | "calendar" | "calendar-loading";

function resolveRecordsPageState({
  dataState,
  view,
  calendarReady,
}: {
  dataState: DataViewPageState;
  view: DataViewView;
  calendarReady: boolean;
}): RecordsPageState {
  if (view !== "calendar" || dataState === "error") return dataState;
  return calendarReady ? "calendar" : "calendar-loading";
}

const RecordsPageViewContent = observer(function RecordsPageView({
  presentation,
}: {
  presentation: RecordPresentationResult;
}) {
  useRecordRouteReady();
  const root = useRootStore();
  const t = useTranslations();
  const [store] = useState(() => new RecordsStore(root, presentation));
  const [importOpen, setImportOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<ListShareTarget | null>(null);
  const clientReady = useClientReady();
  useApplyOnChange(presentation, store.setPresentation);
  useDataViewSync(store, presentation.result);
  useEffect(
    () =>
      root.recordWorkspaceStore.subscribe(async () => {
        await store.refresh();
      }, store.versionReplaced),
    [root, store],
  );
  useEffect(() => {
    const key = recordSurfaceKey(presentation.typeId);
    root.layoutStore.setRuntimeIdentity({
      scope: "entity",
      key,
      title: store.type?.pluralLabel ?? t("RecordModel.records"),
      pictureUrl: null,
      avatarKind: null,
    });
    return () => root.layoutStore.clearRuntimeIdentity("entity", key);
  }, [root, presentation.typeId, store.type?.pluralLabel, t]);
  const openEditor = useCallback(
    (ref: { typeId: string; recordId?: string }, returnFocusTo?: HTMLElement | null) => {
      const target = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      root.recordWorkspaceStore.open(ref, returnFocusTo ?? target);
    },
    [root],
  );
  const openRelated = useCallback((ref: RecordRef) => openEditor(ref), [openEditor]);
  const openRecord = useCallback(
    (record: RecordRow, returnFocusTo?: HTMLElement | null) => openEditor(record.ref, returnFocusTo),
    [openEditor],
  );
  const recordHref = useCallback((record: RecordRow) => `/records/${record.ref.typeId}/${record.ref.recordId}`, []);
  const view = resolveDataViewView(store.viewMode, store.canBoard, Boolean(store.calendarFields));
  const columns = useRecordTableColumns(store, openRelated, { openRecord });
  const { recordColumns, firstNumberColumnId } = store;
  const primaryColumnId = store.type?.primaryFieldId ?? store.primaryColumnId;
  const columnStyles = useMemo(
    () =>
      new Map(
        recordColumns.map((column): [string, DataTableColumnStyle] => [
          column.id,
          {
            align:
              (column.kind === "field" && END_ALIGNED_TYPES.includes(column.field.valueType)) ||
              column.id === "system:createdAt" ||
              column.id === "system:updatedAt"
                ? "end"
                : undefined,
            emphasis: column.id === primaryColumnId || column.id === firstNumberColumnId,
          },
        ]),
      ),
    [recordColumns, primaryColumnId, firstNumberColumnId],
  );
  const columnStyle = useCallback(
    (columnId: string): DataTableColumnStyle =>
      columnStyles.get(columnId) ?? { align: undefined, emphasis: columnId === primaryColumnId },
    [columnStyles, primaryColumnId],
  );
  const renderCard = useRecordCardRenderer(store, openRelated);
  const deletion = useRecordDeletion({
    onDeleted: () => root.recordWorkspaceStore.invalidate(),
    onPending: (operationId) => store.setBulkState(false, operationId),
  });
  const rowActions = useCallback(
    (record: RecordRow) => {
      const name = recordRowName(store, record, t);
      const canDelete = store.presentation.permittedActions.includes("delete");
      return (
        <RowActions
          name={name}
          onDelete={
            canDelete
              ? () =>
                  deletion.requestDeletion(
                    { ...record, version: store.versionAfterOwnChanges(record) },
                    store.presentation.model.revision,
                    name,
                  )
              : undefined
          }
          onOpen={(returnFocusTo) => openRecord(record, returnFocusTo)}
        />
      );
    },
    [deletion, store, openRecord, t],
  );
  const handleAdd = useCallback(() => openEditor({ typeId: store.presentation.typeId }), [openEditor, store]);
  const handleExport = useRecordExport(store.presentation);
  const handleExportWorkbook = useRecordExport(store.presentation, "xlsx");
  const handleImport = useCallback(() => setImportOpen(true), []);
  const canImport = store.canCreate && store.canExport;
  useImportRequest(canImport, handleImport);
  const addLabel = t("RecordModel.newRecord", { type: store.type?.label ?? t("RecordModel.record") });
  const configureLabel = t("RecordModel.configureList", { list: store.type?.pluralLabel ?? t("RecordModel.records") });
  const modelFields = store.presentation.model.fields;
  const canUseAutomations = canStartAutomation(root.userStore);
  const offers = useMemo(
    () => automationOffers({ canUseAutomations, typeId: presentation.typeId, fields: modelFields }),
    [canUseAutomations, modelFields, presentation.typeId],
  );
  const toolbar = useMemo(
    () => (
      <DataViewToolbar
        addLabel={addLabel}
        anchorScope="records"
        automateHref={offers.automateHref}
        menuActions={[
          ...offers.reminders.map((reminder) => ({
            id: reminder.id,
            href: reminder.href,
            icon: BellRing,
            label: t("AutomationRules.remindBefore", { field: reminder.label }),
          })),
          ...(store.presentation.canManageSchema
            ? [
                {
                  id: "configure",
                  anchorId: "records-configure",
                  href: `/configure?typeId=${presentation.typeId}`,
                  icon: Settings2,
                  label: configureLabel,
                },
              ]
            : []),
        ]}
        searchLabel={t("Common.filters.searchFields.records")}
        shareMenu={<ListShareRows store={store} typeId={presentation.typeId} onShare={setShareTarget} />}
        store={store}
        onAdd={handleAdd}
        onExport={handleExport}
        onExportWorkbook={handleExportWorkbook}
        onImport={handleImport}
      />
    ),
    [
      store,
      store.presentation.canManageSchema,
      handleAdd,
      handleExport,
      handleExportWorkbook,
      handleImport,
      presentation.typeId,
      addLabel,
      configureLabel,
      offers,
      t,
    ],
  );
  useSetTopBarActions(toolbar);
  const dataState = resolveDataViewPageState({
    explicitlyUnpaginated: false,
    hasActiveQuery: Boolean(store.searchTerm?.trim()) || Boolean(store.filters?.length),
    isGrouped: store.isGrouped,
    itemCount: store.items.length,
    request: store.dataRequest,
    hasRequiredData: store.hasRequiredData,
    total: store.pagination?.total,
  });
  const pageState = resolveRecordsPageState({
    dataState,
    view,
    calendarReady: clientReady && store.isReady && (dataState !== "loading" || store.calendarRange !== null),
  });
  const recordName = useCallback((record: RecordRow) => recordRowName(store, record, t), [store, t]);
  let body: ReactNode;
  switch (pageState) {
    case "loading":
    case "calendar-loading":
      body = (
        <PageState background={<RecordsPageSkeleton view={view} />} label={t("PageState.loading")} state="loading" />
      );
      break;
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
    case "filtered-empty":
      body = <DataViewEmpty reason="filtered" store={store} />;
      break;
    case "true-empty":
      body = (
        <DataViewEmpty
          action={
            canImport ? (
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="secondary" onClick={handleAdd}>
                  {addLabel}
                </Button>

                <Button size="sm" variant="secondary" onClick={handleImport}>
                  {t("DataTransfer.import.action")}
                </Button>
              </div>
            ) : undefined
          }
          addLabel={addLabel}
          background={<RecordsPageSkeleton animated={false} view={view} />}
          descriptor={{
            title: t("RecordModel.empty", {
              type: store.type?.pluralLabel ?? t("RecordModel.records"),
            }),
            body: store.canCreate
              ? t("RecordModel.emptyDescription")
              : t("Common.emptyState.readOnlyBody", { plural: store.type?.pluralLabel ?? t("RecordModel.records") }),
          }}
          reason="true-empty"
          store={store}
          onAdd={handleAdd}
        />
      );
      break;
    case "content":
      body = (
        <DataViewContent
          columnStyle={columnStyle}
          columns={columns}
          renderCard={renderCard}
          rowActions={rowActions}
          rowHref={recordHref}
          rowLabel={recordName}
          store={store}
          view={view}
          onRowClick={openRecord}
        />
      );
      break;
    case "calendar":
      body = <RecordCalendarView recordName={recordName} store={store} onOpenRecord={openRecord} />;
      break;
    default: {
      const exhaustive: never = pageState;
      body = exhaustive;
    }
  }
  return (
    <>
      <DataViewLayout showPagination={pageState === "content" && view === "table" && !store.isGrouped} store={store}>
        <RecordMassActions store={store} />

        {store.pendingBulkOperation && (
          <RecordOperationProgress
            operationId={store.pendingBulkOperation}
            onCompleted={store.bulkCompleted}
            onStopped={store.bulkStopped}
          />
        )}

        {store.pendingBoardOperation && (
          <RecordOperationProgress
            operationId={store.pendingBoardOperation}
            onCompleted={store.boardOperationCompleted}
            onStopped={store.boardOperationStopped}
          />
        )}

        {body}
      </DataViewLayout>

      <RecordImportDialog
        model={store.presentation.model}
        open={importOpen}
        schemaRevision={store.presentation.model.revision}
        typeId={presentation.typeId}
        onImported={() => root.recordWorkspaceStore.invalidate()}
        onOpenChange={setImportOpen}
      />

      <ListShareDialogs
        listLabel={store.type?.pluralLabel ?? t("RecordModel.records")}
        store={store}
        target={shareTarget}
        typeId={presentation.typeId}
        onClose={() => setShareTarget(null)}
      />
    </>
  );
});

export const RecordsPageView = serverRenderedClient(RecordsPageViewContent);
