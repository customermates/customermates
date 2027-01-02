"use client";

import type { PasskeyConfirmationPurpose } from "./passkey-confirmation.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { ConfirmDialog } from "@/components/modal/confirm-dialog";
import { Alert } from "@/components/shared/alert";
import { Button } from "@/components/ui/button";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useRouter } from "@/i18n/navigation";

import { PASSKEYS_HREF } from "./passkey-links";

export const PasskeyConfirmationDialog = observer(() => {
  const t = useTranslations();
  const router = useRouter();
  const { navigationGuard, passkeyConfirmationStore: store } = useRootStore();
  const { status } = store;
  const purposeTexts: Record<PasskeyConfirmationPurpose, { description: string; noPasskey: string }> = {
    takeValue: {
      description: t("Passkeys.confirmation.description"),
      noPasskey: t("Passkeys.confirmation.noPasskey"),
    },
    removeProtection: {
      description: t("Passkeys.confirmation.removeDescription"),
      noPasskey: t("Passkeys.confirmation.removeNoPasskey"),
    },
    createFollowUp: {
      description: t("Passkeys.confirmation.followUpDescription"),
      noPasskey: t("Passkeys.confirmation.followUpNoPasskey"),
    },
  };
  const texts = purposeTexts[store.purpose];

  function openProfile() {
    store.close();
    navigationGuard.tryNavigate(() => router.push(PASSKEYS_HREF));
  }

  const dialog =
    status === "noPasskey"
      ? {
          confirmLabel: t("Passkeys.confirmation.openProfile"),
          description: texts.noPasskey,
          onConfirm: openProfile,
        }
      : status === "unsupported"
        ? { description: t("Passkeys.unsupported") }
        : status === "wrongAddress"
          ? { description: t("Common.errors.passkeyWrongAddress") }
          : {
              confirmLabel: t("Passkeys.confirmation.confirm"),
              description: texts.description,
              onConfirm: store.confirm,
            };

  return (
    <ConfirmDialog
      anchorScope="passkey-confirmation"
      busy={store.isLoading}
      confirmDisabled={status === "loading"}
      confirmVariant="default"
      open={store.isOpen}
      title={t("Passkeys.confirmation.title")}
      onCancel={store.close}
      {...dialog}
    >
      {status === "notUsed" ? (
        <Alert
          stacked
          action={
            <Button id="passkey-confirmation-profile" size="sm" variant="secondary" onClick={openProfile}>
              {t("Passkeys.confirmation.openProfile")}
            </Button>
          }
          description={t("Passkeys.notUsed")}
          variant="warning"
        />
      ) : null}
    </ConfirmDialog>
  );
});
