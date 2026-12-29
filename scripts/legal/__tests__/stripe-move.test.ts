import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  BACKUP_PROVIDER_NOTICE_VERSION,
  LEGAL_DOCUMENT_VERSIONS,
  SUBSCRIPTION_MOVE,
  type SubscriptionMoveRoute,
} from "@/constants/legal-documents";
import { CONTENT_LOCALES, type ContentLocale } from "@/i18n/locale-registry";

import {
  DATE_PLACEHOLDER,
  MOVE_DOCUMENTS,
  PREPARED_FROM,
  preparedConstants,
  preparedDocuments,
  publicationRefusal,
  type MoveDocuments,
} from "../stripe-move";
import texts from "../stripe-move-texts.json";

const ROUTES: SubscriptionMoveRoute[] = ["managed", "plain"];
const ROOT = join(__dirname, "../../..");
const CASES = CONTENT_LOCALES.flatMap((locale) => ROUTES.map((route) => ({ locale, route })));
const DATES = { publication: "2027-02-01", backupStart: "2027-03-10" };

const BACKUP_START: Record<ContentLocale, string> = {
  de: "Ab dem 10. März 2027: nächtliche",
  en: "From 10 March 2027: nightly",
  es: "A partir del 10 de marzo de 2027: copias",
  fr: "À partir du 10 mars 2027\u00a0: copies",
  it: "Dal giorno 10 marzo 2027: copie",
  nl: "Vanaf 10 maart 2027: nachtelijke",
  pl: "Od 10 marca 2027 r.: nocne",
  pt: "A partir de 10 de março de 2027: cópias",
};

const LAST_CHANGE_DATE: Record<ContentLocale, string> = {
  de: "01.02.2027",
  en: "01.02.2027",
  es: "01.02.2027",
  fr: "01.02.2027",
  it: "01.02.2027",
  nl: "1 februari 2027",
  pl: "01.02.2027",
  pt: "01/02/2027",
};

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function current(locale: ContentLocale): MoveDocuments {
  return {
    terms: read(`content/legal/${locale}/terms.mdx`),
    privacy: read(`content/legal/${locale}/privacy.mdx`),
    subprocessors: read(`content/legal/${locale}/subprocessors.mdx`),
  };
}

function linesOnlyIn(left: string, right: string): string[] {
  const others = new Set(right.split("\n"));
  return left.split("\n").filter((line) => line !== "" && !others.has(line));
}

