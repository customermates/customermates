"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { observer } from "mobx-react-lite";
import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import type { RecordEditorStore } from "./record-editor.store";
import type { RecordDetailLayoutStore } from "@/app/stores/record-detail-layout.store";
import type {
  EntityDetailPersonalizationValue,
  EntityDetailPreviewItem,
} from "@/components/entity-detail/entity-detail-personalization";
import {
  EntityDetailPersonalizationContext,
  useEntityDetailPersonalization,
} from "@/components/entity-detail/entity-detail-personalization";
import { TOP_BAR_LABEL_CLASS } from "@/components/shared/top-bar-label";
import { Button } from "@/components/ui/button";
import { recordChannelsField } from "@/features/records/record-channels";
import { cn } from "@/core/utils/cn";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { focusHref } from "@/components/focus/focus-href";
import { recordColumns } from "@/features/records/record-columns";

const LayoutContext = createContext<{
  layout: RecordDetailLayoutStore;
  editor: RecordEditorStore;
} | null>(null);

export const RecordDetailPersonalization = observer(function RecordDetailPersonalization({
  store,
  children,
}: {
  store: RecordEditorStore;
  children?: ReactNode;
}) {
  const initial = store.presentation.detailLayout;
  const [layout] = useState(() => (initial ? store.rootStore.recordWorkspaceStore.getDetailLayout(initial) : null));
  const [isPersonalizing, setIsPersonalizing] = useState(false);
  const [previewFieldValues, setPreviewFieldValues] = useState<Record<string, EntityDetailPreviewItem[]>>({});
  const hasRelatedDraft = store.hasRelatedDraft;
  const { typeId, model, canManageSchema } = store.presentation;
  const fieldSettingsHref = useMemo(() => {
    if (!canManageSchema) return undefined;
    const hrefs = new Map(
      recordColumns(typeId, model).flatMap((column) =>
        column.kind === "field"
          ? [[column.id, focusHref({ kind: "field", id: column.field.id, typeId })] as const]
          : column.kind === "relationship"
            ? [
                [
                  column.id,
                  focusHref({
                    kind: "relationship",
                    id: column.relation.id,
                    typeId,
                  }),
                ] as const,
              ]
            : [],
      ),
    );
    return (fieldId: string) => hrefs.get(fieldId) ?? null;
  }, [canManageSchema, model, typeId]);
  const channelsFieldId = recordChannelsField(model, typeId)?.id;
  useEffect(() => {
    if (initial) layout?.hydrate(initial);
  }, [initial, layout]);
  useEffect(
    () => () => {
      if (layout) void layout.flush().catch(reportApplicationError);
    },
    [layout],
  );
  const setPreviewFieldValue = useCallback((id: string, items: EntityDetailPreviewItem[]) => {
    setPreviewFieldValues((current) =>
      JSON.stringify(current[id]) === JSON.stringify(items) ? current : { ...current, [id]: items },
    );
  }, []);
  const value = useMemo<EntityDetailPersonalizationValue | null>(
    () =>
      layout
        ? {
            enabled: true,
            applyFieldVisibility: store.record !== null,
            isPersonalizing,
            starredFieldIds: layout.layout.pinnedFields,
            hiddenFieldIds: hasRelatedDraft
              ? layout.layout.hiddenFields.filter((id) => id !== channelsFieldId)
              : layout.layout.hiddenFields,
            availableFieldIds: [
              ...layout.state.fields.map((field) => field.id),
              ...(hasRelatedDraft && channelsFieldId ? [channelsFieldId] : []),
            ],
            fieldOrder: layout.layout.fieldOrder,

            previewFieldValues,
            fieldSettingsHref,
            setIsPersonalizing: (next) => store.runAfterChannelDraft(() => setIsPersonalizing(next)),
            toggleStarredField: (id) => store.runAfterChannelDraft(() => layout.togglePinned(id)),
            toggleFieldVisibility: (id) => store.runAfterChannelDraft(() => layout.toggleHidden(id)),
            reorderFields: (ids) => store.runAfterChannelDraft(() => layout.reorder(ids)),

            setPreviewFieldValue,
          }
        : null,
    [
      layout,
      layout?.layout,
      layout?.state,
      store,
      store.record,
      hasRelatedDraft,
      channelsFieldId,
      isPersonalizing,
      previewFieldValues,
      fieldSettingsHref,
      setPreviewFieldValue,
    ],
  );
  const layoutContext = useMemo(() => (layout ? { layout, editor: store } : null), [layout, store]);
  if (!value) return children;
  return (
    <LayoutContext.Provider value={layoutContext}>
      <EntityDetailPersonalizationContext.Provider value={value}>
        {children}
      </EntityDetailPersonalizationContext.Provider>
    </LayoutContext.Provider>
  );
});

export type RecordDetailLayoutState = {
  layout: RecordDetailLayoutStore;
  editor: RecordEditorStore;
  isPersonalizing: boolean;
  setIsPersonalizing: (value: boolean) => void;
};

export function useRecordDetailLayout(): RecordDetailLayoutState | null {
  const context = useContext(LayoutContext);
  const { enabled, isPersonalizing, setIsPersonalizing } = useEntityDetailPersonalization();
  return useMemo(
    () => (enabled && context ? { ...context, isPersonalizing, setIsPersonalizing } : null),
    [enabled, context, isPersonalizing, setIsPersonalizing],
  );
}

export const RecordDetailLayoutStatus = observer(function RecordDetailLayoutStatus({
  layout,
  editor,
  isPersonalizing,
  className,
}: RecordDetailLayoutState & { className?: string }) {
  const t = useTranslations();
  if (!isPersonalizing && !layout.isSaving && !layout.failed) return null;
  const isRecordBusy = editor.isTransactionBusy;
  const differsFromDefault = layout.state.hasPersonalization || layout.dirty;
  return (
    <div className={cn("flex min-w-0 max-w-full flex-wrap items-center gap-2", className)}>
      {isPersonalizing && differsFromDefault && (
        <Button
          aria-label={t("RecordModel.resetDetailLayout")}
          disabled={isRecordBusy || layout.isSaving}
          size="sm"
          type="button"
          variant="ghost"
          onClick={() => editor.runAfterChannelDraft(() => runUserAction(layout.reset))}
        >
          <RotateCcw className="size-4" />

          <span className={cn("hidden sm:inline", TOP_BAR_LABEL_CLASS)}>{t("RecordModel.resetDetailLayout")}</span>
        </Button>
      )}

      {layout.isSaving && (
        <span className="text-xs text-muted-foreground" role="status">
          {t("RecordModel.savingDetailLayout")}
        </span>
      )}

      {layout.failed && !layout.isSaving && (
        <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-xs text-destructive" role="alert">
          <span className="min-w-0 break-words">
            {layout.saveFailed ? t("RecordModel.detailLayoutSaveFailed") : t("RecordModel.detailLayoutReadFailed")}
          </span>

          <Button
            disabled={isRecordBusy}
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => editor.runAfterChannelDraft(() => runUserAction(layout.retry))}
          >
            {t("ErrorCard.retry")}
          </Button>

          {layout.saveFailed && (
            <Button
              disabled={isRecordBusy}
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => editor.runAfterChannelDraft(layout.discard)}
            >
              {t("Common.actions.discard")}
            </Button>
          )}
        </span>
      )}
    </div>
  );
});
