"use client";

import type { ReactNode } from "react";

import { observer } from "mobx-react-lite";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";

import { FormLabel } from "./form-label";
import { cn } from "@/core/utils/cn";

import { fieldDescribedBy } from "./field-ids";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { useFormFieldErrors } from "./use-form-field";

export type FormRadioGroupOption = {
  value: string;
  label: ReactNode;
  disabled?: boolean;
};

type Props = {
  id: string;
  label?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  required?: boolean;
  disabled?: boolean;
  options?: FormRadioGroupOption[];
  orientation?: "horizontal" | "vertical";
  children?: ReactNode;
  className?: string;
  containerClassName?: string;
};

export const FormRadioGroup = observer(
  ({
    id,
    label,
    ariaLabel,
    ariaLabelledBy,
    required,
    disabled,
    options,
    orientation = "horizontal",
    children,
    className,
    containerClassName,
  }: Props) => {
    const store = useAppForm();
    const raw = store?.getValue(id);
    const value = raw == null ? "" : String(raw);
    const { hasError, message } = useFormFieldErrors(id);
    const isDisabled = Boolean(disabled || store?.isLoading);
    const isReadOnly = !isDisabled && (store?.isReadOnly ?? false);
    const labelId = `${id}-label`;

    return (
      <div className={cn("space-y-1.5", containerClassName)}>
        {label && (
          <FormLabel fieldId={id} id={labelId}>
            {label}

            {required ? <span className="text-destructive"> *</span> : null}
          </FormLabel>
        )}

        <RadioGroup
          aria-describedby={fieldDescribedBy(id, message)}
          aria-invalid={hasError}
          aria-label={!label && !ariaLabelledBy ? ariaLabel : undefined}
          aria-labelledby={ariaLabelledBy ?? (label ? labelId : undefined)}
          aria-readonly={isReadOnly || undefined}
          className={cn(orientation === "horizontal" ? "flex flex-wrap gap-4" : "grid gap-3", className)}
          disabled={isDisabled}
          id={id}
          value={value}
          onValueChange={isReadOnly ? undefined : (next) => store?.onChange(id, next)}
        >
          {options?.map((option) => {
            const itemId = `${id}-${option.value}`;
            return (
              <div key={option.value} className="flex items-center gap-2">
                <RadioGroupItem
                  data-readonly={(isReadOnly && !option.disabled) || undefined}
                  disabled={option.disabled}
                  id={itemId}
                  value={option.value}
                />

                <Label className="font-normal" htmlFor={itemId}>
                  {option.label}
                </Label>
              </div>
            );
          })}

          {children}
        </RadioGroup>

        <FormFieldNotes domId={id} error={message} />
      </div>
    );
  },
);
