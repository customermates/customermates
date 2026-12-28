import type { RootStore } from "./root.store";
import type { DateDisplayFormat } from "@/constants/date-format";

import { makeAutoObservable } from "mobx";
import { format, register } from "timeago.js";
import de from "timeago.js/lib/lang/de";
import en from "timeago.js/lib/lang/en_US";
import es from "timeago.js/lib/lang/es";
import fr from "timeago.js/lib/lang/fr";
import it from "timeago.js/lib/lang/it";
import nl from "timeago.js/lib/lang/nl";
import pl from "timeago.js/lib/lang/pl";
import pt from "timeago.js/lib/lang/pt_BR";

import type { AppLocale } from "@/i18n/locale-registry";

import { appLocaleOrDefault, formattingTagFor, isFormattingLocale } from "@/i18n/locale-registry";
import { resolveUserFormattingTag } from "@/i18n/user-locale";
import { fileSizeLabel } from "@/core/utils/format-bytes";
import {
  formatCanonicalDecimal,
  formatLocalizedNumber,
  parseLocalizedNumber,
  parseLocalizedNumberToCanonical,
} from "@/core/utils/localized-number";
import { agentCreditDisplay, formatAllowanceSharePct, type AgentCreditDisplay } from "@/core/commercial/agent-credits";

const TIMEAGO_LOCALES = { de, en, es, fr, it, pt, pl, nl } satisfies Record<AppLocale, Parameters<typeof register>[1]>;

for (const [locale, definition] of Object.entries(TIMEAGO_LOCALES)) register(locale, definition);

