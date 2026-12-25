import { DEFAULT_LOCALE } from "@/i18n/locale-registry";

export type TimeZoneName = { value: string; label: string };
export type TimeZoneOption = TimeZoneName & { offset: string };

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

export function isIanaTimeZone(timeZone: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(timeZone)) return false;
  try {
    return Boolean(new Intl.DateTimeFormat(DEFAULT_LOCALE, { timeZone }).resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

export function knownBrowserTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && isIanaTimeZone(zone) ? zone : undefined;
  } catch {
    return undefined;
  }
}

export function browserTimeZone(): string {
  return knownBrowserTimeZone() ?? "UTC";
}

export function currentTimeZoneName(timeZone: string): string {
  return CURRENT_NAMES[timeZone] ?? timeZone;
}

export function timeZoneLabel(timeZone: string): string {
  return currentTimeZoneName(timeZone).replace(/_/gu, " ");
}

export function timeZoneMatches(value: string, search: string): number {
  const words = search.toLowerCase().replace(/_/gu, " ").split(/\s+/u).filter(Boolean);

  return words.every((word) => value.toLowerCase().replace(/_/gu, " ").includes(word)) ? 1 : 0;
}

export function timeZoneNames(current: string): TimeZoneName[] {
  const zones = new Set(
    ["UTC", ...Intl.supportedValuesOf("timeZone"), current].filter(Boolean).map(currentTimeZoneName),
  );

  return [...zones].map((value) => ({ value, label: timeZoneLabel(value) }));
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

export function timeZoneOptions(locale: string, current: string, at = new Date()): TimeZoneOption[] {
  return timeZoneNames(current).map((zone) => ({ ...zone, offset: offsetOf(zone.value, locale, at) }));
}
