"use client";

import type { ConfirmableList } from "@/features/record-confirmation/record-confirmation.schema";
import type { RecordConfirmationModalStore } from "./record-confirmation-modal.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppForm } from "@/components/forms/form-context";
import { FormSelect } from "@/components/forms/form-select";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { AppModal } from "@/components/modal/app-modal";
import { AppModalHeading } from "@/components/modal/app-modal-heading";
import { toChipColor } from "@/constants/chip-colors";

type Props = { lists: ConfirmableList[]; store: RecordConfirmationModalStore };

export const RecordConfirmationModal = observer(function RecordConfirmationModal({ lists, store }: Props) {
  const t = useTranslations();
  const title = t("RecordConfirmation.add");

  return (
    <AppModal titleInContent size="sm" store={store} title={title}>
      <AppForm store={store}>
        <AppCard className="relative">
          <AppModalHeading title={title} />

          <AppCardBody className="pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]">
            <FormSelect
              required
              id="typeId"
              inputId="record-confirmation-list"
              items={lists.map(({ id, label }) => ({ value: id, label }))}
              label={t("RecordConfirmation.list")}
              placeholder={t("RecordConfirmation.choose")}
              onValueChange={store.chooseList}
            />

            <FormSelect
              required
              disabled={!store.fields.length}
              id="fieldId"
              inputId="record-confirmation-field"
              items={store.fields.map(({ id, label }) => ({ value: id, label }))}
              label={t("RecordConfirmation.field")}
              placeholder={t("RecordConfirmation.choose")}
              onValueChange={store.chooseField}
            />

            <FormSelect
              required
              description={t("RecordConfirmation.valueHint")}
              disabled={!store.options.length}
              id="optionId"
              inputId="record-confirmation-value"
              items={store.options.map(({ id, label, color }) => ({ value: id, label, color: toChipColor(color) }))}
              label={t("RecordConfirmation.value")}
              placeholder={t("RecordConfirmation.choose")}
            />
          </AppCardBody>

          <UnsavedChangesBar
            creating
            anchorScope="record-confirmation"
            saveLabel={t("RecordConfirmation.addConfirm")}
            store={store}
          />
        </AppCard>
      </AppForm>
    </AppModal>
  );
});
