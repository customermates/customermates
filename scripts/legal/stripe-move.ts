import type { SubscriptionMoveRoute } from "@/constants/legal-documents";

import { z } from "zod";

import { BACKUP_PROVIDER_NOTICE_DAYS } from "@/constants/legal-documents";
import { DAY_MS } from "@/core/utils/date";
import { LOCALE_REGISTRY, type ContentLocale } from "@/i18n/locale-registry";

import texts from "./stripe-move-texts.json";

export const MOVE_DOCUMENTS = ["terms", "privacy", "subprocessors"] as const;
export type MoveDocument = (typeof MOVE_DOCUMENTS)[number];
export type MoveDocuments = Record<MoveDocument, string>;
export type MoveDates = { publication: string; backupStart: string };

export const PREPARED_FROM: Record<MoveDocument, string> = {
  terms: "2026-09-01",
  privacy: "2026-12-16",
  subprocessors: "2026-11-01",
};

export const DATE_PLACEHOLDER = "YYYY-MM-DD";

const PLACEHOLDER_DATES: MoveDates = { publication: DATE_PLACEHOLDER, backupStart: DATE_PLACEHOLDER };
const STRIPE_NAME_MANAGED = "**Stripe / Sold through Link, LLC**";
const LEMON_SQUEEZY_SUFFIX = " (Lemon Squeezy)";
const LONG_DATE_TAG: Partial<Record<ContentLocale, string>> = { en: "en-GB" };
const FIRST_OF_MONTH: Partial<Record<ContentLocale, string>> = { fr: "1er" };

const PAYMENT_SERVICE_HEADING: Record<ContentLocale, RegExp> = {
  de: /^### Zahlungsdienste /,
  en: /^### Payment Services /,
  es: /^### Servicios de pago /,
  fr: /^### Services de paiement /,
  it: /^### Servizi di pagamento /,
  nl: /^### Betalingsdiensten /,
  pl: /^### Usługi płatnicze /,
  pt: /^### Serviços de pagamento /,
};

type Section = { heading: string; blocks: string[] };

function replaceOnce(document: string, find: string, value: string): string {
  const parts = document.split(find);
  if (parts.length !== 2) throw new Error(`Expected one place with ${find}, found ${parts.length - 1}`);
  return parts.join(value);
}

function replaceEach(document: string, replacements: string[][]): string {
  return replacements.reduce((content, [find, value]) => replaceOnce(content, find, value), document);
}

function editSection(document: string, heading: RegExp, edit: (section: Section) => Section): string {
  const blocks = document.split("\n\n");
  const starts = blocks.flatMap((block, index) => (heading.test(block) ? [index] : []));
  if (starts.length !== 1) throw new Error(`Expected one section ${heading}, found ${starts.length}`);

  const start = starts[0] + 1;
  const length = blocks.slice(start).findIndex((block) => /^#{2,3} /.test(block));
  const end = length < 0 ? blocks.length : start + length;
  const edited = edit({ heading: blocks[start - 1], blocks: blocks.slice(start, end) });
  return [...blocks.slice(0, start - 1), edited.heading, ...edited.blocks, ...blocks.slice(end)].join("\n\n");
}

function firstSentence(paragraph: string): string {
  return paragraph.slice(0, paragraph.indexOf(". ") + 1);
}

function editRow(document: string, name: string, edit: (cells: string[]) => string[][]): string {
  const lines = document.split("\n");
  const rows = lines.flatMap((line, index) => (line.startsWith("| **") && line.includes(name) ? [index] : []));
  if (rows.length !== 1) throw new Error(`Expected one table row with ${name}, found ${rows.length}`);

  const cells = lines[rows[0]].slice(2, -2).split(" | ");
  lines.splice(rows[0], 1, ...edit(cells).map((row) => `| ${row.join(" | ")} |`));
  return lines.join("\n");
}

function longDate(locale: ContentLocale, date: string): string {
  if (date === DATE_PLACEHOLDER) return date;
  const tag = LONG_DATE_TAG[locale] ?? LOCALE_REGISTRY[locale].formattingTag;
  const text = new Intl.DateTimeFormat(tag, { dateStyle: "long", timeZone: "UTC" }).format(new Date(date));
  return text.replace(/^1(?= )/, FIRST_OF_MONTH[locale] ?? "1");
}

function likeLastDate(line: string, locale: ContentLocale, date: string): string {
  if (/\d{4}-\d{2}-\d{2}_$/.test(line)) return date;
  const separator = /\d{2}([./])\d{2}\1\d{4}_$/.exec(line)?.[1];
  return separator ? date.split("-").reverse().join(separator) : longDate(locale, date);
}

function withChangeNotes(document: string, locale: ContentLocale, date: string): string {
  const lines = document.split("\n");
  const notes = lines.flatMap((line, index) => (/^_.*;.*\d_$/.test(line) ? [index] : []));
  if (notes.length !== 2) throw new Error(`Expected two lines with change notes, found ${notes.length}`);

  const [first, last] = notes.map((index) => {
    const day = likeLastDate(lines[index], locale, date);
    return { index, day, line: `${lines[index].slice(0, -1)}${texts[locale].changeNote.replace("{date}", day)}_` };
  });
  const updated = /^(_[^:;]*:\s)[^;]*?(?=\s?;)/;
  if (!updated.test(last.line)) throw new Error("The last line does not begin with the date of the document");

  lines[first.index] = first.line;
  lines[last.index] = last.line.replace(updated, (_match, before: string) => `${before}${last.day}`);
  return lines.join("\n");
}

function withVersion(document: string, date: string): string {
  const [year, month, day] = date.split("-");
  const header = /^(_[^\n]*?)\d{4}-\d{2}-\d{2}/m;
  if (!header.test(document)) throw new Error("The document has no version header");
  return document
    .replace(header, (_match, before: string) => `${before}${date}`)
    .replace(/^(_[^\n;]*?)\d{2}\.\d{2}\.\d{4}_$/m, (_match, before: string) => `${before}${day}.${month}.${year}_`);
}

function preparedTerms(locale: ContentLocale, route: SubscriptionMoveRoute, current: string): string {
  const text = texts[locale];
  const managed = route === "managed";

  const prices = editSection(current, /^## 4\. /, ({ heading, blocks: [price, billing, invoice, , ...rest] }) => ({
    heading,
    blocks: [
      price,
      `${firstSentence(billing)} ${managed ? text.contractManaged : text.contractPlain}`,
      invoice,
      ...rest,
      text.untilTransfer,
    ],
  }));
  const payments = editSection(prices, /^## 11\. /, () => ({
    heading: `## 11. ${text.paymentsHeading}`,
    blocks: [text.paymentsReference],
  }));
  const terms = replaceEach(payments, managed ? text.termsManaged : text.termsPlain);
  if (!managed) return terms;

  return editSection(terms, /^## 4a\. /, ({ heading, blocks: [refunds, billedPeriods, ...rest] }) => ({
    heading,
    blocks: [refunds, `${billedPeriods} ${text.refundManaged}`, ...rest],
  }));
}

