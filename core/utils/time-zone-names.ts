import { DEFAULT_LOCALE } from "@/i18n/locale-registry";

export type TimeZoneOption = { value: string; label: string; offset: string };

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

export function timeZoneLabel(timeZone: string): string {
  return currentTimeZoneName(timeZone).replace(/_/gu, " ");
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

export function sameTimeZone(left: string, right: string): boolean {
  const [one, other] = [left, right].map((timeZone) =>
    currentTimeZoneName(new Intl.DateTimeFormat(DEFAULT_LOCALE, { timeZone }).resolvedOptions().timeZone),
  );
  return one === other;
}

export function timeZonePlace(timeZone: string, locale: string, at: Date): string {
  const label = timeZoneLabel(timeZone);
  const place = label.slice(label.lastIndexOf("/") + 1);
  const offset = offsetOf(timeZone, locale, at);
  return offset && place !== "UTC" ? `${place} (${offset})` : place;
}

export function timeZoneMatches(value: string, search: string): number {
  const words = search.toLowerCase().replace(/_/gu, " ").split(/\s+/u).filter(Boolean);

  return words.every((word) => value.toLowerCase().replace(/_/gu, " ").includes(word)) ? 1 : 0;
}

export function timeZoneOptions(locale: string, current: string, at = new Date()): TimeZoneOption[] {
  const zones = new Set(
    ["UTC", ...Intl.supportedValuesOf("timeZone"), current].map((timeZone) => currentTimeZoneName(timeZone)),
  );

  return [...zones].map((value) => ({ value, label: timeZoneLabel(value), offset: offsetOf(value, locale, at) }));
}
