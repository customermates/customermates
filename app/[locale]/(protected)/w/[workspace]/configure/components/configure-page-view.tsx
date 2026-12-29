"use client";

import type { RecordModelView } from "@/features/records/record-model.schema";
import type { ConfigureGraphLayout } from "@/features/p13n/p13n-settings.schema";
import type { ConfigureAddKind } from "./configure-top-bar-actions";
import type { ConfigureGraphAccounts } from "./configure-graph";
import type { DiscoveredRecordTypes } from "@/features/records/discover-record-types.interactor";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { useClientReady } from "@/core/utils/use-client-ready";
import { useRootStore } from "@/core/stores/root-store.provider";
import { RecordAiAction } from "@/app/components/agent-chat/record-ai-action";
import { useRouter } from "@/i18n/navigation";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { Alert } from "@/components/shared/alert";
import { runUserAction } from "@/core/errors/report-application-error";
import { Button } from "@/components/ui/button";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { useModalRegistration } from "@/components/modal/use-modal-registration";
import { useRecordRouteReady } from "@/components/records/use-record-route-ready";

import { discoverRecordTypesAction } from "../../records/actions";
import { ConfigureTopBarActions } from "./configure-top-bar-actions";
import { ConfigureGraphSkeleton } from "./configure-graph-skeleton";
import { ConfigureListPane } from "./configure-list-pane";
import { ConfigureLists } from "./configure-lists";
import { canTrashConfigureList, isResolvedField } from "./configure-model";
import { DataModelStore } from "./data-model.store";
import type { FocusKind } from "@/components/focus/focus-href";
import { useFocusTarget } from "@/components/focus/focus-target";
import { FieldModal } from "./field-modal";
import { FieldModalStore } from "./field-modal.store";
import { RelationshipModal } from "./relationship-modal";
import { RelationshipModalStore } from "./relationship-modal.store";
import { TypeModal } from "./type-modal";
import { TypeModalStore } from "./type-modal.store";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { useApplyOnChange } from "@/hooks/use-apply-on-change";
import { useIsWiderThan } from "@/hooks/use-media-query";
import { actionData } from "@/core/utils/action-data";
import { isReadableRecordType } from "@/features/records/readable-record-type";

const ConfigureGraph = dynamic(() => import("./configure-graph").then((module) => module.ConfigureGraph), {
  ssr: false,
  loading: () => (
    <div aria-busy className="flex min-h-0 flex-1" data-configure-graph-loading="">
      <ConfigureGraphSkeleton />
    </div>
  ),
});

const CONFIGURE_FOCUS_KINDS: FocusKind[] = ["list", "field", "option", "relationship"];

