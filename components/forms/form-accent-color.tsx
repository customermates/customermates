"use client";

import { useEffect, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Input } from "@/components/ui/input";
import { cn } from "@/core/utils/cn";
import { isBrandColor } from "@/features/workspace-brand/brand-color";

import { fieldDescribedBy } from "./field-ids";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { FormLabel } from "./form-label";
import { useFormFieldErrors, useTextFieldLock } from "./use-form-field";

type Props = {
  id: string;
  idPrefix: string;
  label: string;
  hint?: string;
  fallbackColor?: string | null;
  placeholder?: string;
  editable: boolean;
  containerClassName?: string;
};

export const FormAccentColor = observer(function FormAccentColor({
  id,
  idPrefix,
  label,
  hint,
  fallbackColor,
  placeholder,
  editable,
  containerClassName = "w-44",
}: Props) {
  const t = useTranslations();
  const store = useAppForm();
  const [standardColor, setStandardColor] = useState("");

  useEffect(() => {
    const primary = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase();
    if (isBrandColor(primary)) setStandardColor(primary);
  }, []);

  const value = String(store?.getValue(id) ?? "");
  const normalized = value.trim().toLowerCase();
  const valid = normalized === "" || isBrandColor(normalized);
  const { hasError, message } = useFormFieldErrors(id, valid ? undefined : t("Common.errors.emailLinkColourInvalid"));
  const { isDisabled, isReadOnly } = useTextFieldLock({ readOnly: !editable });
  const isLoading = Boolean(store?.isLoading);

  return (
    <div className="space-y-1.5">
      <FormLabel htmlFor={idPrefix} invalid={hasError}>
        {label}
      </FormLabel>

      <div className="flex flex-wrap items-center gap-2">
        <div className={cn("relative", containerClassName)}>
          <Input
            aria-describedby={fieldDescribedBy(idPrefix, message, hint)}
            aria-invalid={hasError}
            autoComplete="off"
            className="pr-10 font-mono"
            disabled={isDisabled}
            id={idPrefix}
            maxLength={7}
            placeholder={placeholder}
            readOnly={isReadOnly}
            spellCheck={false}
            value={value}
            onChange={(event) => store?.onChange(id, event.target.value)}
          />

          <input
            aria-label={t("Workspaces.branding.accentPicker")}
            className={cn(
              "absolute top-1/2 right-1.5 size-9 -translate-y-1/2 cursor-pointer rounded-md border border-input bg-input-background p-1 disabled:cursor-not-allowed disabled:opacity-50",
              FOCUS_EDGE_CLASS,
            )}
            disabled={!editable || isLoading}
            id={`${idPrefix}-picker`}
            type="color"
            value={isBrandColor(normalized) ? normalized : (fallbackColor ?? standardColor)}
            onChange={(event) => store?.onChange(id, event.target.value)}
          />
        </div>

        {normalized !== "" && editable ? (
          <Button
            disabled={isLoading}
            id={`${idPrefix}-reset`}
            type="button"
            variant="ghost"
            onClick={() => store?.onChange(id, "")}
          >
            {t("Common.actions.reset")}
          </Button>
        ) : null}
      </div>

      <FormFieldNotes domId={idPrefix} error={message} hint={hint} />
    </div>
  );
});
