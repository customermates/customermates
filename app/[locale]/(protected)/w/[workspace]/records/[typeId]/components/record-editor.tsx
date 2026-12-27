"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import type { RecordEditorStore } from "./record-editor.store";
import { AppModal, AppModalName } from "@/components/modal/app-modal";
import { DiscardChangesDialog } from "@/components/modal/confirm-dialog";
import { RecordEditorContent } from "./record-editor-content";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useNavigationGuard } from "@/components/modal/use-navigation-guard";
import { recordDisplayName } from "@/features/records/record-display-name";

const FIELD_INPUT = ':is(input:not([type="hidden"], [type="file"]), textarea, [role="combobox"]):not(:disabled)';
const FIRST_FIELD = `[data-record-name-heading] ${FIELD_INPUT}, [data-sortable-field] ${FIELD_INPUT}`;

export const RecordEditor = observer(function RecordEditorDrawer({ store }: { store: RecordEditorStore }) {
  const t = useTranslations();
  const root = useRootStore();
  useNavigationGuard(store, store.isOpen);
  const typeLabel = store.type?.label ?? t("RecordModel.record");
  const title = store.record
    ? recordDisplayName(store.titleResult, typeLabel, t)
    : t("RecordModel.newRecord", { type: typeLabel });
  function requestClose() {
    const compose = root.threadComposeStore;
    if (compose.sourceContextKey === store.channelComposeKey && compose.isLoading) return;
    if (store.hasRelatedDraft) {
      const isCurrentRecord = store.captureSession();
      const isCurrentCompose = compose.captureContext();
      root.navigationGuard.tryNavigate(() => {
        if (!isCurrentRecord() || !isCurrentCompose() || compose.isLoading) return;
        compose.discardNewThread();
        store.resetForm();
        store.close();
      });
      return;
    }
    if (store.withUnsavedChangesGuard && store.hasUnsavedChanges) store.setIsClosingWithGuard(true);
    else {
      if (compose.sourceContextKey === store.channelComposeKey) compose.discardNewThread();
      store.close();
    }
  }
  return (
    <>
      <AppModal
        focusContentOnOpen
        guardsUnsavedChanges
        sheet
        bodyClassName="flex flex-col overflow-hidden px-0"
        focusReturnFallback={store.focusReturnFallback}
        focusReturnTarget={store.focusReturnTarget}
        initialFocus={store.record ? undefined : FIRST_FIELD}
        open={store.isOpen}
        title={title}
        titleInContent={Boolean(store.record)}
        onClose={requestClose}
      >
        {store.record && <AppModalName>{title}</AppModalName>}

        <RecordEditorContent renderEditor={(child) => <RecordEditor store={child} />} store={store} />
      </AppModal>

      <DiscardChangesDialog
        open={store.isClosingWithGuard}
        onCancel={() => store.setIsClosingWithGuard(false)}
        onConfirm={() => {
          if (root.threadComposeStore.sourceContextKey === store.channelComposeKey)
            root.threadComposeStore.discardNewThread();
          store.resetForm();
          store.close();
        }}
      />
    </>
  );
});