function preparedPrivacy(locale: ContentLocale, route: SubscriptionMoveRoute, current: string): string {
  const text = texts[locale];
  const managed = route === "managed";

  const formerName = /Sold through Link, LLC \([^)]*\)/g;
  if (current.match(formerName)?.length !== 1) throw new Error("Expected one payment paragraph in section 3");
  const provider = current.replace(formerName, managed ? "Sold through Link, LLC" : "Stripe");

  const affiliate = replaceEach(provider, [text.affiliateProvider]);
  return editSection(
    affiliate,
    PAYMENT_SERVICE_HEADING[locale],
    ({ heading, blocks: [, , , legalBasis, legalBases] }) => ({
      heading: replaceOnce(heading, LEMON_SQUEEZY_SUFFIX, ""),
      blocks: managed
        ? [text.privacyManaged, legalBasis, legalBases, text.privacyManagedTransfer, text.untilTransfer]
        : [text.privacyPlain, text.untilTransfer],
    }),
  );
}

function preparedSubprocessors(
  locale: ContentLocale,
  route: SubscriptionMoveRoute,
  current: string,
  dates: MoveDates,
): string {
  const text = texts[locale];
  const managed = route === "managed";

  const withStripe = editRow(current, "**Lemon Squeezy**", ([name, role, location]) => [
    [
      name,
      `${text.lemonSqueezyRole}${role.slice(firstSentence(role).length)}`,
      replaceEach(location, [text.lemonSqueezyPolicy]),
    ],
    [
      managed ? STRIPE_NAME_MANAGED : text.stripeNamePlain,
      text.stripeRole,
      managed ? text.stripeLocationManaged : text.stripeLocationPlain,
    ],
  ]);
  const withBackups = editRow(withStripe, "(Neon)", (database) => [
    database,
    [
      text.backupProvider,
      text.backupPurpose.replace("{date}", longDate(locale, dates.backupStart)),
      `${text.backupLocation}. ${text.backupTransfer}`,
    ],
  ]);
  const summaryDate = longDate(locale, PREPARED_FROM.subprocessors);
  const withSummary = withBackups.replace(/^description: .*$/m, (summary) =>
    summary.replace(summaryDate, longDate(locale, dates.publication)),
  );
  return withChangeNotes(withSummary, locale, dates.publication);
}

export function preparedDocuments(
  locale: ContentLocale,
  route: SubscriptionMoveRoute,
  current: MoveDocuments,
  dates: MoveDates = PLACEHOLDER_DATES,
): MoveDocuments {
  return {
    terms: withVersion(preparedTerms(locale, route, current.terms), dates.publication),
    privacy: withVersion(preparedPrivacy(locale, route, current.privacy), dates.publication),
    subprocessors: withVersion(preparedSubprocessors(locale, route, current.subprocessors, dates), dates.publication),
  };
}

export function preparedConstants(source: string, route: SubscriptionMoveRoute, date: string): string {
  const versions = MOVE_DOCUMENTS.reduce(
    (content, document) => replaceOnce(content, `${document}: "${PREPARED_FROM[document]}"`, `${document}: "${date}"`),
    source,
  );
  const moved = replaceOnce(
    versions,
    "SUBSCRIPTION_MOVE: SubscriptionMove | null = null;",
    `SUBSCRIPTION_MOVE: SubscriptionMove | null = { route: "${route}", termsVersion: "${date}" };`,
  );
  return replaceOnce(
    moved,
    "BACKUP_PROVIDER_NOTICE_VERSION: string | null = null;",
    `BACKUP_PROVIDER_NOTICE_VERSION: string | null = "${date}";`,
  );
}

function isDay(date: string | undefined): date is string {
  return z.iso.date().safeParse(date).success;
}

export function publicationRefusal({ publication, backupStart }: Partial<MoveDates>): string | null {
  if (!isDay(publication)) return "Give the day of publication with --date YYYY-MM-DD.";
  const latest = Object.values(PREPARED_FROM).reduce((a, b) => (a > b ? a : b));
  if (publication <= latest) return `The day of publication must be later than ${latest}.`;
  if (!isDay(backupStart)) return "Give the first day of the backups with --backup-start YYYY-MM-DD.";
  if (Date.parse(backupStart) - Date.parse(publication) <= BACKUP_PROVIDER_NOTICE_DAYS * DAY_MS)
    return `The backups must start more than ${BACKUP_PROVIDER_NOTICE_DAYS} days after the day of publication.`;
  return null;
}
