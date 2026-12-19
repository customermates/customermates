"use client";

import { useEffect, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { isBrandColor } from "@/features/workspace-brand/brand-color";

import { useAppForm } from "./form-context";
import { FormInput } from "./form-input";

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

  const normalized = String(store?.getValue(id) ?? "")
    .trim()
    .toLowerCase();
  const valid = normalized === "" || isBrandColor(normalized);
  const describedBy = valid ? (hint ? `${idPrefix}-hint` : undefined) : `${idPrefix}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-end gap-2">
        <FormInput
          aria-describedby={describedBy}
          aria-invalid={!valid}
          autoComplete="off"
          className="font-mono"
          containerClassName={containerClassName}
          endContent={
            <input
              aria-label={t("Workspaces.branding.accentPicker")}
              className="size-9 shrink-0 cursor-pointer rounded-md border border-input bg-input-background p-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!editable || store?.isLoading}
              id={`${idPrefix}-picker`}
              type="color"
              value={isBrandColor(normalized) ? normalized : (fallbackColor ?? standardColor)}
              onChange={(event) => store?.onChange(id, event.target.value)}
            />
          }
          id={id}
          inputId={idPrefix}
          label={label}
          maxLength={7}
          placeholder={placeholder}
          readOnly={!editable}
          spellCheck={false}
        />

        {normalized !== "" && editable ? (
          <Button
            disabled={store?.isLoading}
            id={`${idPrefix}-reset`}
            type="button"
            variant="ghost"
            onClick={() => store?.onChange(id, "")}
          >
            {t("Common.actions.reset")}
          </Button>
        ) : null}
      </div>

      {valid ? (
        hint ? (
          <span className="text-xs text-subdued" id={`${idPrefix}-hint`}>
            {hint}
          </span>
        ) : null
      ) : (
        <p className="text-xs text-destructive" id={`${idPrefix}-error`} role="alert">
          {t("Common.errors.emailLinkColourInvalid")}
        </p>
      )}
    </div>
  );
});
