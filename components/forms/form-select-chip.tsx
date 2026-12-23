"use client";

import type { ChipColor } from "@/constants/chip-colors";

import { useEffect, useState } from "react";
import { observer } from "mobx-react-lite";

import { AppChip } from "@/components/chip/app-chip";
import { FormLabel } from "./form-label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/core/utils/cn";

import { fieldDescribedBy } from "./field-ids";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { useFormFieldErrors, useResolvedFieldLabel } from "./use-form-field";

type SelectItemShape = {
  key: string;
  color?: ChipColor;
};

type Props = {
  id: string;
  inputId?: string;
  label?: string | null;
  placeholder?: string;
  required?: boolean;
  items: Iterable<SelectItemShape> | undefined;
  translateFn: (key: string) => string;
  disabledKeys?: Set<string> | Iterable<string>;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  containerClassName?: string;
};

export const FormSelectChip = observer(
  ({
    id,
    inputId,
    label,
    placeholder,
    required,
    items,
    translateFn,
    disabledKeys,
    disabled,
    readOnly,
    className,
    containerClassName,
  }: Props) => {
    const store = useAppForm();
    const [open, setOpen] = useState(false);
    const resolvedLabel = useResolvedFieldLabel(id, label);
    const raw = store?.getValue(id);
    const value = raw == null ? "" : String(raw);
    const { hasError, message } = useFormFieldErrors(id);

    const itemsArray = items ? Array.from(items) : [];
    const disabledSet = disabledKeys ? new Set(disabledKeys) : undefined;
    const selected = itemsArray.find((i) => i.key === value);
    const isDisabled = Boolean(disabled) || Boolean(store?.isLoading);
    const isReadOnly = !isDisabled && (Boolean(readOnly) || Boolean(store?.isReadOnly));
    const canEdit = !isDisabled && !isReadOnly;
    const domId = inputId ?? id;

    useEffect(() => {
      if (!canEdit) setOpen(false);
    }, [canEdit]);

    return (
      <div className={cn("space-y-1.5", containerClassName)}>
        {resolvedLabel && (
          <FormLabel fieldId={id} htmlFor={domId}>
            {resolvedLabel}

            {required ? <span className="text-destructive"> *</span> : null}
          </FormLabel>
        )}

        <Select
          disabled={isDisabled}
          open={canEdit && open}
          value={value}
          onOpenChange={(next) => setOpen(canEdit && next)}
          onValueChange={!canEdit ? undefined : (next) => store?.onChange(id, next)}
        >
          <SelectTrigger
            aria-describedby={fieldDescribedBy(domId, message)}
            aria-invalid={hasError}
            aria-readonly={isReadOnly || undefined}
            className={cn("w-full", className, isReadOnly && "[&>svg:last-child]:hidden")}
            id={domId}
          >
            <SelectValue placeholder={placeholder ?? " "}>
              {selected ? <AppChip variant={selected.color ?? "secondary"}>{translateFn(selected.key)}</AppChip> : null}
            </SelectValue>
          </SelectTrigger>

          <SelectContent>
            {itemsArray.map((item) => (
              <SelectItem
                key={item.key}
                disabled={disabledSet?.has(item.key)}
                textValue={translateFn(item.key)}
                value={item.key}
              >
                <AppChip variant={item.color ?? "secondary"}>{translateFn(item.key)}</AppChip>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <FormFieldNotes domId={domId} error={message} />
      </div>
    );
  },
);
