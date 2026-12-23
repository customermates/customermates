"use client";

import type { WorkingWeekday } from "@/ee/calendar/working-hours";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { fieldDescribedBy } from "@/components/forms/field-ids";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { useFormFieldErrors } from "@/components/forms/use-form-field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useRootStore } from "@/core/stores/root-store.provider";

type Props = {
  day: WorkingWeekday;
  label: string;
};

export const BookingDayHours = observer(({ day, label }: Props) => {
  const t = useTranslations();
  const store = useRootStore().bookingLinkModalStore;
  const id = `workingHours.${day}`;
  const hours = store.form.workingHours[day].at(0);
  const start = useFormFieldErrors(`${id}[0].start`);
  const end = useFormFieldErrors(`${id}[0].end`);
  const message = [...new Set([start.message, end.message])].filter(Boolean).join(" ");
  const describedBy = fieldDescribedBy(id, message);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Switch
          aria-label={label}
          checked={Boolean(hours)}
          disabled={store.isReadOnly}
          id={`booking-day-${day}`}
          onCheckedChange={(open) => store.setDay(day, { open })}
        />

        <span className="w-24 text-sm">{label}</span>

        {hours ? (
          <>
            <Input
              aria-describedby={describedBy}
              aria-invalid={start.hasError}
              aria-label={t("Booking.fields.from")}
              className="w-28"
              readOnly={store.isReadOnly}
              type="time"
              value={hours.start}
              onChange={(event) => store.setDay(day, { start: event.target.value })}
            />

            <span aria-hidden>-</span>

            <Input
              aria-describedby={describedBy}
              aria-invalid={end.hasError}
              aria-label={t("Booking.fields.to")}
              className="w-28"
              readOnly={store.isReadOnly}
              type="time"
              value={hours.end}
              onChange={(event) => store.setDay(day, { end: event.target.value })}
            />
          </>
        ) : (
          <span className="text-sm text-muted-foreground">{t("Booking.closed")}</span>
        )}
      </div>

      <FormFieldNotes domId={id} error={message} />
    </div>
  );
});
