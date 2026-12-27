import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { CONTENT_LOCALES, type ContentLocale } from "@/i18n/locale-registry";

import {
  MOVE_DOCUMENTS,
  openWording,
  preparedConstants,
  preparedDocuments,
  publicationRefusal,
  type MoveDocuments,
} from "./stripe-move";

const USAGE = `Puts the prepared legal texts of the move to Stripe into the documents of all languages.

  yarn legal:stripe-move --route managed|plain --out DIR            write the documents to DIR, with a placeholder for the date
  yarn legal:stripe-move --route managed|plain --date YYYY-MM-DD    write content/legal and constants/legal-documents.ts

The second form refuses while wording is open. Deploying its result raises the document versions, and with them the product
writes to every administrator.`;

const CONSTANTS = "constants/legal-documents.ts";

function documentPath(root: string, locale: ContentLocale, document: string): string {
  return join(root, locale, `${document}.mdx`);
}

function currentDocuments(locale: ContentLocale): MoveDocuments {
  const read = (document: string) => readFileSync(documentPath("content/legal", locale, document), "utf8");
  return { terms: read("terms"), privacy: read("privacy"), subprocessors: read("subprocessors") };
}

function main() {
  const { values } = parseArgs({
    options: {
      route: { type: "string" },
      date: { type: "string" },
      out: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const { route, date, out } = values;
  if (route !== "managed" && route !== "plain") throw new Error(USAGE);
  if (!out) {
    const refusal = publicationRefusal(route, date);
    if (refusal) throw new Error(refusal);
  }

  const target = out ?? "content/legal";
  const prepared = CONTENT_LOCALES.map((locale) => ({
    locale,
    documents: preparedDocuments(locale, route, currentDocuments(locale), date),
  }));
  const constants = out || !date ? null : preparedConstants(readFileSync(CONSTANTS, "utf8"), route, date);

  for (const { locale, documents } of prepared) {
    mkdirSync(join(target, locale), { recursive: true });
    for (const document of MOVE_DOCUMENTS) writeFileSync(documentPath(target, locale, document), documents[document]);
  }
  if (constants) writeFileSync(CONSTANTS, constants);

  console.log(`Wrote the ${route} texts in ${prepared.length} languages to ${target}.`);
  for (const place of openWording(route)) console.log(`Open wording: ${place}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "The prepared texts were not written");
  process.exitCode = 1;
}
