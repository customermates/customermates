"use client";

import type { ReactNode } from "react";

import { CalendarIcon } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { focusCalendarDay } from "@/components/ui/calendar";
import { InputClearButton } from "@/components/ui/input-clear-button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TimeInput } from "@/components/ui/time-input";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { cn } from "@/core/utils/cn";

import { localTimeValue, withTimeValue } from "./iso-date-values";

export type IsoDateButtonProps = {
  id: string;
  className?: string;
  describedBy?: string;
  disabled?: boolean;
  invalid?: boolean;
  open?: boolean;
  panelLabel?: string;
  placeholder?: string;
  readOnly?: boolean;
  onOpenChange?: (open: boolean) => void;
};

type PopoverProps = IsoDateButtonProps & {
  children: ReactNode;
  text?: string;
  onClear?: () => void;
};

type TimeFieldProps = {
  id: string;
  className?: string;
  disabled?: boolean;
  label: string;
  value?: Date;
  onChange: (value: Date) => void;
};

type PresetButtonProps = {
  disabled?: boolean;
  preset: string;
  onClick?: () => void;
};

export function IsoDatePopover({
  id,
  children,
  className,
  describedBy,
  disabled,
  invalid,
  open,
  panelLabel,
  placeholder,
  readOnly,
  text,
  onClear,
  onOpenChange,
}: PopoverProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          aria-describedby={describedBy}
          aria-disabled={readOnly || undefined}
          aria-invalid={invalid}
          className={cn(
            "w-full justify-start text-left font-normal",
            text === undefined && "text-muted-foreground",
            className,
          )}
          data-field-state={readOnly ? "read-only" : undefined}
          disabled={disabled}
          id={id}
          type="button"
          variant="field"
        >
          <CalendarIcon className="mr-2 size-4 shrink-0" />

          <span className={cn("truncate flex-1", text === undefined && "print:invisible")}>{text ?? placeholder}</span>

          {onClear && !readOnly && !disabled ? <InputClearButton onClear={onClear} /> : null}
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        aria-label={panelLabel ?? placeholder}
        className="w-auto max-h-(--radix-popover-content-available-height) overflow-y-auto p-0"
        onOpenAutoFocus={focusCalendarDay}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

export const IsoDateTimeField = observer(function IsoDateTimeField({
  id,
  className,
  disabled,
  label,
  value,
  onChange,
}: TimeFieldProps) {
  const intlStore = useHydratedIntlStore();

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Label className="gap-0 text-xs font-normal text-muted-foreground" htmlFor={id}>
        {label}
      </Label>

      <TimeInput
        disabled={disabled}
        id={id}
        use12Hour={intlStore.use12Hour}
        value={value ? localTimeValue(value) : ""}
        onChange={(time) => {
          const next = withTimeValue(value ?? new Date(), time);
          if (next) onChange(next);
        }}
      />
    </div>
  );
});

export function IsoDatePresetButton({ disabled, preset, onClick }: PresetButtonProps) {
  const t = useTranslations();

  return (
    <Button disabled={disabled} size="sm" type="button" variant="secondary" onClick={onClick}>
      {t(`Common.datePresets.${preset}`)}
    </Button>
  );
}
