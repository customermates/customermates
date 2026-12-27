"use client";

import { useEffect, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import type { RecordEditorResult } from "@/features/records/get-record-editor.interactor";
import type { TrashedRecordInfo } from "@/features/trash/trash.schema";
import { recordSurfaceKey } from "@/core/data-view/data-view-keys";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useRouter } from "@/i18n/navigation";
import { RecordEditorStore } from "./record-editor.store";
import { RecordEditor } from "./record-editor";
import { RecordEditorContent } from "./record-editor-content";
import { RecordTrashBanner } from "./record-trash-banner";
import { useRecordRouteReady } from "@/components/records/use-record-route-ready";
import { recordDisplayName } from "@/features/records/record-display-name";
import { recordPanelsP13nId } from "./record-panels-personalization";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { useApplyOnChange } from "@/hooks/use-apply-on-change";
import { useOpenedTitle } from "@/hooks/use-opened-title";
import { useNavigationGuard } from "@/components/modal/use-navigation-guard";

const RecordDetailPageContent = observer(function RecordDetailPage({
  initial,
  trash,
  panelLayoutInitial,
}: {
  initial: RecordEditorResult;
  trash?: TrashedRecordInfo;
  panelLayoutInitial?: Readonly<Record<string, number>>;
}) {
  useRecordRouteReady();
  const root = useRootStore();
  const t = useTranslations();
  const router = useRouter();
  const [{ store, handoff }] = useState(() => {
    const editor = new RecordEditorStore(
      root,
      initial,
      () => Promise.resolve(),
      true,
      () => {
        router.replace(`/records/${initial.typeId}`);
        return Promise.resolve();
      },
    );
    editor.edit(initial, initial.record);
    editor.setTrash(trash ?? null);
    const handoff = root.recordWorkspaceStore.peekDraftHandoff(initial.record?.ref);
    if (handoff.draft && initial.record) editor.restoreDraft(handoff.draft, initial, initial.record);
    return { store: editor, handoff: handoff.queued };
  });
  useNavigationGuard(store);
  useEffect(() => () => store.uploads.clear(), [store]);
  useEffect(() => root.recordWorkspaceStore.acknowledgeDraftHandoff(handoff), [root, handoff]);
  useEffect(
    () => root.recordWorkspaceStore.registerPageEditor(store),
    [root, store, root.userStore.user?.companyId, root.userStore.user?.id],
  );
  useEffect(() => root.recordWorkspaceStore.subscribe(store.refreshRecord), [root, store]);
  useApplyOnChange(trash ?? null, store.setTrash);
  useApplyOnChange(initial, store.receiveLatest);
  const type = store.type;
  const name = store.record
    ? recordDisplayName(store.titleResult, type?.label, t)
    : (type?.label ?? t("RecordModel.record"));
  useOpenedTitle(name, type?.pluralLabel ?? t("RecordModel.records"));
  const avatar = store.presentation.model.capabilities.find(
    (binding) => binding.kind === "avatar" && binding.typeId === type?.id,
  );
  const image = store.record?.fields.find(
    (field) => field.fieldId === avatar?.fields.find((field) => field.role === "image")?.fieldId,
  )?.result;
  const pictureUrl = image?.state === "value" && image.value.kind === "text" ? image.value.value : null;
  const recordId = store.record?.ref.recordId;
  useEffect(() => {
    const key = recordSurfaceKey(initial.typeId);
    root.layoutStore.setRuntimeIdentity({
      scope: "entity",
      key,
      title: type?.pluralLabel ?? "",
      pictureUrl: null,
      avatarKind: null,
      record: recordId
        ? {
            id: recordId,
            title: name,
            pictureUrl,
            showAvatar: Boolean(avatar?.fields.some((field) => field.role === "image")),
          }
        : undefined,
    });
    return () => root.layoutStore.clearRuntimeIdentity("entity", key);
  }, [initial.typeId, root, type?.pluralLabel, recordId, name, pictureUrl, avatar]);
  const panelLayout = {
    initial: panelLayoutInitial,
    p13nId: recordPanelsP13nId(initial.typeId),
    persistenceScope: root.userStore?.user?.id ?? "anonymous",
  };
  const content = (
    <RecordEditorContent
      layout="page"
      panelLayout={panelLayout}
      renderEditor={(child) => <RecordEditor store={child} />}
      store={store}
    />
  );
  if (!store.trash) return content;
  return (
    <div className="flex min-h-0 flex-col">
      <RecordTrashBanner trash={store.trash} />

      <div className="min-h-0 flex-1">{content}</div>
    </div>
  );
});

export const RecordDetailPage = serverRenderedClient(RecordDetailPageContent);
