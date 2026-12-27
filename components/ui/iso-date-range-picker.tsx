"use client";

import type { DateDisplayFormat } from "@/constants/date-format";
import type { DateRange } from "react-day-picker";
import type { IsoDateButtonProps } from "./iso-date-parts";
import type { RangePresetKey } from "./iso-date-values";

import { useEffect, useState } from "react";
import { startOfMonth } from "date-fns";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Calendar } from "@/components/ui/calendar";
import { Separator } from "@/components/ui/separator";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { useIsWiderThan } from "@/hooks/use-media-query";

import { IsoDatePopover, IsoDatePresetButton, IsoDateTimeField } from "./iso-date-parts";
import { RANGE_PRESET_KEYS, rangeForPreset, toLocalIso, withTimeOf } from "./iso-date-values";

type Props = IsoDateButtonProps & {
  dateOnly?: boolean;
  displayFormat?: DateDisplayFormat;
  from?: Date;
  inline?: boolean;
  timesNeedRange?: boolean;
  to?: Date;
  onChange: (value: [from: string, to: string] | undefined) => void;
  onPicked?: () => void;
};

export const IsoDateRangePicker = observer(function IsoDateRangePicker({
  dateOnly = true,
  displayFormat = "descriptiveLong",
  from,
  inline = false,
  timesNeedRange = false,
  to,
  onChange,
  onPicked,
  ...button
}: Props) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const isWide = useIsWiderThan("sm");
  const [month, setMonth] = useState(() => startOfMonth(from ?? new Date()));

  const { disabled, id, readOnly } = button;
  const formatter = dateOnly ? intlStore.dateFormatMap[displayFormat] : intlStore.dateTimeFormatMap[displayFormat];
  const range = from && to ? { from, to } : undefined;

  useEffect(() => {
    if (from) setMonth(startOfMonth(from));
  }, [from?.getTime()]);

  function commit(next: { from: Date; to: Date } | undefined) {
    if (readOnly || disabled) return;
    onChange(next && [toLocalIso(next.from, dateOnly), toLocalIso(next.to, dateOnly)]);
    if (next) setMonth(startOfMonth(next.from));
  }

  function pick(first: Date, last: Date) {
    if (dateOnly) {
      commit({ from: first, to: last });
      return;
    }
    const start = from ? withTimeOf(first, from) : first;
    const end = to ? withTimeOf(last, to) : last;
    commit(start <= end ? { from: start, to: end } : { from: end, to: start });
  }

  function handleSelect(next: DateRange | undefined) {
    if (!next?.from) {
      commit(undefined);
      return;
    }
    if (!next.to) return;

    pick(next.from, next.to);
    if (dateOnly && next.from.getTime() !== next.to.getTime()) onPicked?.();
  }

  function handlePreset(key: RangePresetKey) {
    const preset = rangeForPreset(key);
    pick(preset.from, preset.to);
    if (dateOnly) onPicked?.();
  }

  const panel = (
    <>
      <Calendar
        className="mx-auto"
        disabled={disabled}
        mode="range"
        month={month}
        numberOfMonths={isWide ? 2 : 1}
        selected={from && { from, to }}
        onMonthChange={setMonth}
        onSelect={readOnly ? undefined : handleSelect}
      />

      {!dateOnly && (range || !timesNeedRange) && (
        <>
          <Separator />

          <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
            <IsoDateTimeField
              disabled={disabled || !range}
              id={`${id}-time-from`}
              label={t("Common.datePresets.startTime")}
              value={from}
              onChange={(start) => range && commit({ from: start, to: start > range.to ? start : range.to })}
            />

            <IsoDateTimeField
              disabled={disabled || !range}
              id={`${id}-time-to`}
              label={t("Common.datePresets.endTime")}
              value={to}
              onChange={(end) => range && commit({ from: end < range.from ? end : range.from, to: end })}
            />
          </div>
        </>
      )}

      <Separator />

      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
        {RANGE_PRESET_KEYS.map((key) => (
          <IsoDatePresetButton
            key={key}
            disabled={disabled}
            preset={key}
            onClick={readOnly ? undefined : () => handlePreset(key)}
          />
        ))}
      </div>
    </>
  );

  if (inline) return panel;

  return (
    <IsoDatePopover
      {...button}
      text={range && `${formatter(range.from)} – ${formatter(range.to)}`}
      onClear={range && (() => commit(undefined))}
    >
      {panel}
    </IsoDatePopover>
  );
});
