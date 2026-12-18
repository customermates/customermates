"use client";

import { observer } from "mobx-react-lite";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import type { RecordValueType } from "@/features/records/record-model.schema";
import type { FieldModalStore } from "./field-modal.store";

import { RecordConfigurationPreview } from "@/components/records/record-configuration-preview";
import { useRecordAiAction } from "@/app/components/agent-chat/record-ai-action";
import { RecordOperationProgress } from "@/components/records/record-operation-progress";
import { AppForm } from "@/components/forms/form-context";
import { FormAutocompleteCurrency } from "@/components/forms/form-autocomplete-currency";
import { FormInput } from "@/components/forms/form-input";
import { FormSelect } from "@/components/forms/form-select";
import { FormSwitch } from "@/components/forms/form-switch";
import { cn } from "@/core/utils/cn";
import { RecordValueTypeSchema } from "@/features/records/record-model.schema";
import { ModelChangeRecovery } from "./model-change-recovery";
import { ModelChangeSheet } from "./model-change-sheet";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { useConfigurationDeletion } from "./use-configuration-deletion";
import { UsedBySection } from "./used-by-section";
import { CalculationFlow } from "./calculation-flow-editor";
import { CALCULATION_UPDATES, type CalculationUpdates, type ValueSource } from "./calculation-flow";
import { FieldOptionsEditor } from "./field-options-editor";
import { RecordInputField } from "../../records/[typeId]/components/record-input-field";
import { CLICK_ACTION_VALUE_TYPES } from "@/features/records/record-model-validation";

