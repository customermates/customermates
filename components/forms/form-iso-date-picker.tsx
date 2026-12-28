"use client";

import type { ReactNode } from "react";
import type { DateDisplayFormat } from "@/constants/date-format";

import { useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { IsoDatePicker } from "@/components/ui/iso-date-picker";
import { fromLocalIso, parseLocalDay } from "@/components/ui/iso-date-values";
import { cn } from "@/core/utils/cn";

import { fieldDescribedBy } from "./field-ids";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { FormLabel } from "./form-label";
import { useFormFieldErrors } from "./use-form-field";

type Props = {
  id: string;
  inputId?: string;
  label?: string | null;
  ariaLabel?: string;
  description?: ReactNode;
  placeholder?: string;
  required?: boolean;
  error?: string;
  displayFormat?: DateDisplayFormat;
  dateOnly?: boolean;
  clearable?: boolean;
  min?: string;
  value?: string;
  onValueChange?: (value: string | undefined) => void;
  onPicked?: () => void;
  closeOnPick?: boolean;
  className?: string;
  containerClassName?: string;
  inline?: boolean;
};

export const FormIsoDatePicker = observer(
  ({
    id,
    inputId,
    label,
    ariaLabel,
    description,
    placeholder,
    required,
    error,
    displayFormat,
    dateOnly = true,
    clearable = true,
    min,
    value: controlledValue,
    onValueChange,
    onPicked,
    closeOnPick = false,
    className,
    containerClassName,
    inline = false,
  }: Props) => {
    const t = useTranslations();
    const store = useAppForm();
    const [open, setOpen] = useState(false);

    const raw = controlledValue ?? store?.getValue(id);
    const domId = inputId ?? id;
    const isoValue = typeof raw === "string" && raw !== "" ? raw : undefined;
    const parsed = fromLocalIso(isoValue, dateOnly);
    const { hasError, message } = useFormFieldErrors(id, error);
    const isLoading = store?.isLoading ?? false;
    const isReadOnly = !isLoading && (store?.isReadOnly ?? false);
    const canEdit = !isReadOnly && !isLoading;

    function finishPick() {
      if (!onPicked && !closeOnPick) return;
      setOpen(false);
      onPicked?.();
    }

    const picker = (
      <IsoDatePicker
        className={cn(parsed && clearable && "active:scale-100", className)}
        clearable={clearable}
        dateOnly={dateOnly}
        describedBy={fieldDescribedBy(domId, message, description)}
        disabled={isLoading}
        displayFormat={displayFormat}
        id={domId}
        inline={inline}
        invalid={hasError}
        min={parseLocalDay(min)}
        open={canEdit && open}
        panelLabel={label ?? ariaLabel}
        placeholder={placeholder ?? t("Common.inputs.datePlaceholder")}
        readOnly={isReadOnly}
        selected={parsed}
        timeLabel={t("Common.inputs.time")}
        onChange={onValueChange ?? ((value) => store?.onChange(id, value))}
        onOpenChange={canEdit ? setOpen : undefined}
        onPicked={finishPick}
      />
    );

    if (inline) {
      return (
        <div
          aria-describedby={fieldDescribedBy(domId, message, description)}
          aria-label={label ?? ariaLabel}
          data-inline-date-picker=""
          data-invalid={hasError || undefined}
          role="group"
        >
          {picker}

          <FormFieldNotes inset domId={domId} error={message} hint={description} />
        </div>
      );
    }

    return (
      <div className={cn("flex flex-col gap-1.5", containerClassName)}>
        {label && (
          <FormLabel fieldId={id} htmlFor={domId}>
            {label}

            {required ? <span className="text-destructive"> *</span> : null}
          </FormLabel>
        )}

        {picker}

        <FormFieldNotes domId={domId} error={message} hint={description} />
      </div>
    );
  },
);
