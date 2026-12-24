"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { XIcon } from "lucide-react";

import { AppChip } from "@/components/chip/app-chip";
import { FormIsoDatePicker } from "@/components/forms/form-iso-date-picker";
import { parseLocalDay } from "@/components/forms/iso-date-values";
import { Checkbox } from "@/components/ui/checkbox";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";

export const BookingAvailabilityFields = observer(function BookingAvailabilityFields() {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const dateLabel = (date: string) => {
    const day = parseLocalDay(date);
    return day ? intlStore.formatDescriptiveShortDate(day) : date;
  };
  const store = useRootStore().bookingLinkModalStore;
  const { form } = store;
  const locked = store.isReadOnly;
  const groups = store.conflictCalendarGroups;

  return (
    <div className="flex flex-col gap-4" data-booking-availability="">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormIsoDatePicker
          closeOnPick
          dateOnly
          description={t("Booking.availability.fromUntilHint")}
          displayFormat="descriptiveShort"
          id="bookableFrom"
          inputId="booking-bookable-from"
          label={t("Booking.availability.from")}
        />

        <FormIsoDatePicker
          closeOnPick
          dateOnly
          displayFormat="descriptiveShort"
          id="bookableUntil"
          inputId="booking-bookable-until"
          label={t("Booking.availability.until")}
          min={form.bookableFrom || undefined}
        />
      </div>

      <div className="flex flex-col gap-2" data-booking-blocked-dates="">
        <FormIsoDatePicker
          closeOnPick
          dateOnly
          clearable={false}
          containerClassName="w-full sm:w-64"
          description={form.blockedDates.length ? undefined : t("Booking.availability.blockedHint")}
          displayFormat="descriptiveShort"
          id="blockedDatePicker"
          inputId="booking-blocked-date"
          label={t("Booking.availability.blocked")}
          placeholder={t("Booking.availability.blockedAdd")}
          value=""
          onValueChange={(value) => {
            if (value) store.addBlockedDate(value);
          }}
        />

        {form.blockedDates.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {form.blockedDates.map((date) => (
              <li key={date} data-blocked-date={date}>
                <AppChip
                  endContent={
                    locked ? undefined : (
                      <button
                        aria-label={t("Booking.availability.blockedRemove", { date: dateLabel(date) })}
                        className="text-muted-foreground transition-[color,background-color,transform] hover:bg-muted hover:text-foreground active:scale-[0.97] motion-reduce:transition-none"
                        type="button"
                        onClick={() => store.removeBlockedDate(date)}
                      >
                        <XIcon className="size-3" />
                      </button>
                    )
                  }
                  variant="secondary"
                >
                  <time dateTime={date}>{dateLabel(date)}</time>
                </AppChip>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {groups.length ? (
        <fieldset className="flex min-w-0 flex-col gap-2" data-booking-conflict-calendars="">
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
                  <label key={calendar.id} className="flex items-start gap-2 py-1.5 text-sm" htmlFor={id}>
                    <Checkbox
                      checked={!form.excludedCalendarIds.includes(calendar.id)}
                      className="mt-0.5"
                      data-conflict-calendar={calendar.id}
                      disabled={locked}
                      id={id}
                      onCheckedChange={(checked) => store.toggleConflictCalendar(calendar.id, checked === true)}
                    />

                    <span className="min-w-0 wrap-anywhere">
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
