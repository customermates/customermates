"use client";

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
  const removesProtection = store.purpose === "removeProtection";

  function openProfile() {
    store.close();
    navigationGuard.tryNavigate(() => router.push(PASSKEYS_HREF));
  }

  const dialog =
    status === "noPasskey"
      ? {
          confirmLabel: t("Passkeys.confirmation.openProfile"),
          description: removesProtection
            ? t("Passkeys.confirmation.removeNoPasskey")
            : t("Passkeys.confirmation.noPasskey"),
          onConfirm: openProfile,
        }
      : status === "unsupported"
        ? { description: t("Passkeys.unsupported") }
        : status === "wrongAddress"
          ? { description: t("Common.errors.passkeyWrongAddress") }
          : {
              confirmLabel: t("Passkeys.confirmation.confirm"),
              description: removesProtection
                ? t("Passkeys.confirmation.removeDescription")
                : t("Passkeys.confirmation.description"),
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