function section(document: string, start: RegExp): string {
  const from = document.search(start);
  const rest = document.slice(from + 1);
  const length = rest.search(/^#{2,3} /m);
  return document.slice(from, length < 0 ? undefined : from + 1 + length).trimEnd();
}

const isPublished = SUBSCRIPTION_MOVE !== null;

describe("prepared texts of the move to Stripe", () => {
  it("never publishes a placeholder", () => {
    const published = CONTENT_LOCALES.flatMap((locale) => Object.values(current(locale)));
    for (const document of published) {
      expect(document).not.toContain("YYYY");
      expect(document).not.toContain("{date}");
    }
    for (const version of [...Object.values(LEGAL_DOCUMENT_VERSIONS), BACKUP_PROVIDER_NOTICE_VERSION])
      if (version !== null) expect(version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it.each(CONTENT_LOCALES)("leaves a space after every punctuation mark of the '%s' texts", (locale) => {
    const sentences = Object.values(texts[locale]).flat(2).join("\n").replaceAll("LINK.COM", "");
    expect(sentences.match(/.*\p{L}[,;:.]\p{L}.*| {2}/gu)).toBeNull();
  });

  it("switches the move only together with the terms that describe it", () => {
    if (!SUBSCRIPTION_MOVE) return;
    expect(SUBSCRIPTION_MOVE.termsVersion > PREPARED_FROM.terms).toBe(true);
    expect(SUBSCRIPTION_MOVE.termsVersion <= LEGAL_DOCUMENT_VERSIONS.terms).toBe(true);
    for (const locale of CONTENT_LOCALES) {
      const text = texts[locale];
      expect(current(locale).terms).toContain(
        SUBSCRIPTION_MOVE.route === "managed" ? text.contractManaged : text.contractPlain,
      );
    }
  });

  it("refuses to publish without both dates and enough time to object", () => {
    const { publication, backupStart } = DATES;
    expect(publicationRefusal({ backupStart })).toContain("--date");
    expect(publicationRefusal({ publication: DATE_PLACEHOLDER, backupStart })).toContain("--date");
    expect(publicationRefusal({ publication: "2027-02-31", backupStart })).toContain("--date");
    expect(publicationRefusal({ publication: "2026-12-16", backupStart })).toContain("later than 2026-12-16");
    expect(publicationRefusal({ publication })).toContain("--backup-start");
    expect(publicationRefusal({ publication, backupStart: DATE_PLACEHOLDER })).toContain("--backup-start");
    expect(publicationRefusal({ publication, backupStart: "2027-03-03" })).toContain("more than 30 days");
    expect(publicationRefusal({ publication, backupStart: "2027-03-04" })).toBeNull();
  });

  describe.skipIf(isPublished)("before they are published", () => {
    it("were prepared from the versions that are live", () => {
      for (const document of MOVE_DOCUMENTS) expect(LEGAL_DOCUMENT_VERSIONS[document]).toBe(PREPARED_FROM[document]);
    });

    it.each(CASES)("prepares the $locale terms ($route)", ({ locale, route }) => {
      const before = current(locale).terms;
      const after = preparedDocuments(locale, route, current(locale), DATES).terms;
      const text = texts[locale];
      const managed = route === "managed";

      expect(after).toContain(managed ? text.contractManaged : text.contractPlain);
      expect(after).not.toContain(managed ? text.contractPlain : text.contractManaged);
      expect(after.includes(text.refundManaged)).toBe(managed);
      for (const [replaced, value] of managed ? text.termsManaged : text.termsPlain) {
        expect(after).not.toContain(replaced);
        expect(after).toContain(value);
      }
      expect(section(after, /^## 4\. /m).endsWith(`\n\n${text.untilTransfer}`)).toBe(true);
      expect(section(after, /^## 11\. /m)).toBe(`## 11. ${text.paymentsHeading}\n\n${text.paymentsReference}`);
      expect(after.replaceAll(text.untilTransfer, "").replaceAll(text.contractManaged, "")).not.toContain("Lemon");

      expect(linesOnlyIn(after, before)).toHaveLength(managed ? 14 : 9);
      expect(linesOnlyIn(before, after)).toHaveLength(managed ? 15 : 10);
      expect(after).toContain(": 01.02.2027_");
    });

    it.each(CASES)("prepares the $locale privacy policy ($route)", ({ locale, route }) => {
      const before = current(locale).privacy;
      const after = preparedDocuments(locale, route, current(locale), DATES).privacy;
      const text = texts[locale];
      const managed = route === "managed";

      expect(after.includes(text.privacyManaged)).toBe(managed);
      expect(after.includes(text.privacyManagedTransfer)).toBe(managed);
      expect(after.includes(text.privacyPlain)).toBe(!managed);
      expect(after).toContain(`${text.untilTransfer}\n\n### `);
      expect(after).toContain(text.affiliateProvider[1]);
      expect(after).not.toContain(text.affiliateProvider[0]);

      expect(linesOnlyIn(after, before)).toHaveLength(managed ? 7 : 6);
      expect(linesOnlyIn(before, after)).toHaveLength(managed ? 9 : 12);
    });

    it.each(CASES)("prepares the $locale subprocessor list ($route)", ({ locale, route }) => {
      const before = current(locale).subprocessors;
      const after = preparedDocuments(locale, route, current(locale), DATES).subprocessors;
      const text = texts[locale];
      const managed = route === "managed";

      const rows = linesOnlyIn(after, before).filter((line) => line.startsWith("|"));
      const [backups, lemonSqueezy, stripe] = rows.map((row) => row.slice(2, -2).split(" | "));
      expect(rows).toHaveLength(3);
      expect(backups).toEqual([
        text.backupProvider,
        expect.stringContaining(BACKUP_START[locale]),
        `${text.backupLocation}. ${text.backupTransfer}`,
      ]);
      expect(lemonSqueezy).toHaveLength(3);
      expect(lemonSqueezy[1].startsWith(`${text.lemonSqueezyRole} `)).toBe(true);
      expect(lemonSqueezy[1]).toContain("`ls_aff_ref`");
      expect(lemonSqueezy[2]).toContain(text.lemonSqueezyPolicy[1]);
      expect(before).toContain(lemonSqueezy[2].replace(text.lemonSqueezyPolicy[1], text.lemonSqueezyPolicy[0]));
      expect(stripe).toEqual([
        managed ? "**Stripe / Sold through Link, LLC**" : text.stripeNamePlain,
        text.stripeRole,
        managed ? text.stripeLocationManaged : text.stripeLocationPlain,
      ]);

      const [first, last] = linesOnlyIn(after, before).filter((line) => /^_.*OVHcloud/.test(line));
      expect(first.endsWith(`${text.changeNote.replace("{date}", "2027-02-01")}_`)).toBe(true);
      const previous = before.trimEnd().split("\n").at(-1) ?? "";
      const previousDate = /:\s([^;]*?)\s?;/.exec(previous)?.[1] ?? "";
      const note = text.changeNote.replace("{date}", LAST_CHANGE_DATE[locale]);
      expect(last).toBe(`${previous.replace(previousDate, LAST_CHANGE_DATE[locale]).slice(0, -1)}${note}_`);

      expect(linesOnlyIn(after, before)).toHaveLength(locale === "nl" ? 7 : 6);
      expect(linesOnlyIn(before, after)).toHaveLength(locale === "nl" ? 5 : 4);
      expect(after.includes("Bijgewerkt op 1 februari 2027")).toBe(locale === "nl");
    });

    it.each(CASES)("dates every $locale document and leaves no placeholder ($route)", ({ locale, route }) => {
      for (const document of Object.values(preparedDocuments(locale, route, current(locale), DATES))) {
        expect(document).toMatch(/^_[^\n]*2027-02-01/m);
        expect(document).not.toContain("YYYY");
        expect(document).not.toContain("{date}");
      }
      const { subprocessors } = preparedDocuments(locale, route, current(locale));
      expect(subprocessors.match(/YYYY/g)).toHaveLength(locale === "nl" ? 6 : 5);
      const last = subprocessors.trimEnd().split("\n").at(-1) ?? "";
      const [updated, added] = last.match(/[YMD]+(?:[./-][YMD]+){2}/g) ?? [];
      expect(updated).toContain("YYYY");
      expect(updated).toBe(added);
    });

    it("writes the first of a month the French way", () => {
      const dates = { ...DATES, backupStart: "2027-04-01" };
      const { subprocessors } = preparedDocuments("fr", "plain", current("fr"), dates);
      expect(subprocessors).toContain("À partir du 1er avril 2027");
    });

    it("sets the versions and both switches in one step", () => {
      const constants = preparedConstants(read("constants/legal-documents.ts"), "plain", "2027-02-01");

      expect(constants).toContain('terms: "2027-02-01"');
      expect(constants).toContain('privacy: "2027-02-01"');
      expect(constants).toContain('subprocessors: "2027-02-01"');
      expect(constants).toContain('{ route: "plain", termsVersion: "2027-02-01" }');
      expect(constants).toContain('BACKUP_PROVIDER_NOTICE_VERSION: string | null = "2027-02-01"');
    });
  });
});