const DATE_TIME_FORMATS = {
  numericalLongDate: { year: "numeric", month: "2-digit", day: "2-digit" },
  numericalShortDate: { year: "2-digit", month: "2-digit", day: "2-digit" },
  descriptiveShortDate: { year: "numeric", month: "short", day: "numeric" },
  descriptiveLongDate: { year: "numeric", month: "long", day: "numeric" },
  monthYear: { year: "numeric", month: "long" },
  dayMonth: { month: "short", day: "numeric" },
  numericalLongDateTime: { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" },
  numericalShortDateTime: { year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" },
  descriptiveShortDateTime: { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  descriptiveLongDateTime: { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" },
  time: { hour: "2-digit", minute: "2-digit" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

export class IntlStore {
  constructor(private readonly rootStore: RootStore) {
    makeAutoObservable(this);
  }

  private clientHydrated = false;

  markClientHydrated = (): void => {
    this.clientHydrated = true;
  };

  get rendersZonedValues(): boolean {
    return this.clientHydrated;
  }

  get formattingLocale() {
    const user = this.rootStore.userStore.user;
    const displayLocale = appLocaleOrDefault(this.rootStore.localeStore.locale);

    if (!user) return formattingTagFor(displayLocale);
    if (isFormattingLocale(user.formattingLocale)) return formattingTagFor(user.formattingLocale);
    return resolveUserFormattingTag(user, displayLocale);
  }

  get resolvedFormattingLanguageTag(): string {
    return this.formattingLocale;
  }

  get use12Hour(): boolean {
    const sample = new Intl.DateTimeFormat(this.formattingLocale, { hour: "numeric", minute: "numeric" }).format(
      new Date(2000, 0, 1, 13, 0, 0),
    );
    return /AM|PM|am|pm/.test(sample);
  }

  get dateFormatMap(): Record<DateDisplayFormat, (date: Date) => string> {
    return {
      numericalLong: (date) => this.formatNumericalLongDate(date),
      numericalShort: (date) => this.formatNumericalShortDate(date),
      descriptiveShort: (date) => this.formatDescriptiveShortDate(date),
      descriptiveLong: (date) => this.formatDescriptiveLongDate(date),
      relative: (date) => this.formatRelativeTime(date),
    };
  }

  get dateTimeFormatMap(): Record<DateDisplayFormat, (date: Date) => string> {
    return {
      numericalLong: (date) => this.formatNumericalLongDateTime(date),
      numericalShort: (date) => this.formatNumericalShortDateTime(date),
      descriptiveShort: (date) => this.formatDescriptiveShortDateTime(date),
      descriptiveLong: (date) => this.formatDescriptiveLongDateTime(date),
      relative: (date) => this.formatRelativeTime(date),
    };
  }

  formatNumber(value: number | undefined, options?: { useGrouping?: boolean; maximumFractionDigits?: number }): string {
    return formatLocalizedNumber(value, this.formattingLocale, {
      style: "decimal",
      minimumFractionDigits: 0,
      maximumFractionDigits: options?.maximumFractionDigits ?? 2,
      useGrouping: options?.useGrouping ?? true,
    });
  }

  formatFileSize(bytes: number): string {
    return fileSizeLabel(bytes, appLocaleOrDefault(this.rootStore.localeStore.locale), (value, options) =>
      this.formatNumber(value, options),
    );
  }

  formatList(items: readonly string[]): string {
    return new Intl.ListFormat(appLocaleOrDefault(this.rootStore.localeStore.locale), {
      style: "long",
      type: "conjunction",
    }).format(items);
  }

  formatAgentCredits(credits: number): AgentCreditDisplay {
    const localeStore = this.rootStore.localeStore;
    return agentCreditDisplay(
      credits,
      this.formattingLocale,
      localeStore.translation
        ? (amount) => localeStore.getTranslation("Common.creditsBelowMinimum", { amount })
        : undefined,
    );
  }

  formatAllowanceShare(pct: number): string {
    return formatAllowanceSharePct(pct, this.formattingLocale);
  }

  formatNumberForEditing(value: number | undefined, locale = this.formattingLocale): string {
    return formatLocalizedNumber(value, locale, { maximumFractionDigits: 20, useGrouping: false });
  }

  parseNumber(value: string, locale = this.formattingLocale): number | undefined {
    return parseLocalizedNumber(value, locale);
  }

  parseNumberToCanonical(value: string, locale = this.formattingLocale): string | undefined {
    return parseLocalizedNumberToCanonical(value, locale);
  }

  formatDecimal(value: string, locale = this.formattingLocale): string {
    return formatCanonicalDecimal(value, locale);
  }

  formatDecimalForEditing(value: string, locale = this.formattingLocale): string {
    return formatCanonicalDecimal(value, locale, { useGrouping: false });
  }

  get collator(): Intl.Collator {
    return new Intl.Collator(this.formattingLocale);
  }

  private formatZoned(date: Date | undefined, options: Intl.DateTimeFormatOptions, timeZone?: string): string {
    if (date === undefined) return "";
    if (!this.clientHydrated) return "";

    return new Intl.DateTimeFormat(this.formattingLocale, timeZone ? { ...options, timeZone } : options).format(date);
  }

  formatDateRange(start: Date, end: Date): string {
    return this.formatZonedRange(start, end, DATE_TIME_FORMATS.descriptiveShortDate, "UTC");
  }

  formatDateTimeRange(start: Date, end: Date): string {
    return this.formatZonedRange(start, end, DATE_TIME_FORMATS.descriptiveShortDateTime);
  }

  private formatZonedRange(start: Date, end: Date, options: Intl.DateTimeFormatOptions, timeZone?: string): string {
    if (!this.clientHydrated) return "";

    return new Intl.DateTimeFormat(this.formattingLocale, { ...options, timeZone }).formatRange(start, end);
  }

  formatNumericalLongDate(date: Date | undefined): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.numericalLongDate);
  }

  formatNumericalShortDate(date: Date | undefined): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.numericalShortDate);
  }

  formatDescriptiveShortDate(date: Date | undefined, options?: { timeZone?: string }): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.descriptiveShortDate, options?.timeZone);
  }

  formatMonthYear(date: Date | undefined, options?: { timeZone?: string }): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.monthYear, options?.timeZone);
  }

  formatDayMonth(date: Date | undefined, options?: { timeZone?: string }): string {
    if (date === undefined) return "";

    return new Intl.DateTimeFormat(this.formattingLocale, { ...DATE_TIME_FORMATS.dayMonth, ...options }).format(date);
  }

  formatDescriptiveLongDate(date: Date | undefined, options?: { timeZone?: string }): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.descriptiveLongDate, options?.timeZone);
  }

  formatNumericalLongDateTime(date: Date | undefined): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.numericalLongDateTime);
  }

  formatNumericalShortDateTime(date: Date | undefined): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.numericalShortDateTime);
  }

  formatDescriptiveShortDateTime(date: Date | undefined, options?: { timeZone?: string }): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.descriptiveShortDateTime, options?.timeZone);
  }

  formatDescriptiveLongDateTime(date: Date | undefined): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.descriptiveLongDateTime);
  }

  formatTime(date: Date | undefined, options?: { timeZone?: string }): string {
    return this.formatZoned(date, DATE_TIME_FORMATS.time, options?.timeZone);
  }

  formatClockTime(date: Date, timeZone: string): string {
    return new Intl.DateTimeFormat(this.formattingLocale, {
      hour: "numeric" as const,
      minute: "2-digit" as const,
      timeZone,
    }).format(date);
  }

  formatRelativeTime(date: Date | undefined): string {
    if (date === undefined) return "";
    if (!this.clientHydrated) return "";

    return format(date, this.rootStore.localeStore.locale);
  }
}
