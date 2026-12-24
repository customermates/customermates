"use client";

import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";

import { FormInput } from "@/components/forms/form-input";
import { useAppForm } from "@/components/forms/form-context";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { cn } from "@/core/utils/cn";
import { DEFAULT_LINK_HEX, emailLinkContrast, isEmailLinkHex } from "@/ee/messaging/email-settings";

export const EmailLinkColorField = observer(() => {
  const t = useTranslations();
  const store = useAppForm();
  const id = "settings.appearance.linkHex";
  const value = String(store?.getValue(id) ?? "");
  const disabled = store?.isDisabled;
  const normalized = value.toLowerCase();
  const valid = isEmailLinkHex(value);
  const contrast = valid ? emailLinkContrast(normalized) : null;

  return (
    <FormInput
      autoComplete="off"
      className="font-mono"
      containerClassName="min-w-0"
      description={
        contrast && !contrast.readable ? (
          <span aria-live="polite" className="text-warning-soft-foreground">
            {t("ConnectedAccountsCard.emailLinkColourLowContrast", {
              light: contrast.light.toFixed(1),
              dark: contrast.dark.toFixed(1),
            })}
          </span>
        ) : undefined
      }
      endContent={
        <input
          aria-label={t("ConnectedAccountsCard.emailLinkColourPicker")}
          className={cn(
            "border-input bg-input-background size-9 shrink-0 cursor-pointer rounded-md border p-1 disabled:cursor-not-allowed disabled:opacity-50",
            FOCUS_EDGE_CLASS,
          )}
          disabled={disabled}
          type="color"
          value={valid ? normalized : DEFAULT_LINK_HEX}
          onChange={(event) => store?.onChange(id, event.target.value)}
        />
      }
      error={valid ? undefined : t("Common.errors.emailLinkColourInvalid")}
      id={id}
      label={t("ConnectedAccountsCard.emailLinkColour")}
      maxLength={7}
      placeholder={t("ConnectedAccountsCard.emailLinkColourPlaceholder")}
      spellCheck={false}
    />
  );
});
