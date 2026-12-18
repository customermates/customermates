"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";

import { FormIsoDatePicker } from "@/components/forms/form-iso-date-picker";
import { Checkbox } from "@/components/ui/checkbox";
import { IconButton } from "@/components/ui/icon-button";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";

function closePicker() {
  return undefined;
}

function calendarDay(date: string): Date {
  const [year, month, day] = date.split("-").map(Number);

  return new Date(year, month - 1, day);
}

export const BookingAvailabilityFields = observer(function BookingAvailabilityFields() {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const dateLabel = (date: string) => intlStore.formatDescriptiveShortDate(calendarDay(date));
  const store = useRootStore().bookingLinkModalStore;
  const { form } = store;
  const locked = store.isReadOnly;
  const groups = store.conflictCalendarGroups;
  const datesInvalid = Boolean(form.bookableFrom && form.bookableUntil && form.bookableFrom > form.bookableUntil);

  return (
    <div className="flex flex-col gap-4" data-booking-availability="">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormIsoDatePicker
          dateOnly
          displayFormat="descriptiveShort"
          id="bookableFrom"
          inputId="booking-bookable-from"
          label={t("Booking.availability.from")}
          onPicked={closePicker}
        />

        <FormIsoDatePicker
          dateOnly
          displayFormat="descriptiveShort"
          id="bookableUntil"
          inputId="booking-bookable-until"
          label={t("Booking.availability.until")}
          min={form.bookableFrom || undefined}
          onPicked={closePicker}
        />
      </div>

      {datesInvalid ? (
        <p className="-mt-2 text-xs text-destructive" id="booking-bookable-error" role="alert">
          {t("Common.errors.bookingDatesInvalid")}
        </p>
      ) : (
        <p className="-mt-2 text-xs text-subdued">{t("Booking.availability.fromUntilHint")}</p>
      )}

      <div className="flex flex-col gap-2" data-booking-blocked-dates="">
        <FormIsoDatePicker
          dateOnly
          clearable={false}
          containerClassName="w-full sm:w-64"
          displayFormat="descriptiveShort"
          id="blockedDatePicker"
          inputId="booking-blocked-date"
          label={t("Booking.availability.blocked")}
          placeholder={t("Booking.availability.blockedAdd")}
          value=""
          onPicked={closePicker}
          onValueChange={(value) => {
            if (value) store.addBlockedDate(value);
          }}
        />

        {form.blockedDates.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {form.blockedDates.map((date) => (
              <li
                key={date}
                className="flex items-center gap-1 rounded-md border bg-muted/40 py-0.5 pr-0.5 pl-2 text-sm"
                data-blocked-date={date}
              >
                <time dateTime={date}>{dateLabel(date)}</time>

                <IconButton
                  disabled={locked}
                  icon={X}
                  label={t("Booking.availability.blockedRemove", { date: dateLabel(date) })}
                  onClick={() => store.removeBlockedDate(date)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-subdued">{t("Booking.availability.blockedHint")}</p>
        )}
      </div>

      {groups.length ? (
        <fieldset className="flex flex-col gap-2" data-booking-conflict-calendars="">
          <legend className="text-sm">{t("Booking.availability.calendars")}</legend>

          <p className="text-xs text-subdued">{t("Booking.availability.calendarsHint")}</p>

          {groups.map((group) => (
            <div key={group.hostUserId} className="flex flex-col gap-1.5">
              {groups.length > 1 ? (
                <p className="pt-1 text-xs font-medium text-muted-foreground">{group.hostName}</p>
              ) : null}

              {group.calendars.map((calendar) => {
                const id = `booking-conflict-${calendar.id}`;

                return (
                  <label key={calendar.id} className="flex min-h-8 items-center gap-2 text-sm" htmlFor={id}>
                    <Checkbox
                      checked={!form.excludedCalendarIds.includes(calendar.id)}
                      data-conflict-calendar={calendar.id}
                      disabled={locked}
                      id={id}
                      onCheckedChange={(checked) => store.toggleConflictCalendar(calendar.id, checked === true)}
                    />

                    <span className="min-w-0 truncate">
                      {calendar.name}

                      {calendar.accountLabel ? (
                        <span className="text-muted-foreground"> ({calendar.accountLabel})</span>
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
});
