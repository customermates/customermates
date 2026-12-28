"use client";

import type { ReactNode } from "react";
import type { RecordDto, RecordRef, RecordType } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";
import type { EmbeddedSublistPage } from "@/features/records/embedded-sublist";

import { useCallback, useEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";

import { DataViewContent } from "@/components/data-view/data-view-content";
import { DataViewPagination } from "@/components/data-view/header/data-view-pagination";
import { ItemCount } from "@/components/data-view/item-count";
import { useModalRegistration } from "@/components/modal/use-modal-registration";
import { RecordOperationProgress } from "@/components/records/record-operation-progress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { focusLost } from "@/components/ui/late-focus";
import { SelectionOptionsSkeleton } from "@/components/forms/selection-loading";
import { recordDisplayName } from "@/features/records/record-display-name";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { relationshipColumnKey } from "@/features/records/record-column.schema";
import { isRecordFieldWritable } from "@/features/records/record-input-value";
import { getRecordEditorAction } from "../../actions";
import { EMBEDDED_PAGE_SIZE } from "@/features/records/embedded-sublist";
import { EmbeddedRecordsStore, embeddedPresentation } from "./embedded-records.store";
import { EntityDetailFieldShell } from "@/components/entity-detail/entity-detail-field-shell";
import { RecordEmbeddedColumns } from "./record-embedded-columns";
import { RecordEditorStore } from "./record-editor.store";
import { RowActions } from "@/components/data-view/row-actions";
import { useRecordCardRenderer, useRecordTableColumns } from "./record-table-columns";
import { useRecordDeletion } from "./use-record-deletion";

const EmbeddedAddLine = observer(function EmbeddedAddLine({
  list,
  type,
  onOpenEditor,
}: {
  list: EmbeddedRecordsStore;
  type: RecordType;
  onOpenEditor: (name?: string) => void;
}) {
  const t = useTranslations();
  const { newChildName: draft, setNewChildName: setDraft } = list;
  const settled = useRef(false);
  const opening = useRef(false);
  const takeFocus = useCallback((input: HTMLInputElement | null) => {
    if (input && (opening.current || focusLost(input))) input.focus();
    opening.current = false;
  }, []);
  const label = t("RecordModel.addEmbedded", { type: type.label });
  const primary = list.fields.find((field) => field.id === type.primaryFieldId);
  const inline = primary && primary.valueType === "text" && isRecordFieldWritable(primary);
  if (draft === null || !primary) {
    return (
      <Button
        className="w-full justify-start px-3 text-muted-foreground"
        data-embedded-add=""
        size="sm"
        type="button"
        variant="ghost"
        onClick={() => {
          if (!inline) return onOpenEditor();
          settled.current = false;
          opening.current = true;
          setDraft("");
        }}
      >
        <Plus className="size-4" />

        {label}
      </Button>
    );
  }
  const commit = () =>
    runUserAction(async () => {
      if (settled.current) return;
      settled.current = true;
      const name = draft.trim();
      setDraft(null);
      if (!name) return;
      const { created } = await list.createChild(primary.id, name);
      if (!created) onOpenEditor(name);
    });
  return (
    <Input
      ref={takeFocus}
      aria-label={label}
      className="h-8"
      data-embedded-draft=""
      data-local-escape=""
      placeholder={primary.label}
      value={draft}
      onBlur={commit}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          settled.current = true;
          setDraft(null);
        }
      }}
    />
  );
});

