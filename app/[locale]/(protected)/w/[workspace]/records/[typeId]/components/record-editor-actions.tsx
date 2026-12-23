"use client";

import { useEffect, useMemo, useRef, type MouseEvent } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { CalendarPlus, Check, Maximize2, RotateCcw, Settings2, Trash2 } from "lucide-react";
import type { RecordEditorStore } from "./record-editor.store";
import type { useRecordDeletion } from "./use-record-deletion";
import { AppModalActionRail, type AppModalActionProps } from "@/components/modal/app-modal-action";
import { useRecordAiAction } from "@/app/components/agent-chat/record-ai-action";
import { TopBarActionButtons } from "@/components/shared/top-bar-action-buttons";
import { findAnchorElement } from "@/components/shared/top-bar-anchor";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { cloudOnly } from "./record-offers";
import {
  RecordDetailLayoutStatus,
  useRecordDetailLayout,
  type RecordDetailLayoutState,
} from "./record-detail-personalization";

type Props = {
  store: RecordEditorStore;
  formId: string;
  name: string;
  deletion: ReturnType<typeof useRecordDeletion>;
};

type HeaderProps = Omit<Props, "formId">;

type HeaderActionProps = HeaderProps & {
  layout: RecordDetailLayoutState | null;
  onOpenPage?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

const CUSTOMIZE_ANCHOR_ID = "record-customize";

function useTrashedRecordActions(store: RecordEditorStore, name: string): AppModalActionProps[] {
  const t = useTranslations();
  const trashStore = store.rootStore.trashStore;
  const trash = store.trash;
  if (!trash?.canRestore) return [];
  return [
    {
      id: "restore",
      icon: RotateCcw,
      label: t("Trash.restore"),
      busy: trashStore.isMutating || trashStore.isRestoring(trash.itemId),
      onClick: async () => {
        await trashStore.restoreItems([trash.itemId], async () => {
          store.setTrash(null);
          await store.refreshRecord();
        });
      },
    },
    {
      id: "delete-permanently",
      kind: "destructive",
      icon: Trash2,
      label: t("Trash.deletePermanently"),
      variant: "destructive",
      busy: trashStore.isMutating || trashStore.isRestoring(trash.itemId),
      onClick: () => trashStore.requestPermanentDelete([trash.itemId], name, store.deletionCompleted),
    },
  ];
}

function useRecordHeaderActions({ store, name, deletion, layout, onOpenPage }: HeaderActionProps) {
  const t = useTranslations();
  const trashedActions = useTrashedRecordActions(store, name);
  const record = store.record;
  const askAi = useRecordAiAction({
    registerContext: true,
    active: store.isOpen && !store.trash,
    context: {
      reference: record
        ? { kind: "record", typeId: record.ref.typeId, recordId: record.ref.recordId }
        : { kind: "recordType", typeId: store.presentation.typeId },
      label: name,
    },
  });
  const customizing = layout?.isPersonalizing === true;
  const actions: AppModalActionProps[] = [
    ...(askAi && !customizing ? [askAi] : []),
    ...(record && !customizing && !store.trash && cloudOnly(store.rootStore.appMode)
      ? [
          {
            id: "schedule-meeting",
            icon: CalendarPlus,
            label: t("ScheduleMeeting.action"),
            disabled: store.isBusy,
            onClick: () =>
              store.rootStore.scheduleMeetingModalStore.start({
                record: record.ref,
                title: t("ScheduleMeeting.defaultTitle", { name }),
              }),
          },
        ]
      : []),
    ...(layout
      ? [
          {
            id: "customize",
            kind: "customize" as const,
            icon: layout.isPersonalizing ? Check : Settings2,
            label: layout.isPersonalizing ? t("EntityDetail.donePersonalizing") : t("EntityDetail.personalize"),
            pressed: layout.isPersonalizing,
            disabled: store.isTransactionBusy,
            onClick: () => layout.setIsPersonalizing(!layout.isPersonalizing),
          },
        ]
      : []),
    ...(record && !customizing && !store.isBusy && store.presentation.permittedActions.includes("delete")
      ? [
          {
            id: "delete",
            icon: Trash2,
            label: t("Common.actions.delete"),
            variant: "destructive" as const,
            disabled: deletion.isPreviewing,
            onClick: () => deletion.requestDeletion(record, store.presentation.model.revision, name),
          },
        ]
      : []),
    ...(record && onOpenPage
      ? [
          {
            id: "open-page",
            icon: Maximize2,
            label: t("RecordModel.openPage"),
            href: `/records/${record.ref.typeId}/${record.ref.recordId}`,
            onNavigate: onOpenPage,
          },
        ]
      : []),
  ];
  return store.trash ? trashedActions : actions;
}

export const RecordHeaderActions = observer(function RecordHeaderActions({
  className,
  ...props
}: HeaderActionProps & { className?: string }) {
  return <AppModalActionRail actions={useRecordHeaderActions(props)} className={className} />;
});

const RecordTopBarActions = observer(function RecordTopBarActions(props: HeaderActionProps) {
  const customizing = props.layout?.isPersonalizing === true;
  const wasCustomizing = useRef(customizing);
  const hadFocus = useRef(false);
  const actions = useRecordHeaderActions(props).map((action) =>
    action.id === "customize" ? { ...action, anchorId: CUSTOMIZE_ANCHOR_ID } : action,
  );

  useEffect(() => {
    if (wasCustomizing.current === customizing) return;
    wasCustomizing.current = customizing;
    if (hadFocus.current && document.activeElement === document.body) findAnchorElement(CUSTOMIZE_ANCHOR_ID)?.focus();
  }, [customizing]);

  return (
    <div
      data-record-page-actions
      className="flex items-center gap-1"
      onBlur={() => {
        hadFocus.current = false;
      }}
      onFocus={() => {
        hadFocus.current = true;
      }}
    >
      <TopBarActionButtons actions={actions} />

      {props.layout && <RecordDetailLayoutStatus {...props.layout} />}
    </div>
  );
});

export const RecordEditorActions = observer(function RecordEditorActions({
  store,
  formId,
}: Pick<Props, "store" | "formId">) {
  const saving = store.isLoading || store.isDisabled;
  return <UnsavedChangesBar creating={store.record === null} formId={formId} saving={saving} store={store} />;
});

export const RecordPageActions = observer(function RecordPageActions(props: HeaderProps) {
  const { store, name, deletion } = props;
  const layout = useRecordDetailLayout();
  const actions = useMemo(
    () => <RecordTopBarActions deletion={deletion} layout={layout} name={name} store={store} />,
    [deletion, layout, name, store],
  );
  useSetTopBarActions(actions);
  return null;
});
