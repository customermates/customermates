"use client";

import type { DateDisplayFormat } from "@/constants/date-format";
import type { IsoDateButtonProps } from "./iso-date-parts";

import { useEffect, useState } from "react";
import { startOfMonth, startOfToday } from "date-fns";
import { observer } from "mobx-react-lite";

import { Calendar } from "@/components/ui/calendar";
import { Separator } from "@/components/ui/separator";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";

import { IsoDatePopover, IsoDatePresetButton, IsoDateTimeField } from "./iso-date-parts";
import { DATE_PRESETS, toLocalIso, withTimeOf } from "./iso-date-values";

type Props = IsoDateButtonProps & {
  clearable?: boolean;
  dateOnly?: boolean;
  displayFormat?: DateDisplayFormat;
  inline?: boolean;
  min?: Date;
  selected?: Date;
  timeLabel: string;
  onChange: (value: string | undefined) => void;
  onPicked?: () => void;
};

export const IsoDatePicker = observer(function IsoDatePicker({
  clearable = true,
  dateOnly = true,
  displayFormat = "descriptiveLong",
  inline = false,
  min,
  selected,
  timeLabel,
  onChange,
  onPicked,
  ...button
}: Props) {
  const intlStore = useHydratedIntlStore();
  const [month, setMonth] = useState(() => startOfMonth(selected ?? new Date()));

  const { disabled, id, readOnly } = button;
  const formatter = dateOnly ? intlStore.dateFormatMap[displayFormat] : intlStore.dateTimeFormatMap[displayFormat];

  useEffect(() => {
    if (selected) setMonth(startOfMonth(selected));
  }, [selected?.getTime()]);

  function commit(date: Date | undefined) {
    if (readOnly || disabled) return;
    onChange(date && toLocalIso(date, dateOnly));
    if (date) setMonth(startOfMonth(date));
  }

  function pick(day: Date) {
    commit(!dateOnly && selected ? withTimeOf(day, selected) : day);
    if (dateOnly) onPicked?.();
  }

  const panel = (
    <>
      <Calendar
        className="mx-auto"
        disabled={disabled || (min ? { before: min } : false)}
        mode="single"
        month={month}
        selected={selected}
        onMonthChange={setMonth}
        onSelect={readOnly ? undefined : (day) => (day ? pick(day) : commit(undefined))}
      />

      {!dateOnly && (
        <>
          <Separator />

          <IsoDateTimeField
            className="p-3"
            disabled={disabled}
            id={`${id}-time`}
            label={timeLabel}
            value={selected}
            onChange={commit}
          />
        </>
      )}

      <Separator />

      <div className="grid grid-cols-2 gap-2 p-3">
        {DATE_PRESETS.map(({ key, compute }) => (
          <IsoDatePresetButton
            key={key}
            disabled={disabled || (min && compute(startOfToday()).getTime() < min.getTime())}
            preset={key}
            onClick={readOnly ? undefined : () => pick(compute(startOfToday()))}
          />
        ))}
      </div>
    </>
  );

  if (inline) return panel;

  return (
    <IsoDatePopover
      {...button}
      text={selected && formatter(selected)}
      onClear={selected && clearable ? () => commit(undefined) : undefined}
    >
      {panel}
    </IsoDatePopover>
  );
});
