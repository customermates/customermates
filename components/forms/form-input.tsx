"use client";

import type { ComponentProps, ReactNode } from "react";

import { observer } from "mobx-react-lite";

import { Input } from "@/components/ui/input";
import { FormLabel } from "./form-label";
import { FormControlRow } from "./form-control-row";
import { cn } from "@/core/utils/cn";

import { fieldDescribedBy } from "./field-ids";
import { FLUSH_CONTROL_CLASS } from "./flush-control";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { useFormFieldErrors, useResolvedFieldLabel } from "./use-form-field";

type Props = Omit<ComponentProps<"input">, "value" | "onChange" | "id"> & {
  id: string;
  inputId?: string;
  label?: string | null;
  description?: ReactNode;
  error?: string;
  required?: boolean;
  className?: string;
  containerClassName?: string;
  disabled?: boolean;
  readOnly?: boolean;
  endContent?: ReactNode;
  labelEndAddon?: ReactNode;
  controlStartAddon?: ReactNode;
  flush?: boolean;
  onValueChange?: (value: string) => void;
};

export const FormInput = observer(
  ({
    id,
    inputId,
    label,
    description,
    error,
    required,
    className,
    containerClassName,
    disabled,
    readOnly,
    endContent,
    labelEndAddon,
    controlStartAddon,
    flush = false,
    onValueChange,
    ...props
  }: Props) => {
    const store = useAppForm();
    const resolvedLabel = useResolvedFieldLabel(id, label);
    const value = (store?.getValue(id) as string | number | undefined) ?? "";
    const { hasError, message } = useFormFieldErrors(id, error);
    const isDisabled = Boolean(disabled || store?.isLoading);
    const isReadOnly = !isDisabled && Boolean(readOnly || store?.isReadOnly);
    const domId = inputId ?? id;

    return (
      <div className={cn("space-y-1.5", containerClassName)}>
        {resolvedLabel && (
          <div className="flex items-center gap-1.5">
            <FormLabel htmlFor={domId} invalid={hasError}>
              {resolvedLabel}

              {required ? <span className="text-destructive"> *</span> : null}
            </FormLabel>

            {labelEndAddon}
          </div>
        )}

        <FormControlRow startAddon={controlStartAddon}>
          <Input
            aria-describedby={fieldDescribedBy(domId, message, description)}
            aria-invalid={hasError}
            className={cn(flush && FLUSH_CONTROL_CLASS, endContent && "pr-10", className)}
            disabled={isDisabled}
            id={domId}
            readOnly={isReadOnly}
            required={required}
            value={value}
            onChange={(event) =>
              onValueChange ? onValueChange(event.target.value) : store?.onChange(id, event.target.value)
            }
            {...props}
          />

          {endContent && (
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center">{endContent}</div>
          )}
        </FormControlRow>

        <FormFieldNotes domId={domId} error={message} hint={description} inset={flush} />
      </div>
    );
  },
);
