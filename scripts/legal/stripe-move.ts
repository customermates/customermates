import type { SubscriptionMoveRoute } from "@/constants/legal-documents";
import type { ContentLocale } from "@/i18n/locale-registry";

import texts from "./stripe-move-texts.json";

export const MOVE_DOCUMENTS = ["terms", "privacy", "subprocessors"] as const;
export type MoveDocument = (typeof MOVE_DOCUMENTS)[number];
export type MoveDocuments = Record<MoveDocument, string>;

export const PREPARED_FROM: Record<MoveDocument, string> = {
  terms: "2026-09-01",
  privacy: "2026-12-16",
  subprocessors: "2026-11-01",
};

export const DATE_PLACEHOLDER = "YYYY-MM-DD";
export const OPEN_WORDING_MARK = "OPEN WORDING";

const BOTH: readonly SubscriptionMoveRoute[] = ["managed", "plain"];

const OPEN_WORDING: ReadonlyArray<{ place: string; routes: readonly SubscriptionMoveRoute[] }> = [
  { place: "terms 4, paragraphs 3 and 5: the defined term for the payment provider", routes: BOTH },
  { place: "terms 4a, paragraph 1: refunds only through the payment provider", routes: BOTH },
  { place: "terms 5, paragraph 3, and terms 9: the defined term for the payment provider", routes: BOTH },
  { place: "terms 7: the two paragraphs that name the payment provider", routes: BOTH },
  { place: "terms 11: the reference to section 4", routes: BOTH },
  { place: "terms and privacy: subscriptions that still run on Lemon Squeezy until their transfer", routes: BOTH },
  { place: "privacy 3: the payment paragraph", routes: BOTH },
  { place: "privacy 5: heading, legal bases and transfer paragraph of the payment service", routes: BOTH },
  { place: "privacy 5: the payment service itself", routes: ["plain"] },
  { place: "privacy 5: the affiliate section calls Lemon Squeezy our payment provider", routes: BOTH },
  { place: "subprocessors: location cell of the Stripe row", routes: BOTH },
  { place: "subprocessors: the name in the Stripe row, which also names Sold through Link", routes: ["plain"] },
  { place: "subprocessors: the Lemon Squeezy row still describes self-service purchases", routes: BOTH },
  { place: "subprocessors: start of the backups and role of OVHcloud", routes: BOTH },
  { place: "subprocessors: the change notes at the top and at the end, the date in the Dutch summary", routes: BOTH },
];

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

export function openWording(route: SubscriptionMoveRoute): string[] {
  return OPEN_WORDING.filter(({ routes }) => routes.includes(route)).map(({ place }) => place);
}

function editBlocks(document: string, heading: RegExp, edit: (blocks: string[]) => string[]): string {
  const blocks = document.split("\n\n");
  const starts = blocks.flatMap((block, index) => (heading.test(block) ? [index] : []));
  if (starts.length !== 1) throw new Error(`Expected one section ${heading}, found ${starts.length}`);

  const start = starts[0] + 1;
  const length = blocks.slice(start).findIndex((block) => /^#{2,3} /.test(block));
  const end = length < 0 ? blocks.length : start + length;
  return [...blocks.slice(0, start), ...edit(blocks.slice(start, end)), ...blocks.slice(end)].join("\n\n");
}

function firstSentence(paragraph: string): string {
  return paragraph.slice(0, paragraph.indexOf(". ") + 1);
}

function insertRow(document: string, after: string, cells: string[]): string {
  const lines = document.split("\n");
  const rows = lines.flatMap((line, index) => (line.startsWith("| **") && line.includes(after) ? [index] : []));
  if (rows.length !== 1) throw new Error(`Expected one table row with ${after}, found ${rows.length}`);
  lines.splice(rows[0] + 1, 0, `| ${cells.join(" | ")} |`);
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

export function preparedDocuments(
  locale: ContentLocale,
  route: SubscriptionMoveRoute,
  current: MoveDocuments,
  date: string = DATE_PLACEHOLDER,
): MoveDocuments {
  const text = texts[locale];

  let terms = editBlocks(current.terms, /^## 4\. /, ([price, billing, invoice, , ...rest]) => [
    price,
    `${firstSentence(billing)} ${route === "managed" ? text.contractManaged : text.contractPlain}`,
    invoice,
    ...rest,
  ]);
  if (route === "managed") {
    terms = editBlocks(terms, /^## 4a\. /, ([provider, billedPeriods, ...rest]) => [
      provider,
      `${billedPeriods} ${text.refundManaged}`,
      ...rest,
    ]);
  }

  const privacy =
    route === "managed"
      ? editBlocks(current.privacy, PAYMENT_SERVICE_HEADING[locale], ([, , , ...rest]) => [
          text.privacyManaged,
          ...rest,
        ])
      : current.privacy;

  const withStripe = insertRow(current.subprocessors, "**Lemon Squeezy**", [
    "**Stripe / Sold through Link, LLC**",
    text.stripeRole,
    OPEN_WORDING_MARK,
  ]);
  const subprocessors = insertRow(withStripe, "(Neon)", [
    text.backupProvider,
    text.backupPurpose,
    `${text.backupLocation}. ${text.backupTransfer}`,
  ]);

  return {
    terms: withVersion(terms, date),
    privacy: withVersion(privacy, date),
    subprocessors: withVersion(subprocessors, date),
  };
}

export function preparedConstants(source: string, route: SubscriptionMoveRoute, date: string): string {
  const replace = (content: string, find: string, value: string) => {
    if (content.split(find).length !== 2) throw new Error(`Expected one line ${find}`);
    return content.replace(find, value);
  };

  const versions = MOVE_DOCUMENTS.reduce(
    (content, document) => replace(content, `${document}: "${PREPARED_FROM[document]}"`, `${document}: "${date}"`),
    source,
  );
  const moved = replace(
    versions,
    "SUBSCRIPTION_MOVE: SubscriptionMove | null = null;",
    `SUBSCRIPTION_MOVE: SubscriptionMove | null = { route: "${route}", termsVersion: "${date}" };`,
  );
  return replace(
    moved,
    "BACKUP_PROVIDER_NOTICE_VERSION: string | null = null;",
    `BACKUP_PROVIDER_NOTICE_VERSION: string | null = "${date}";`,
  );
}

export function publicationRefusal(route: SubscriptionMoveRoute, date: string | undefined): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
    return "Give the day of publication with --date YYYY-MM-DD.";
  const latest = Object.values(PREPARED_FROM).reduce((a, b) => (a > b ? a : b));
  if (date <= latest) return `The day of publication must be later than ${latest}.`;
  const open = openWording(route);
  if (open.length > 0) return `Wording is still open:\n${open.map((place) => `- ${place}`).join("\n")}`;
  return null;
}
