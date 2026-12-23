"use client";

import type { ReactNode } from "react";

import { observer } from "mobx-react-lite";

import { DecimalInput } from "./decimal-input";
import { FormLabel } from "./form-label";
import { FormControlRow } from "./form-control-row";
import { cn } from "@/core/utils/cn";

import { useAppForm } from "./form-context";
import { useFormFieldErrors, useResolvedFieldLabel } from "./use-form-field";

type Props = {
  id: string;
  inputId?: string;
  label?: string | null;
  ariaLabel?: string;
  required?: boolean;
  className?: string;
  containerClassName?: string;
  disabled?: boolean;
  readOnly?: boolean;
  endContent?: ReactNode;
};

export const FormDecimalInput = observer(function FormDecimalInput({
  id,
  inputId,
  label,
  ariaLabel,
  required,
  className,
  containerClassName,
  disabled,
  readOnly,
  endContent,
}: Props) {
  const store = useAppForm();
  const resolvedLabel = useResolvedFieldLabel(id, label);
  const { hasError } = useFormFieldErrors(id);
  const isDisabled = Boolean(disabled || store?.isLoading);
  const isReadOnly = !isDisabled && Boolean(readOnly || store?.isReadOnly);
  const domId = inputId ?? id;

  const raw = store?.getValue(id);
  const stored = raw === undefined || raw === null ? "" : String(raw);

  return (
    <div className={cn("space-y-1.5", containerClassName)}>
      {resolvedLabel && (
        <div className="flex items-center gap-1.5">
          <FormLabel fieldId={id} htmlFor={domId}>
            {resolvedLabel}

            {required ? <span className="text-destructive"> *</span> : null}
          </FormLabel>
        </div>
      )}

      <FormControlRow>
        <DecimalInput
          aria-invalid={hasError}
          aria-label={ariaLabel}
          className={cn(endContent && "pr-14", className)}
          disabled={isDisabled}
          id={domId}
          readOnly={isReadOnly}
          required={required}
          value={stored}
          onValueChange={(next) => store?.onChange(id, next || undefined)}
        />

        {endContent && (
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-sm text-muted-foreground">
            {endContent}
          </span>
        )}
      </FormControlRow>
    </div>
  );
});
