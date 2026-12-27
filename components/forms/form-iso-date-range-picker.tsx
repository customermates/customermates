"use client";

import type { DateDisplayFormat } from "@/constants/date-format";

import { useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { IsoDateRangePicker } from "@/components/ui/iso-date-range-picker";
import { fromLocalIso } from "@/components/ui/iso-date-values";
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
  placeholder?: string;
  required?: boolean;
  displayFormat?: DateDisplayFormat;
  dateOnly?: boolean;
  className?: string;
  containerClassName?: string;
  inline?: boolean;
  onPicked?: () => void;
};

export const FormIsoDateRangePicker = observer(
  ({
    id,
    inputId,
    label,
    ariaLabel,
    placeholder,
    required,
    displayFormat,
    dateOnly = true,
    className,
    containerClassName,
    inline = false,
    onPicked,
  }: Props) => {
    const t = useTranslations();
    const store = useAppForm();
    const [open, setOpen] = useState(false);

    const raw = store?.getValue(id);
    const domId = inputId ?? id;
    const range = parseRange(typeof raw === "string" ? raw : undefined, dateOnly);
    const { hasError, message } = useFormFieldErrors(id);
    const isLoading = store?.isLoading ?? false;
    const isReadOnly = !isLoading && (store?.isReadOnly ?? false);
    const canEdit = !isReadOnly && !isLoading;

    const picker = (
      <IsoDateRangePicker
        className={cn(range && "active:scale-100", className)}
        dateOnly={dateOnly}
        describedBy={fieldDescribedBy(domId, message)}
        disabled={isLoading}
        displayFormat={displayFormat}
        from={range?.from}
        id={domId}
        inline={inline}
        invalid={hasError}
        open={canEdit && open}
        panelLabel={label ?? ariaLabel}
        placeholder={placeholder ?? t("Common.inputs.dateRangePlaceholder")}
        readOnly={isReadOnly}
        to={range?.to}
        onChange={(value) => store?.onChange(id, value?.join(","))}
        onOpenChange={canEdit ? setOpen : undefined}
        onPicked={onPicked}
      />
    );

    if (inline) {
      return (
        <div
          aria-describedby={fieldDescribedBy(domId, message)}
          aria-label={label ?? ariaLabel}
          data-inline-date-picker=""
          data-invalid={hasError || undefined}
          role="group"
        >
          {picker}

          <FormFieldNotes inset domId={domId} error={message} />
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

        <FormFieldNotes domId={domId} error={message} />
      </div>
    );
  },
);

function parseRange(value: string | undefined, dateOnly: boolean): { from: Date; to: Date } | undefined {
  if (!value) return undefined;
  const [from, to] = value.split(",").map((part) => fromLocalIso(part.trim(), dateOnly));
  return from && to && { from, to };
}