export const RecordEmbeddedRecords = observer(function RecordEmbeddedRecords({
  store,
  type,
  renderEditor,
}: {
  store: RecordEditorStore;
  type: RecordType;
  renderEditor: (child: RecordEditorStore) => ReactNode;
}) {
  const t = useTranslations();
  const parentRelationId = type.parentRelationshipId ?? "";
  const listPresentation = () =>
    embeddedPresentation(store.presentation, type.id, {
      "system:createdAt": t("RecordModel.createdAt"),
      "system:updatedAt": t("RecordModel.updatedAt"),
      "system:assignedTo": t("RecordModel.assignedTo"),
    });
  const parentEditable = () =>
    Boolean(store.record) && store.acceptsNestedChanges && !store.hasUnsavedChanges && !store.isLoading;
  const [list] = useState(() => {
    const created: EmbeddedRecordsStore = new EmbeddedRecordsStore(
      store.rootStore,
      listPresentation(),
      parentRelationId,
      parentEditable,
      async () => {
        await store.reloadAfterNestedChange();
        await created.refresh();
      },
    );
    return created;
  });
  const [child] = useState(
    () =>
      new RecordEditorStore(store.rootStore, { ...store.presentation, typeId: type.id }, async (replaced) => {
        if (replaced) list.versionReplaced(replaced);
        await store.reloadAfterNestedChange();
        await list.refresh();
      }),
  );
  const deletion = useRecordDeletion({
    onDeleted: async () => {
      await store.reloadAfterNestedChange();
      await list.refresh();
    },
    onPending: store.setPendingOperation,
    captureSession: store.captureRecord,
    sessionKey: store.record?.ref.recordId,
    onInvalidated: store.rootStore.recordWorkspaceStore.invalidate,
  });
  const parent = store.record;
  const key =
    parent && store.isOpen
      ? JSON.stringify([parent.ref, parent.version, store.presentation.model.revision, store.relatedRevision])
      : null;
  const firstPage = store.presentation.embedded?.[type.id];
  const applied = useRef<{ key: string; page: EmbeddedSublistPage | undefined } | null>(null);
  if (key && firstPage && applied.current === null && !list.isReady) {
    applied.current = { key, page: firstPage };
    list.setPresentation(listPresentation());
    list.setParent(parent?.ref ?? null);
    list.hydrate(firstPage);
  }
  useModalRegistration(child);
  useEffect(() => {
    list.setPresentation(listPresentation());
    list.setParent(key ? (JSON.parse(key)[0] as RecordRef) : null);
    if (!key || (applied.current?.key === key && applied.current.page === firstPage)) return;
    const fresh = firstPage && applied.current?.page !== firstPage;
    applied.current = { key, page: firstPage };
    if (fresh && list.showsFirstPage) list.hydrate(firstPage);
    else void list.load().catch(reportApplicationError);
  }, [key, list, store.presentation, type.id, firstPage]);
  const editable = parentEditable();
  const canDelete = editable && list.presentation.permittedActions.includes("delete");
  const canCreate = editable && list.presentation.permittedActions.includes("create");
  const canOpen = !store.hasUnsavedChanges && !store.isLoading;
  const open = (record?: RecordDto, name?: string) =>
    runUserAction(async () => {
      if (!parent || !type.parentRelationshipId || (!record && !editable)) return;
      const isCurrentRecord = store.captureRecord();
      const context = await getRecordEditorAction({
        typeId: type.id,
        ...(record ? { recordId: record.ref.recordId } : {}),
      });
      if (!isCurrentRecord()) return;
      if (!context.ok) {
        toastZodErrorTree(context.error);
        return;
      }
      child.edit(context.data, context.data.record, {
        relationId: type.parentRelationshipId,
        record: { typeId: parent.ref.typeId, recordId: parent.ref.recordId },
        title: store.titleResult ?? { state: "missing" },
      });
      if (name && type.primaryFieldId) child.onChange(`values.${type.primaryFieldId}`, name);
    });
  const recordName = (record: RecordRow) =>
    recordDisplayName(record.fields.find((field) => field.fieldId === type.primaryFieldId)?.result, type.label, t);
  const remove = (record: RecordRow) =>
    deletion.requestDeletion(
      { ...record, version: list.versionAfterOwnChanges(record) },
      store.presentation.model.revision,
      recordName(record),
    );
  const openRelated = useCallback((ref: RecordRef) => store.rootStore.recordWorkspaceStore.open(ref), [store]);
  const columns = useRecordTableColumns(list, openRelated, { markCalculated: true });
  const renderCard = useRecordCardRenderer(list, openRelated);
  const rows = list.items;
  const footer = (
    <>
      {list.total > (list.pagination?.pageSize ?? EMBEDDED_PAGE_SIZE) && <DataViewPagination store={list} />}

      {canCreate && <EmbeddedAddLine list={list} type={type} onOpenEditor={(name) => open(undefined, name)} />}
    </>
  );
  return (
    <section aria-label={type.pluralLabel}>
      <EntityDetailFieldShell
        action={
          list.total > 0 ? (
            <>
              <ItemCount
                aria-label={t("DataView.kanbanCount", {
                  count: list.total,
                  singular: type.label,
                  plural: type.pluralLabel,
                })}
                count={list.total}
                data-embedded-count=""
              />

              <RecordEmbeddedColumns label={type.pluralLabel} list={list} />
            </>
          ) : undefined
        }
        fieldId={relationshipColumnKey(parentRelationId, "incoming")}
        label={type.pluralLabel}
      >
        <div
          className="min-w-0 overflow-clip rounded-md border border-input bg-input-background shadow-xs [--row-surface:var(--input-background)]"
          data-embedded-frame=""
        >
          {!parent || store.hasUnsavedChanges ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">{t("RecordModel.saveBeforeEmbedded")}</p>
          ) : null}

          {key && !list.isReady && !list.loadFailed && (
            <span aria-label={t("Loading.text")} role="status">
              <SelectionOptionsSkeleton label={t("Loading.text")} />
            </span>
          )}

          {(list.loadFailed || list.dataRequest.status === "refresh-error") && (
            <div className="flex items-center gap-2 px-3 py-2 text-sm" role="alert">
              <span>{t("Common.notifications.unexpectedError")}</span>

              <Button size="sm" type="button" variant="secondary" onClick={() => runUserAction(() => list.load())}>
                {t("ErrorCard.retry")}
              </Button>
            </div>
          )}

          {list.pendingBoardOperation && (
            <div className="p-3">
              <RecordOperationProgress
                operationId={list.pendingBoardOperation}
                onCompleted={list.boardOperationCompleted}
                onStopped={list.boardOperationStopped}
              />
            </div>
          )}

          {rows.length > 0 ? (
            <DataViewContent
              columns={columns}
              footer={footer}
              renderCard={renderCard}
              rowActions={(record) => (
                <RowActions
                  name={recordName(record)}
                  onDelete={canDelete && !deletion.isPreviewing ? () => remove(record) : undefined}
                  onOpen={canOpen ? () => open(record) : undefined}
                />
              )}
              rowLabel={recordName}
              store={list}
              totals={list.totals}
              view="table"
              onRowClick={canOpen ? (record) => open(record) : undefined}
            />
          ) : (
            footer
          )}
        </div>

        {renderEditor(child)}
      </EntityDetailFieldShell>
    </section>
  );
});
