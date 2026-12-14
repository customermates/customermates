"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import type { TypeModalStore } from "./type-modal.store";

import { RecordConfigurationPreview } from "@/components/records/record-configuration-preview";
import { RecordOperationProgress } from "@/components/records/record-operation-progress";
import { AppForm } from "@/components/forms/form-context";
import { FormInput } from "@/components/forms/form-input";
import { FormTextarea } from "@/components/forms/form-textarea";
import { FormSelect } from "@/components/forms/form-select";
import { FormSwitch } from "@/components/forms/form-switch";
import { ModelChangeRecovery } from "./model-change-recovery";
import { FormRecordTypeIcon } from "@/components/records/form-record-type-icon";
import { ModelChangeSheet } from "./model-change-sheet";
import { SublistSentence } from "./sublist-sentence";
import { isRecordNameField } from "@/features/records/record-model-validation";
import { CHIP_COLORS } from "@/constants/chip-colors";

export const TypeSettingsFields = observer(function TypeSettingsFields({
  store,
  idPrefix,
}: {
  store: TypeModalStore;
  idPrefix?: string;
}) {
  const t = useTranslations();
  const inputId = (id: string) => (idPrefix ? `${idPrefix}-${id}` : undefined);
  return (
    <>
      <div className="space-y-3">
        <FormInput
          required
          showErrorMessage
          id="name"
          inputId={inputId("name")}
          label={t("RecordModel.name")}
          onValueChange={store.renameList}
        />

        <FormInput
          containerClassName="sm:max-w-xs"
          description={t("RecordModel.pluralDescription")}
          id="pluralName"
          inputId={inputId("pluralName")}
          label={t("RecordModel.pluralName")}
        />
      </div>

      <FormTextarea id="description" inputId={inputId("description")} label={t("RecordModel.description")} />

      {store.original && (
        <FormSelect
          description={t("RecordModel.recordNameFieldHelp")}
          id="recordNameFieldId"
          inputId={inputId("recordNameFieldId")}
          items={
            store.recordNameFields.length
              ? store.recordNameFields.map((field) => ({
                  value: field.id,
                  label: field.label,
                  disabled: !isRecordNameField(field),
                }))
              : [{ value: "__none__", label: t("Common.none") }]
          }
          label={t("RecordModel.recordNameField")}
        />
      )}

      {store.original && (
        <FormSelect
          description={t("RecordModel.pictureFieldHelp")}
          id="pictureFieldId"
          inputId={inputId("pictureFieldId")}
          items={[
            { value: "__none__", label: t("Common.none") },
            ...store.pictureFields.map((field) => ({
              value: field.id,
              label: field.label,
              disabled: Boolean(field.multiple),
            })),
          ]}
          label={t("RecordModel.pictureField")}
          readOnly={!store.canEditRecordPicture}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormRecordTypeIcon id="icon" inputId={inputId("icon")} label={t("RecordModel.icon")} />

        {store.original && (
          <FormSelect
            description={t("RecordModel.linkColorHelp")}
            id="color"
            inputId={inputId("color")}
            items={CHIP_COLORS.map((color) => ({ value: color, label: t(`Common.colors.${color}`), color }))}
            label={t("RecordModel.linkColor")}
          />
        )}

        {!store.original && !store.parentTypeId && (
          <FormSelect
            description={t("RecordModel.accessDescription")}
            id="accessPresetId"
            inputId={inputId("accessPresetId")}
            items={[
              { value: "private", label: t("RecordModel.privateAccess") },
              ...store.model.accessPresets
                .filter((preset) => !preset.archived)
                .map((preset) => ({ value: preset.id, label: preset.label })),
            ]}
            label={t("RecordModel.access")}
          />
        )}
      </div>

      {store.original && !store.original.embedded && (
        <FormSwitch
          id="navigationVisible"
          inputId={inputId("navigationVisible")}
          label={t("RecordModel.showInNavigation")}
        />
      )}
    </>
  );
});

export const TypeModal = observer(function TypeModal({ store }: { store: TypeModalStore }) {
  const t = useTranslations();
  const title = !store.original
    ? store.parentType
      ? t("RecordModel.createSublist", { list: store.parentType.pluralLabel })
      : t("RecordModel.createList")
    : t("RecordModel.typeSettings");
  return (
    <ModelChangeSheet creating={!store.original} store={store} title={title}>
      <AppForm store={store}>
        <div className="space-y-4">
          <ModelChangeRecovery store={store} />

          {store.pendingOperationId && (
            <RecordOperationProgress
              operationId={store.pendingOperationId}
              onCompleted={store.operationCompleted}
              onStopped={store.operationStopped}
            />
          )}

          {store.parentType && (
            <p className="text-sm text-muted-foreground" data-configure-sublist-explanation="">
              <SublistSentence parent={store.parentType} onNavigate={store.close} />
            </p>
          )}

          <TypeSettingsFields store={store} />

          {store.preview && (
            <RecordConfigurationPreview model={store.model} preview={store.preview} renewal={store.summaryRenewal} />
          )}
        </div>
      </AppForm>
    </ModelChangeSheet>
  );
});
