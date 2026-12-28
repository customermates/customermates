import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";

import { CONTENT_LOCALES, type ContentLocale } from "@/i18n/locale-registry";

import {
  DATE_PLACEHOLDER,
  MOVE_DOCUMENTS,
  preparedConstants,
  preparedDocuments,
  publicationRefusal,
  type MoveDocuments,
} from "./stripe-move";

const USAGE = `Puts the prepared legal texts of the move to Stripe into the documents of all languages.

  yarn legal:stripe-move --route managed|plain --out DIR
      writes the documents to DIR, with placeholders for the dates that are not given
  yarn legal:stripe-move --route managed|plain --date YYYY-MM-DD --backup-start YYYY-MM-DD
      writes content/legal and constants/legal-documents.ts

--date is the day of publication, --backup-start the first day of the backups at OVHcloud, more than 30 days later.
The second form refuses without the route or one of the dates. Deploying its result raises the document versions, and with
them the product writes to every administrator.`;

const DOCUMENTS = "content/legal";
const CONSTANTS = "constants/legal-documents.ts";

function documentPath(root: string, locale: ContentLocale, document: string): string {
  return join(root, locale, `${document}.mdx`);
}

function currentDocuments(locale: ContentLocale): MoveDocuments {
  const read = (document: string) => readFileSync(documentPath(DOCUMENTS, locale, document), "utf8");
  return { terms: read("terms"), privacy: read("privacy"), subprocessors: read("subprocessors") };
}

function main() {
  const { values } = parseArgs({
    options: {
      route: { type: "string" },
      date: { type: "string" },
      "backup-start": { type: "string" },
      out: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const { route, date, "backup-start": backupStart, out } = values;
  if (route !== "managed" && route !== "plain") throw new Error(USAGE);
  if (out && !relative(DOCUMENTS, out).startsWith("..")) throw new Error(`--out must lie outside ${DOCUMENTS}.`);
  if (!out) {
    const refusal = publicationRefusal({ publication: date, backupStart });
    if (refusal) throw new Error(refusal);
  }

  const target = out ?? DOCUMENTS;
  const dates = { publication: date ?? DATE_PLACEHOLDER, backupStart: backupStart ?? DATE_PLACEHOLDER };
  const prepared = CONTENT_LOCALES.map((locale) => ({
    locale,
    documents: preparedDocuments(locale, route, currentDocuments(locale), dates),
  }));
  const constants = out ? null : preparedConstants(readFileSync(CONSTANTS, "utf8"), route, dates.publication);

  for (const { locale, documents } of prepared) {
    mkdirSync(join(target, locale), { recursive: true });
    for (const document of MOVE_DOCUMENTS) writeFileSync(documentPath(target, locale, document), documents[document]);
  }
  if (constants) writeFileSync(CONSTANTS, constants);

  console.log(`Wrote the ${route} texts in ${prepared.length} languages to ${target}.`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "The prepared texts were not written");
  process.exitCode = 1;
}
