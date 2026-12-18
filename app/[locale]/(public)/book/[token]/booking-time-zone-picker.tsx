"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ChevronsUpDown, Globe } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/core/utils/cn";

export type TimeZoneOption = { value: string; label: string; offset: string };

export function timeZoneLabel(timeZone: string): string {
  return timeZone.replace(/_/gu, " ");
}

function offsetOf(timeZone: string, locale: string, at: Date): string {
  try {
    return (
      new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "shortOffset" })
        .formatToParts(at)
        .find((part) => part.type === "timeZoneName")?.value ?? ""
    );
  } catch {
    return "";
  }
}

const CURRENT_NAMES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Truk": "Pacific/Chuuk",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Enderbury": "Pacific/Kanton",
};

export function currentTimeZoneName(timeZone: string): string {
  return CURRENT_NAMES[timeZone] ?? timeZone;
}

export function timeZoneMatches(value: string, search: string): number {
  const words = search.toLowerCase().replace(/_/gu, " ").split(/\s+/u).filter(Boolean);

  return words.every((word) => value.toLowerCase().replace(/_/gu, " ").includes(word)) ? 1 : 0;
}

export function timeZoneOptions(locale: string, current: string, at = new Date()): TimeZoneOption[] {
  const zones = new Set(["UTC", ...Intl.supportedValuesOf("timeZone").map(currentTimeZoneName), current]);

  return [...zones].map((value) => ({ value, label: timeZoneLabel(value), offset: offsetOf(value, locale, at) }));
}

export function BookingTimeZonePicker({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (timeZone: string) => void;
  className?: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const options = useMemo(() => (open ? timeZoneOptions(locale, value) : []), [open, locale, value]);
  const label = timeZoneLabel(currentTimeZoneName(value));

  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            aria-label={t("PublicBooking.timeZoneChange", { timeZone: label })}
            className="h-11 max-w-full min-w-0 justify-between gap-2 px-3 font-normal @2xl/booking:h-9"
            data-booking-time-zone={value}
            variant="field"
          >
            <span className="truncate">{label}</span>

            <ChevronsUpDown aria-hidden className="size-3.5 opacity-60" />
          </Button>
        </PopoverTrigger>

        <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] p-0">
          <Command filter={timeZoneMatches}>
            <CommandInput
              aria-label={t("PublicBooking.timeZoneSearch")}
              placeholder={t("PublicBooking.timeZoneSearch")}
            />

            <CommandList>
              <CommandEmpty>{t("PublicBooking.timeZoneNone")}</CommandEmpty>

              <CommandGroup>
                {options.map((option) => (
                  <CommandItem
                    key={option.value}
                    data-time-zone={option.value}
                    value={`${option.label} ${option.offset} ${option.value}`}
                    onSelect={() => {
                      onChange(option.value);
                      setOpen(false);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>

                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{option.offset}</span>

                    <Check
                      aria-hidden
                      className={cn(
                        "size-4 shrink-0",
                        option.value === currentTimeZoneName(value) ? "opacity-100" : "opacity-0",
                      )}
                    />
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
