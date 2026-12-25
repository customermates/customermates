"use client";

import type { WorkingWeekday } from "@/ee/calendar/working-hours";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { fieldDescribedBy } from "@/components/forms/field-ids";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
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
  const rows = store.form.workingHours[day].map((hours, index) => ({
    ...hours,
    startErrors: store.getError(`${id}[${index}].start`) ?? [],
    endErrors: store.getError(`${id}[${index}].end`) ?? [],
  }));
  const rowErrors = rows.flatMap((row) => [...row.startErrors, ...row.endErrors]);
  const message = [...new Set([...(store.getError(id) ?? []), ...rowErrors])].join(" ");
  const describedBy = fieldDescribedBy(id, message);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <Switch
          aria-label={label}
          checked={rows.length > 0}
          disabled={store.isReadOnly}
          id={`booking-day-${day}`}
          onCheckedChange={(open) => store.setDay(day, open)}
        />

        <span className="w-24 text-sm">{label}</span>

        {rows.length > 0 ? (
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5">
            {rows.map((row, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  aria-describedby={describedBy}
                  aria-invalid={row.startErrors.length > 0}
                  aria-label={t("Booking.fields.from")}
                  readOnly={store.isReadOnly}
                  type="time"
                  value={row.start}
                  onChange={(event) => store.setHours(day, index, { start: event.target.value })}
                />

                <span aria-hidden>-</span>

                <Input
                  aria-describedby={describedBy}
                  aria-invalid={row.endErrors.length > 0}
                  aria-label={t("Booking.fields.to")}
                  readOnly={store.isReadOnly}
                  type="time"
                  value={row.end}
                  onChange={(event) => store.setHours(day, index, { end: event.target.value })}
                />
              </div>
            ))}
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">{t("Booking.closed")}</span>
        )}
      </div>

      <FormFieldNotes domId={id} error={message} />
    </div>
  );
});