function configureHref(changes: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

const ConfigurePageViewContent = observer(function ConfigurePageView({
  initialModel,
  catalog,
  accounts,
  savedLayout,
  canManage,
  canAddSublist = false,
  canPublishSummary = false,
}: {
  initialModel: RecordModelView;
  catalog: DiscoveredRecordTypes["types"];
  accounts: ConfigureGraphAccounts;
  savedLayout: ConfigureGraphLayout | null;
  canManage: boolean;
  canAddSublist?: boolean;
  canPublishSummary?: boolean;
}) {
  useRecordRouteReady();
  const interactive = useClientReady();
  const wide = useIsWiderThan("sm");
  const root = useRootStore();
  const router = useRouter();
  const searchParams = useSearchParams();
  const typeId = searchParams.get("typeId") ?? undefined;
  const createRequested = searchParams.get("create") === "true";
  const t = useTranslations();
  const generalFormId = useId();
  const [store] = useState(() => new DataModelStore(initialModel));
  const [graphLayout, setGraphLayout] = useState(savedLayout);
  useApplyOnChange(initialModel, store.hydrate);
  const model = store.model;
  const refresh = store.refresh;
  const [typeModal] = useState(
    () =>
      new TypeModalStore(
        root,
        initialModel,
        async (preview, isCurrentSession = () => true) => {
          await refresh();
          const id = preview.references.find((reference) => reference.reference === "$type")?.id;
          if (id && isCurrentSession()) {
            const discovered = await actionData(discoverRecordTypesAction([id]));
            if (!isCurrentSession()) return;
            const created = discovered.types.find((type) => type.id === id);
            const readable = created && isReadableRecordType(created);
            router.push(readable ? `/records/${id}` : `/configure?typeId=${id}`);
          }
        },
        canPublishSummary,
        store.hydrate,
      ),
  );
  const [general] = useState(() => {
    const settings: TypeModalStore = new TypeModalStore(
      root,
      initialModel,
      async () => {
        settings.open();
        await refresh();
      },
      canPublishSummary,
      store.hydrate,
    );
    settings.applyWithoutReview = true;
    return settings;
  });
  const [fieldModal] = useState(
    () => new FieldModalStore(root, initialModel, refresh, canPublishSummary, store.hydrate),
  );
  const [relationModal] = useState(
    () => new RelationshipModalStore(root, initialModel, refresh, canPublishSummary, store.hydrate),
  );
  useEffect(() => {
    for (const modal of [typeModal, general, fieldModal, relationModal]) modal.setCanRenewSummaries(canPublishSummary);
  }, [canPublishSummary, typeModal, general, fieldModal, relationModal]);
  useModalRegistration(typeModal);
  useModalRegistration(fieldModal);
  useModalRegistration(relationModal);

  const consumedCreate = useRef(false);
  useEffect(() => {
    if (!createRequested) {
      consumedCreate.current = false;
      return;
    }
    if (!canManage || consumedCreate.current) return;
    const frame = window.requestAnimationFrame(() => {
      consumedCreate.current = true;
      typeModal.edit(model, null);
      window.history.replaceState(null, "", configureHref({ create: null }));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [createRequested, canManage, model, typeModal]);

  const selected = model.types.find((type) => type.id === typeId);
  const selectedLabel = selected?.pluralLabel;
  useEffect(() => {
    if (!selectedLabel) return;
    root.layoutStore.setRuntimeIdentity({
      scope: "entity",
      key: "configure",
      title: selectedLabel,
      pictureUrl: null,
      avatarKind: null,
    });
    return () => root.layoutStore.clearRuntimeIdentity("entity", "configure");
  }, [root, selectedLabel]);

  useEffect(() => {
    if (!canManage || !selected) return;
    if (general.original?.id !== selected.id) {
      general.edit(model, selected);
      return;
    }
    if (general.model.revision >= model.revision || general.isLoading || general.pendingOperationId) return;
    if (!general.hasUnsavedChanges) {
      general.edit(model, selected);
      return;
    }
    general.open();
    general.rebaseDraft(model);
  }, [canManage, general, model, selected]);

  const listDeleted = useCallback(async () => {
    window.history.pushState(null, "", configureHref({ typeId: null }));
    await refresh();
  }, [refresh]);
  const fieldDeleted = useCallback(async () => {
    fieldModal.close();
    await refresh();
  }, [fieldModal, refresh]);
  const relationshipDeleted = useCallback(async () => {
    relationModal.close();
    await refresh();
  }, [relationModal, refresh]);
  const [focusedListId, setFocusedListId] = useState<string | null>(null);
  useFocusTarget(
    CONFIGURE_FOCUS_KINDS,
    (target) => {
      if (target.kind === "list") {
        setFocusedListId(target.id);
        return true;
      }
      if (!selected) return true;
      if (target.kind === "field" || target.kind === "option") {
        const fieldId = target.kind === "option" ? target.id.split(".")[0] : target.id;
        const field = model.fields.find((candidate) => candidate.id === fieldId && candidate.typeId === selected.id);
        if (field && isResolvedField(field)) fieldModal.edit(model, selected.id, field);
      }
      if (target.kind === "relationship") {
        const relation = model.relationships.find((candidate) => candidate.id === target.id);
        if (relation) relationModal.edit(model, selected.id, relation);
      }
      return true;
    },
    interactive,
  );
  const tryNavigate = useCallback((navigate: () => void) => root.navigationGuard.tryNavigate(navigate), [root]);
  const selectList = useCallback(
    (id: string) =>
      tryNavigate(() => {
        if (general.original?.id !== id) general.resetForm();
        window.history.pushState(null, "", configureHref({ typeId: id }));
      }),
    [general, tryNavigate],
  );
  const backToGraph = useCallback(
    () => tryNavigate(() => window.history.pushState(null, "", configureHref({ typeId: null }))),
    [tryNavigate],
  );
  const addTo = useCallback(
    (typeId: string, kind: ConfigureAddKind) => {
      const type = model.types.find((candidate) => candidate.id === typeId);
      if (!type) return;
      if (kind === "field") fieldModal.edit(model, typeId, null);
      if (kind === "calculation") fieldModal.edit(model, typeId, null, { source: "formula" });
      if (kind === "relationship") relationModal.edit(model, typeId);
      if (kind === "sublist") typeModal.editSublist(model, typeId);
      if (kind === "channels")
        fieldModal.edit(model, typeId, null, { valueType: "channels", label: t("Common.table.columns.channels") });
    },
    [fieldModal, model, relationModal, t, typeModal],
  );
  const add = useCallback(
    (kind: ConfigureAddKind) => {
      if (kind === "list") typeModal.edit(model, null);
      else if (selected) addTo(selected.id, kind);
    },
    [addTo, model, selected, typeModal],
  );
  const topBar = useMemo(
    () => (
      <ConfigureTopBarActions
        ai={
          <RecordAiAction
            registerContext
            context={
              selected
                ? { reference: { kind: "recordType", typeId: selected.id }, label: selected.pluralLabel }
                : { reference: { kind: "dataModel" }, label: t("RecordModel.configure") }
            }
          />
        }
        canAddSublist={canAddSublist}
        canDelete={selected !== undefined && canTrashConfigureList(model, catalog, selected.id)}
        canManage={canManage}
        disabled={!interactive}
        model={model}
        selected={selected}
        onAdd={add}
        onDeleted={listDeleted}
      />
    ),
    [add, canAddSublist, canManage, catalog, interactive, model, selected, listDeleted, t],
  );
  useSetTopBarActions(topBar);

  return (
    <div
      className="flex h-(--app-body-block) min-h-0 flex-col"
      data-configure-page=""
      data-configure-revision={model.revision}
    >
      {store.refreshFailed && (
        <div className="px-4 pt-4 md:px-8">
          <Alert description={t("ErrorCard.title")} variant="destructive">
            <Button disabled={store.isRefreshing} size="sm" variant="secondary" onClick={() => runUserAction(refresh)}>
              {t("ErrorCard.retry")}
            </Button>
          </Alert>
        </div>
      )}

      {selected ? (
        <section aria-label={selected.pluralLabel} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 scroll-pb-[var(--unsaved-changes-bar-space,0px)] overflow-y-auto pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]">
            <ConfigureListPane
              canManage={canManage}
              general={general}
              generalFormId={generalFormId}
              interactive={interactive}
              model={model}
              selected={selected}
              onAddRelationship={() => addTo(selected.id, "relationship")}
              onEditField={(field) => fieldModal.edit(model, selected.id, field)}
              onEditRelationship={(relation) => relationModal.edit(model, selected.id, relation)}
              onEditRelationshipPath={(path) => relationModal.editPath(model, selected.id, path)}
            />
          </div>

          {canManage && general.original?.id === selected.id && (
            <UnsavedChangesBar
              formId={generalFormId}
              store={general}
              onCancel={() => {
                general.resetForm();
                general.setPreview(null);
              }}
              onSave={general.onSubmit}
            />
          )}
        </section>
      ) : typeId ? (
        <div className="w-full max-w-3xl space-y-4 p-4 md:p-6">
          <Button className="-ml-2 w-fit" size="sm" type="button" variant="ghost" onClick={backToGraph}>
            {t("RecordModel.configure")}
          </Button>

          <p className="text-sm text-muted-foreground">{t("RecordModel.listUnavailable")}</p>
        </div>
      ) : !wide ? (
        <ConfigureLists accounts={accounts} model={model} onSelectList={selectList} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <ConfigureGraph
            accounts={accounts}
            canAddSublist={canAddSublist}
            canManage={canManage}
            catalog={catalog}
            disabled={!interactive}
            focusedListId={focusedListId}
            layout={graphLayout}
            model={model}
            onAdd={addTo}
            onConnect={(sourceTypeId, targetTypeId) => relationModal.edit(model, sourceTypeId, undefined, targetTypeId)}
            onEditField={(listId, field) => fieldModal.edit(model, listId, field)}
            onEditRelationship={(relation) => relationModal.edit(model, relation.sourceTypeId, relation)}
            onLayoutChange={setGraphLayout}
            onSelectList={selectList}
          />
        </div>
      )}

      <TypeModal store={typeModal} />

      <FieldModal store={fieldModal} onDeleted={fieldDeleted} />

      <RelationshipModal store={relationModal} onDeleted={relationshipDeleted} />
    </div>
  );
});

export const ConfigurePageView = serverRenderedClient(ConfigurePageViewContent);
