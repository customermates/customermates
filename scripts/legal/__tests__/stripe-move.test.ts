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
  OPEN_WORDING_MARK,
  openWording,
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

const isPublished = SUBSCRIPTION_MOVE !== null;

describe("prepared texts of the move to Stripe", () => {
  it("never publishes a placeholder or an open wording", () => {
    const published = CONTENT_LOCALES.flatMap((locale) => Object.values(current(locale)));
    for (const document of published) {
      expect(document).not.toContain(DATE_PLACEHOLDER);
      expect(document).not.toContain(OPEN_WORDING_MARK);
    }
    for (const version of [...Object.values(LEGAL_DOCUMENT_VERSIONS), BACKUP_PROVIDER_NOTICE_VERSION])
      if (version !== null) expect(version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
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

  it("refuses to publish without a later date or while wording is open", () => {
    expect(publicationRefusal("managed", undefined)).toContain("--date");
    expect(publicationRefusal("managed", DATE_PLACEHOLDER)).toContain("--date");
    expect(publicationRefusal("managed", "2026-12-16")).toContain("later than 2026-12-16");
    for (const route of ROUTES)
      if (openWording(route).length > 0) expect(publicationRefusal(route, "2027-02-01")).toContain("still open");
  });

  describe.skipIf(isPublished)("before they are published", () => {
    it("were prepared from the versions that are live", () => {
      for (const document of MOVE_DOCUMENTS) expect(LEGAL_DOCUMENT_VERSIONS[document]).toBe(PREPARED_FROM[document]);
    });

    it.each(CASES)("changes only the named places of the $locale documents ($route)", ({ locale, route }) => {
      const before = current(locale);
      const after = preparedDocuments(locale, route, before, "2027-02-01");
      const text = texts[locale];
      const managed = route === "managed";

      expect(after.terms).toContain(managed ? text.contractManaged : text.contractPlain);
      expect(after.terms).not.toContain(managed ? text.contractPlain : text.contractManaged);
      expect(after.terms.includes(text.refundManaged)).toBe(managed);
      expect(linesOnlyIn(after.terms, before.terms)).toHaveLength(managed ? 4 : 3);
      expect(linesOnlyIn(before.terms, after.terms)).toHaveLength(managed ? 5 : 4);

      expect(after.privacy.includes(text.privacyManaged)).toBe(managed);
      expect(linesOnlyIn(after.privacy, before.privacy)).toHaveLength(managed ? 2 : 1);
      expect(linesOnlyIn(before.privacy, after.privacy)).toHaveLength(managed ? 5 : 1);

      const rows = linesOnlyIn(after.subprocessors, before.subprocessors).filter((line) => line.startsWith("|"));
      expect(rows).toHaveLength(2);
      for (const row of rows) expect(row.split(" | ")).toHaveLength(3);
      expect(linesOnlyIn(before.subprocessors, after.subprocessors)).toHaveLength(1);

      for (const document of MOVE_DOCUMENTS) expect(after[document]).toMatch(/^_[^\n]*2027-02-01/m);
      expect(after.terms).toContain(": 01.02.2027_");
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
