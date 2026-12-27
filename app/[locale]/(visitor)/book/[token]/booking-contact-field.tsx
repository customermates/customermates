"use client";

import type { ComponentProps } from "react";

import { fieldDescribedBy } from "@/components/forms/field-ids";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { BOOKING_TOUCH_TARGET } from "./booking-touch-target";

type Props = Omit<ComponentProps<typeof Input>, "id"> & {
  id: string;
  label: string;
  error?: string;
};

export function BookingContactField({ id, label, error, ...props }: Props) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}

        <span className="text-destructive"> *</span>
      </Label>

      <Input
        required
        aria-describedby={fieldDescribedBy(id, error)}
        aria-invalid={Boolean(error)}
        className={BOOKING_TOUCH_TARGET}
        id={id}
        {...props}
      />

      <FormFieldNotes domId={id} error={error} />
    </div>
  );
}
