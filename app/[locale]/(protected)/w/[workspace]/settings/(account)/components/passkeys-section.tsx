"use client";

import type { PasskeyDto, Passkeys } from "@/features/passkey/passkey.schema";

import { KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { PASSKEYS_ANCHOR } from "@/app/components/passkeys/passkey-links";
import { passkeyObstacle } from "@/app/components/passkeys/passkey-obstacle";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { useModalRegistration } from "@/components/modal/use-modal-registration";
import { focusSettingsPanelRow } from "@/components/shared/focus-settings-panel-row";
import {
  SettingsPanel,
  SettingsPanelAddButton,
  SettingsPanelAddRow,
  SettingsPanelLogo,
  SettingsPanelMessage,
  SettingsPanelRow,
} from "@/components/shared/settings-panel";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { useClientReady } from "@/core/utils/use-client-ready";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { forgetSessionHint } from "@/features/auth/session-hint";
import { useRouter } from "@/i18n/navigation";

import { PasskeyModal } from "./passkey-modal";
import { PasskeyModalStore } from "./passkey-modal.store";
import { removePasskeyAction, signInAgainForPasskeysAction } from "../actions";

export function PasskeysSection({ initial }: { initial: Passkeys }) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const rootStore = useRootStore();
  const router = useRouter();
  const clientReady = useClientReady();
  const { showConfirmation } = useDeleteConfirmation();
  const [passkeys, setPasskeys] = useState(initial.passkeys);
  const [signingOut, startSigningOut] = useTransition();
  const [modalStore] = useState(
    () =>
      new PasskeyModalStore(
        rootStore,
        (passkey) => setPasskeys((current) => [...current, passkey]),
        () => router.refresh(),
      ),
  );
  useModalRegistration(modalStore);
  const obstacle = clientReady ? passkeyObstacle() : null;

  function remove({ id, name }: PasskeyDto, index: number) {
    showConfirmation({
      title: t("Passkeys.removeTitle"),
      message: t("Passkeys.removeDescription", { name }),
      confirmLabel: t("Common.actions.remove"),
      successKey: "Passkeys.removed",
      focusAfterConfirm: () => focusSettingsPanelRow(PASSKEYS_ANCHOR, "[data-passkey]", index),
      onConfirm: async () => {
        const result = await removePasskeyAction({ id });
        if (!result.ok) {
          if (result.code === CustomErrorCode.passkeyFreshSignInRequired) router.refresh();
          toastZodErrorTree(result.error);
          return false;
        }
        setPasskeys((current) => current.filter((passkey) => passkey.id !== id));
        return true;
      },
    });
  }

  function signInAgain() {
    startSigningOut(async () => {
      try {
        const result = await signInAgainForPasskeysAction();
        if (result.ok) forgetSessionHint();
        else toastZodErrorTree(result.error);
      } catch (error) {
        reportApplicationError(error);
      }
    });
  }

  return (
    <SettingsPanel description={t("Passkeys.description")} id={PASSKEYS_ANCHOR} title={t("Passkeys.title")}>
      {passkeys.length ? (
        passkeys.map((passkey, index) => (
          <SettingsPanelRow key={passkey.id} data-passkey={passkey.id}>
            <SettingsPanelLogo>
              <KeyRound aria-hidden className="size-5 text-muted-foreground" />
            </SettingsPanelLogo>

            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm font-medium">{passkey.name}</span>

              <span className="text-xs text-muted-foreground">
                {passkey.lastUsedAt
                  ? t("Passkeys.detailUsed", {
                      since: intlStore.formatDescriptiveShortDate(passkey.createdAt),
                      used: intlStore.formatRelativeTime(passkey.lastUsedAt),
                    })
                  : t("Passkeys.detail", { since: intlStore.formatDescriptiveShortDate(passkey.createdAt) })}
              </span>
            </span>

            {initial.freshSignIn ? (
              <Button
                aria-label={t("Passkeys.removeNamed", { name: passkey.name })}
                size="sm"
                variant="secondary"
                onClick={() => remove(passkey, index)}
              >
                {t("Common.actions.remove")}
              </Button>
            ) : null}
          </SettingsPanelRow>
        ))
      ) : (
        <SettingsPanelMessage>{t("Passkeys.empty")}</SettingsPanelMessage>
      )}

      {obstacle ? (
        <SettingsPanelMessage>
          {obstacle === "wrongAddress" ? t("Common.errors.passkeyWrongAddress") : t("Passkeys.unsupported")}
        </SettingsPanelMessage>
      ) : initial.freshSignIn ? (
        <SettingsPanelAddRow>
          <SettingsPanelAddButton
            hint={t("Passkeys.addHint")}
            id="settings-passkeys-add"
            label={t("Passkeys.add")}
            onClick={modalStore.add}
          />
        </SettingsPanelAddRow>
      ) : (
        <SettingsPanelMessage>
          <span className="min-w-0 flex-1 basis-56">{t("Passkeys.freshSignIn")}</span>

          <Button
            aria-busy={signingOut || undefined}
            disabled={signingOut}
            id="settings-passkeys-sign-in"
            size="sm"
            variant="secondary"
            onClick={signInAgain}
          >
            {signingOut ? <Spinner aria-label={t("Loading.text")} size="sm" /> : null}

            {t("Passkeys.signInAgain")}
          </Button>
        </SettingsPanelMessage>
      )}

      <PasskeyModal store={modalStore} />
    </SettingsPanel>
  );
}
