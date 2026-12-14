import type { DeleteConfirmationData } from "../delete-confirmation-modal.store";

import { useTranslations } from "next-intl";

import { useRootStore } from "@/core/stores/root-store.provider";

export function useDeleteConfirmation() {
  const t = useTranslations();
  const { deleteConfirmationModalStore } = useRootStore();

  function showDeleteConfirmation(
    onConfirm: DeleteConfirmationData["onConfirm"],
    entityName?: string,
    focusAfterConfirm?: () => boolean,
    onRestored?: () => unknown,
  ) {
    const data: DeleteConfirmationData = {
      title: t("Common.deleteConfirmation.title"),
      message: entityName
        ? t("Common.deleteConfirmation.messageWithName", { name: entityName })
        : t("Common.deleteConfirmation.message"),
      focusAfterConfirm,
      onConfirm,
      onRestored,
    };

    deleteConfirmationModalStore.onInitOrRefresh(data);
    deleteConfirmationModalStore.open();
  }

  function showTrashConfirmation(
    onConfirm: DeleteConfirmationData["onConfirm"],
    entityName: string,
    focusAfterConfirm?: () => boolean,
    onRestored?: () => unknown,
  ) {
    deleteConfirmationModalStore.onInitOrRefresh({
      title: t("Common.deleteConfirmation.title"),
      message: t("Common.deleteConfirmation.trashMessageWithName", { name: entityName }),
      focusAfterConfirm,
      onConfirm,
      onRestored,
    });
    deleteConfirmationModalStore.open();
  }

  function showConfirmation(data: DeleteConfirmationData) {
    deleteConfirmationModalStore.onInitOrRefresh({ ...data });
    deleteConfirmationModalStore.open();
  }

  return { showConfirmation, showDeleteConfirmation, showTrashConfirmation };
}
