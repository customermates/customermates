"use client";

import type { PasskeyModalStore } from "./passkey-modal.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppForm } from "@/components/forms/form-context";
import { FormInput } from "@/components/forms/form-input";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { AppModal } from "@/components/modal/app-modal";
import { AppModalHeading } from "@/components/modal/app-modal-heading";
import { Alert } from "@/components/shared/alert";
import { PASSKEY_NAME_MAX_LENGTH } from "@/features/passkey/passkey.schema";

export const PasskeyModal = observer(function PasskeyModal({ store }: { store: PasskeyModalStore }) {
  const t = useTranslations();
  const title = t("Passkeys.add");

  return (
    <AppModal titleInContent initialFocus="#passkey-name" size="sm" store={store} title={title}>
      <AppForm store={store}>
        <AppCard className="relative">
          <AppModalHeading title={title} />

          <AppCardBody className="pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]">
            <p className="text-x-sm text-subdued">{t("Passkeys.addDescription")}</p>

            {store.refusal ? (
              <Alert
                description={
                  store.refusal === "wrongAddress" ? t("Common.errors.passkeyWrongAddress") : t("Passkeys.notUsed")
                }
                variant="warning"
              />
            ) : null}

            <FormInput
              required
              autoComplete="off"
              description={t("Passkeys.nameHint")}
              id="name"
              inputId="passkey-name"
              maxLength={PASSKEY_NAME_MAX_LENGTH}
            />
          </AppCardBody>

          <UnsavedChangesBar
            compact
            creating
            anchorScope="passkey"
            saveLabel={t("Passkeys.addConfirm")}
            store={store}
          />
        </AppCard>
      </AppForm>
    </AppModal>
  );
});
