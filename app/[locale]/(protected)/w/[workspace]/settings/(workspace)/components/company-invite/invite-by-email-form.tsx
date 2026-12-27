"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ButtonSpinner } from "@/components/ui/spinner";
import { AppForm } from "@/components/forms/form-context";
import { FormInputChips } from "@/components/forms/form-input-chips";
import { useRootStore } from "@/core/stores/root-store.provider";

import { MAX_INVITE_EMAILS } from "./invite-by-email.store";

export const InviteByEmailForm = observer(() => {
  const t = useTranslations();
  const { inviteByEmailStore: store } = useRootStore();
  const { form, isLoading } = store;

  return (
    <AppForm className="flex flex-col gap-2" store={store}>
      <FormInputChips
        arrayMode
        id="emails"
        inputId="invite-modal-emails"
        placeholder={form.emails.length === 0 ? t("OnboardingWizard.invite.emailPlaceholder") : ""}
      />

      <p className="text-xs text-muted-foreground">
        {t("OnboardingWizard.invite.emailCount", {
          current: form.emails.length,
          max: MAX_INVITE_EMAILS,
        })}
      </p>

      <div className="flex justify-end">
        <Button disabled={isLoading} id="invite-modal-send" size="sm" type="submit">
          {isLoading && <ButtonSpinner className="size-4" />}

          {t("OnboardingWizard.invite.send")}
        </Button>
      </div>
    </AppForm>
  );
});
