"use client";

import type { ConfirmableList } from "@/features/record-confirmation/record-confirmation.schema";
import type { RecordConfirmationModalStore } from "./record-confirmation-modal.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { PASSKEYS_HREF } from "@/app/components/passkeys/passkey-links";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppForm } from "@/components/forms/form-context";
import { FormSelect } from "@/components/forms/form-select";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { AppModal } from "@/components/modal/app-modal";
import { AppModalHeading } from "@/components/modal/app-modal-heading";
import { Alert } from "@/components/shared/alert";
import { Button } from "@/components/ui/button";
import { toChipColor } from "@/constants/chip-colors";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useRouter } from "@/i18n/navigation";

type Props = { lists: ConfirmableList[]; needsPasskeys: boolean; store: RecordConfirmationModalStore };

export const RecordConfirmationModal = observer(function RecordConfirmationModal({
  lists,
  needsPasskeys,
  store,
}: Props) {
  const t = useTranslations();
  const router = useRouter();
  const { navigationGuard } = useRootStore();
  const title = t("RecordConfirmation.add");

  function openProfile() {
    store.close();
    navigationGuard.tryNavigate(() => router.push(PASSKEYS_HREF));
  }

  if (needsPasskeys) {
    return (
      <AppModal titleInContent size="sm" store={store} title={title}>
        <AppCard>
          <AppModalHeading title={title} />

          <AppCardBody>
            <Alert
              stacked
              action={
                <Button id="record-confirmation-profile" size="sm" variant="secondary" onClick={openProfile}>
                  {t("Passkeys.confirmation.openProfile")}
                </Button>
              }
              description={t("Common.errors.recordConfirmationTwoPasskeys")}
              variant="warning"
            />
          </AppCardBody>
        </AppCard>
      </AppModal>
    );
  }

  return (
    <AppModal titleInContent initialFocus="#record-confirmation-list" size="sm" store={store} title={title}>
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
            compact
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