export const FieldModal = observer(function FieldModal({
  store,
  onDeleted,
}: {
  store: FieldModalStore;
  onDeleted: () => Promise<void>;
}) {
  const t = useTranslations();
  const deletion = useConfigurationDeletion(onDeleted);
  const original = store.original;
  const deleteTarget = original ? { target: { kind: "field" as const, id: original.id }, name: original.label } : null;
  const thisList = store.model.types.find((type) => type.id === store.typeId);
  const linkedList = store.model.types.find((type) => type.id === store.linkedTypeIds[0]);
  const updateLabels: Record<CalculationUpdates, string> = {
    live: t("RecordModel.calculationFlow.updateModes.live"),
    create: t("RecordModel.calculationFlow.updateModes.create"),
    whenChanged: t("RecordModel.calculationFlow.updateModes.whenChanged"),
    explicit: t("RecordModel.calculationFlow.updateModes.explicit"),
  };
  const typeHints: Partial<Record<RecordValueType, string>> = {
    richText: t("RecordModel.typeHints.richText"),
    file: t("RecordModel.typeHints.file"),
    address: t("RecordModel.typeHints.address"),
    channels: t("RecordModel.typeHints.channels"),
  };
  const askAi = useRecordAiAction({
    registerContext: true,
    active: store.isOpen,
    context: {
      reference: store.original
        ? { kind: "recordField", typeId: store.typeId, fieldId: store.original.id }
        : { kind: "recordType", typeId: store.typeId },
      label: store.original?.label ?? t("RecordModel.addField"),
    },
  });
  return (
    <ModelChangeSheet
      actions={[
        ...(askAi ? [askAi] : []),
        ...(deleteTarget
          ? [
              {
                id: "delete-field",
                icon: Trash2,
                label: t("RecordModel.configurationDeletion.deleteField"),
                variant: "destructive" as const,
                busy: deletion.isBusy,
                disabled: store.isLoading || store.isReadOnly,
                onClick: () => deletion.requestDelete(store.model, deleteTarget.target, deleteTarget.name),
              },
            ]
          : []),
      ]}
      creating={!store.original}
      store={store}
      title={original ? t("RecordModel.editField") : t("RecordModel.addField")}
    >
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

          <>
            <FormInput required showErrorMessage id="label" label={t("RecordModel.name")} />

            {store.recordNameListLabel && (
              <p className="text-sm text-muted-foreground">
                {t("RecordModel.recordNameFieldUsage", { list: store.recordNameListLabel })}
              </p>
            )}

            {store.pictureListLabel && (
              <p className="text-sm text-muted-foreground">
                {t("RecordModel.pictureFieldUsage", {
                  list: store.pictureListLabel,
                })}
              </p>
            )}

            <div className={cn("grid gap-4", !store.isCalculated && "sm:grid-cols-2")}>
              {!store.isChannels && (
                <FormSelect
                  id="source"
                  items={store.sourceOptions.map((value) => ({
                    value,
                    label: t(`RecordModel.behaviors.${value}`),
                  }))}
                  label={t("RecordModel.behavior")}
                  onValueChange={(source) => store.chooseSource(source as ValueSource)}
                />
              )}

              {!store.isCalculated && (
                <FormSelect
                  disabled={store.lockedType}
                  id="valueType"
                  items={RecordValueTypeSchema.options
                    .filter((value) =>
                      value === "channels"
                        ? store.isChannels || store.canChooseChannels
                        : value === "file"
                          ? store.canChooseFile
                          : !store.lockedType,
                    )
                    .flatMap((value) =>
                      value === "select"
                        ? [
                            { value, label: t("RecordModel.types.select") },
                            { value: "multiSelect", label: t("RecordModel.types.multiSelect") },
                          ]
                        : [
                            {
                              value,
                              label: t(`RecordModel.types.${value}`),
                              description: typeHints[value],
                            },
                          ],
                    )}
                  label={t("RecordModel.valueType")}
                  value={
                    store.form.valueType === "select" && store.form.multiple ? "multiSelect" : store.form.valueType
                  }
                  onValueChange={store.chooseValueType}
                />
              )}
            </div>

            {store.isChannels && (
              <>
                <p className="text-sm text-muted-foreground">{t("RecordModel.channelsHelp")}</p>

                {store.providerAvatarAvailable && (
                  <FormSwitch id="providerAvatar" label={t("RecordModel.useChannelAvatar")} />
                )}
              </>
            )}

            {store.valueType === "currency" && (
              <FormAutocompleteCurrency required id="currency" label={t("RecordModel.currency")} />
            )}

            {CLICK_ACTION_VALUE_TYPES.includes(store.valueType) && (
              <FormSelect
                id="onClick"
                items={(["open", "copy"] as const).map((value) => ({
                  value,
                  label: t(`RecordModel.clickActions.${store.valueType}.${value}`),
                }))}
                label={t("RecordModel.clickAction")}
              />
            )}

            {["number", "currency"].includes(store.valueType) && (
              <FormInput
                description={t("RecordModel.decimalPlacesHelp")}
                id="decimalPlaces"
                inputMode="numeric"
                label={t("RecordModel.decimalPlaces")}
                max={30}
                min={0}
                step={1}
                type="number"
              />
            )}

            {!store.isCalculated && !store.isChannels && !["file", "address"].includes(store.valueType) && (
              <div className="space-y-3">
                <FormSwitch id="hasDefaultValue" label={t("RecordModel.setDefaultValue")} />

                {store.form.hasDefaultValue && (
                  <RecordInputField
                    field={store.inputDefinition}
                    id="defaultValue"
                    label={t("RecordModel.defaultValue")}
                  />
                )}
              </div>
            )}

            {!store.isChannels && <FormSwitch id="required" label={t("RecordModel.required")} />}

            {!store.isCalculated && ["text", "url", "file"].includes(store.form.valueType) && (
              <FormSwitch id="multiple" label={t("RecordModel.multipleValues")} />
            )}
          </>

          {store.isCalculated && (
            <CollapsibleSection
              defaultOpen
              open={store.getError("expression") ? true : undefined}
              summary={t(`RecordModel.behaviors.${store.form.source}`)}
              title={t("RecordModel.fieldTabs.calculation")}
            >
              <CalculationFlow store={store} />
            </CollapsibleSection>
          )}

          {store.isCalculated && (
            <CollapsibleSection
              summary={[
                updateLabels[store.form.updates],
                ...(linkedList
                  ? [
                      store.form.publishedSummary
                        ? t("RecordModel.calculationFlow.shown")
                        : t("RecordModel.calculationFlow.private"),
                    ]
                  : []),
              ].join(" · ")}
              title={t("RecordModel.calculationFlow.moreOptions")}
            >
              <FormSelect
                id="updates"
                items={CALCULATION_UPDATES.map((value) => ({ value, label: updateLabels[value] }))}
                label={t("RecordModel.calculationFlow.updates")}
              />

              {store.form.updates === "whenChanged" && (
                <>
                  <FormSelect
                    required
                    id="triggerFieldId"
                    items={store.triggerFields.map((field) => ({
                      value: field.id,
                      label: field.label,
                    }))}
                    label={t("RecordModel.triggerField")}
                  />

                  {store.getError("triggerFieldId") && (
                    <p className="-mt-2 text-xs text-destructive">{store.triggerMessages.field}</p>
                  )}

                  {store.triggerField && (
                    <RecordInputField
                      field={{ ...store.triggerField, required: true }}
                      id="triggerValue"
                      label={t("RecordModel.triggerValue")}
                    />
                  )}

                  {store.getError("triggerValue") && (
                    <p className="-mt-2 text-xs text-destructive">{store.triggerMessages.value}</p>
                  )}
                </>
              )}

              {store.form.updates !== "live" && (
                <FormSwitch id="allowManualOverride" label={t("RecordModel.calculationFlow.typeOver")} />
              )}

              {linkedList && (store.canPublishSummary || store.original?.publishedSummary) && (
                <div className="space-y-2">
                  {store.canPublishSummary ? (
                    <FormSwitch
                      id="publishedSummary"
                      label={t("RecordModel.calculationFlow.showToEveryone", { list: thisList?.label ?? "" })}
                    />
                  ) : (
                    <p className="text-sm">{t("RecordModel.summaryApprovalRequired")}</p>
                  )}

                  {store.form.publishedSummary && (
                    <p className="text-xs text-muted-foreground">
                      {t("RecordModel.calculationFlow.showToEveryoneHelp", { list: linkedList.label })}
                    </p>
                  )}
                </div>
              )}
            </CollapsibleSection>
          )}

          {store.form.valueType === "select" && <FieldOptionsEditor store={store} />}

          <UsedBySection model={store.model} target={deleteTarget?.target ?? null} />

          {store.preview && (
            <RecordConfigurationPreview model={store.model} preview={store.preview} renewal={store.summaryRenewal} />
          )}
        </div>
      </AppForm>
    </ModelChangeSheet>
  );
});
