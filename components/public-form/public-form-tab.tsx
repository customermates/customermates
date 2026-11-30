"use client";

import type { PublicFormEditor } from "@/features/public-form/public-form.schema";
import type { PublicFormBuilderView, PublicFormTabStore } from "./public-form-tab.store";

import { useEffect, useMemo } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { AppCardBody } from "@/components/card/app-card-body";
import { FormFooterActions } from "@/components/forms/form-footer-actions";
import { Alert } from "@/components/shared/alert";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

import { PublicFormDuplicates } from "./public-form-duplicates";
import { PublicFormFieldList } from "./public-form-field-list";
import { PublicFormPreview } from "./public-form-preview";
import { PublicFormSettings } from "./public-form-settings";
import { PublicFormStatus } from "./public-form-status";

type Props = { store: PublicFormTabStore; onClose: () => void };

const EditorNotices = observer(function EditorNotices({
  store,
  editor,
}: {
  store: PublicFormTabStore;
  editor: PublicFormEditor;
}) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const { repairs } = store;
  const names = (labels: string[]) => labels.join(", ");
  const changes = [
    ...(repairs.addedFields.length > 0
      ? [t("PublicForm.builder.repairsAdded", { fields: names(repairs.addedFields) })]
      : []),
    ...(repairs.droppedFields.length > 0
      ? [t("PublicForm.builder.repairsDropped", { fields: names(repairs.droppedFields) })]
      : []),
    ...(repairs.person === "dropped" ? [t("PublicForm.builder.repairsPersonDropped")] : []),
    ...(repairs.person === "adjusted" ? [t("PublicForm.builder.repairsPersonAdjusted")] : []),
  ];
  const needsSave = repairs.addedFields.length > 0 || repairs.person !== null;
  const { failures } = editor;

  return (
    <>
      {editor.blockingFields.length > 0 ? (
        <Alert
          description={t("PublicForm.builder.blockingFields", { fields: names(editor.blockingFields) })}
          id="public-form-blocking-fields"
          role="alert"
          variant="destructive"
        />
      ) : null}

      {changes.length > 0 ? (
        <Alert
          description={[...changes, ...(needsSave ? [t("PublicForm.builder.repairsSave")] : [])].join(" ")}
          id="public-form-repairs"
          role="status"
          variant="warning"
        />
      ) : null}

      {failures.count > 0 && failures.lastAt ? (
        <Alert
          description={t("PublicForm.builder.failedSubmissions", {
            count: failures.count,
            date: intlStore.formatDescriptiveLongDate(new Date(failures.lastAt)),
          })}
          id="public-form-failed-submissions"
          role="status"
          variant="warning"
        />
      ) : null}
    </>
  );
});

function Notice({ id, text }: { id: string; text: string }) {
  return (
    <AppCardBody>
      <p className="text-sm text-muted-foreground" id={id}>
        {text}
      </p>
    </AppCardBody>
  );
}

export const PublicFormTab = observer(function PublicFormTab({ store, onClose }: Props) {
  const t = useTranslations();
  const { navigationGuard } = useRootStore();
  const { editor, draft } = store;

  useEffect(() => {
    navigationGuard.register(store);
    return () => navigationGuard.unregister(store);
  }, [navigationGuard, store]);

  const texts = useMemo(
    () => ({
      submitLabel: t("PublicForm.builder.defaultSubmit"),
      successMessage: t("PublicForm.builder.defaultSuccess"),
      emailLabel: t("PublicForm.builder.defaultEmailLabel"),
      nameLabel: t("PublicForm.builder.defaultNameLabel"),
    }),
    [t],
  );

  useEffect(() => {
    store
      .load(texts)
      .then((outcome) => {
        if (outcome.status === "failed") toastZodErrorTree(outcome.error as never);
      })
      .catch(reportApplicationError);
  }, [store, texts]);

  if (!editor || !draft) return <Notice id="public-form-loading" text={t("PublicForm.builder.loading")} />;

  if (!editor.allowed) {
    return (
      <Notice
        id="public-form-blocked"
        text={
          editor.reason === "workspaceDisabled"
            ? t("PublicForm.builder.workspaceDisabled")
            : t("PublicForm.builder.permissionDenied")
        }
      />
    );
  }

  if (editor.fields.length === 0) return <Notice id="public-form-no-fields" text={t("PublicForm.builder.noFields")} />;

  const creating = store.creating;

  const save = async () => {
    const outcome = await store.save();
    if (outcome.status === "skipped" && store.config === null) {
      toast.error(t("PublicForm.builder.incomplete"));
      return;
    }
    if (outcome.status === "failed") {
      toastZodErrorTree(outcome.error as never);
      return;
    }
    if (outcome.status === "saved") {
      toast.success(creating ? t("PublicForm.builder.published") : t("PublicForm.builder.saved"));
      await store.load(texts);
    }
  };

  return (
    <>
      <AppCardBody id="public-form-tab">
        <div className="flex min-w-0 flex-col gap-5" data-form-layout="single">
          <SegmentedControl<PublicFormBuilderView>
            className="self-start"
            idPrefix="public-form-view"
            items={[
              { value: "edit", label: t("PublicForm.builder.viewEdit"), controls: false as const },
              { value: "preview", label: t("PublicForm.builder.sectionPreview"), controls: false as const },
            ]}
            label={t("PublicForm.builder.viewMode")}
            value={store.view}
            onValueChange={store.setView}
          />

          {store.view === "preview" ? (
            <PublicFormPreview store={store} />
          ) : (
            <>
              <EditorNotices editor={editor} store={store} />

              <PublicFormStatus store={store} />

              <PublicFormFieldList store={store} />

              <PublicFormSettings store={store} />

              <PublicFormDuplicates duplicates={editor.duplicates} typeId={store.typeId} />

              {store.config === null ? (
                <p className="text-xs text-muted-foreground" id="public-form-invalid">
                  {t("PublicForm.builder.incomplete")}
                </p>
              ) : null}
            </>
          )}
        </div>
      </AppCardBody>

      <FormFooterActions
        editable
        anchorScope="public-form"
        creating={creating}
        dirty={store.edited}
        saveLabel={creating ? t("PublicForm.builder.publish") : undefined}
        saving={store.saving}
        onCancel={onClose}
        onSave={save}
      />
    </>
  );
});
