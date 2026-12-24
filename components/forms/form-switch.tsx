"use client";

import type { ReactNode } from "react";

import { observer } from "mobx-react-lite";

import { Switch } from "@/components/ui/switch";
import { FormLabel } from "./form-label";
import { cn } from "@/core/utils/cn";

import { fieldDescribedBy } from "./field-ids";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { useFormFieldErrors } from "./use-form-field";

type Props = {
  id: string;
  inputId?: string;
  label?: ReactNode;
  required?: boolean;
  size?: "sm" | "default";
  className?: string;
  containerClassName?: string;
};

export const FormSwitch = observer(
  ({ id, inputId, label, required, size = "default", className, containerClassName }: Props) => {
    const store = useAppForm();
    const checked = Boolean(store?.getValue(id));
    const { hasError, message } = useFormFieldErrors(id);
    const isLoading = store?.isLoading ?? false;
    const isReadOnly = !isLoading && (store?.isReadOnly ?? false);
    const domId = inputId ?? id;

    return (
      <div className={cn("space-y-1.5", containerClassName)}>
        <div className="flex items-center gap-2">
          <Switch
            aria-describedby={fieldDescribedBy(domId, message)}
            aria-invalid={hasError}
            aria-readonly={isReadOnly || undefined}
            checked={checked}
            className={className}
            disabled={isLoading}
            id={domId}
            size={size}
            onCheckedChange={isReadOnly ? undefined : (next) => store?.onChange(id, next)}
          />

          {label && (
            <FormLabel fieldId={id} htmlFor={domId}>
              {label}

              {required ? <span className="text-destructive"> *</span> : null}
            </FormLabel>
          )}
        </div>

        <FormFieldNotes domId={domId} error={message} />
      </div>
    );
  },
);
