import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { REPO_ROOT, walkFiles } from "./walk";

const OPEN_SOURCE =
  /open[- ]?source|c[oó]digo abierto|c[oó]digo aberto|quelloffen|otwartoźródłow|otwartym kodem|otwarty kod|otwart\w* rdze\w*|free software|freie software|software libre|logiciel libre|software libero|vrije software|wolne oprogramowanie|OSI-approved/iu;

const SOURCE_AVAILABLE =
  /source[- ]available|source available|quellverfügbar|Quellcode (?:ist )?(?:öffentlich|einsehbar)|c[oó]digo(?: fuente| fonte|-fonte)? (?:est[aá] )?dispon[ií]vel|c[oó]digo(?: fuente)? (?:est[aá] )?disponible|code source (?:est )?disponible|codice(?: sorgente)? (?:è )?disponibile|broncode (?:is )?beschikbaar|beschikbare broncode|dostępn\w* kod|kod\w*(?: źródłow\w*)? (?:jest )?dostępn|fair-code|not open[- ]source|isn't open[- ]source|nicht Open[- ]Source|kein Open[- ]Source|no es (?:de )?c[oó]digo abierto|n[aã]o é (?:de )?c[oó]digo aberto|pas (?:de l')?open source|n'est pas open source|non è open source|geen open[- ]?source|nie jest open source/iu;

const OTHER_PRODUCTS =
  /Twenty|EspoCRM|SuiteCRM|SugarCRM|Odoo|vtiger|Relaticle|Krayin|CiviCRM|Dolibarr|X2CRM|Corteza|YetiForce|ERPNext|Frappe|Zammad|osTicket|FreeScout|Chatwoot|Mautic|n8n|Postgre|Linux|Bitrix24|Akaunting|Invoice Ninja|Nextcloud|Plausible|Matomo|Cal\.com|Metabase|Baserow|NocoDB|Appsmith|Tooljet|Budibase|Grist|Flectra|Tryton|Axelor|OroCRM|Fat Free CRM|Zurmo|Kimai|Taiga|Redmine|OpenProject|Wekan|Focalboard|Huly|Rocket\.Chat|Mattermost|Zulip|stickerdaniel|linkedin-mcp|LibreOffice|WordPress|Firefox/iu;

const NAMES_US = /Customermates/iu;

const POINTS_AT_US =
  /Sustainable Use Licen[cs]e|Community[- ]Edition|edici[oó]n Community|edi[cç][aã]o Community|[ée]dition Community|\bMate\b|\bcore\b|\bKern\b|n[uú]cleo|\bnoyau\b|\bcœur\b|\bnucleo\b|\brdze\w*|\bour\b|\bunser\w*|\bnuestr[oa]s?\b|\bnotre\b|\bnostr[oa]\b|\bonze\b|\bnasz\w*|\bnoss[oa]\b/iu;

const OWN_PRODUCT_FILES = [
  /^content\/(?:homepage|about|pricing|features|features-all|help-and-feedback|docs|blog|compare|for|contact|affiliate|api-overview|auth|automation|legal)\//u,
  /^i18n\/locales\//u,
  /^app\/llms(?:-full)?\.txt\//u,
  /^features\/mcp-tools\//u,
  /^public\/\.well-known\//u,
  /^server(?:\.directory)?\.json$/u,
  /^README\.md$/u,
];

const EXPLAINS_THE_LICENCE = [/^content\/docs\/[a-z]{2}\/licence(?:-faq)?\.mdx$/u];

const COMPARES_OTHER_PROJECTS = /^content\/blog-posts\/[a-z]{2}\/open-source-crm\.mdx$/u;

const SCANNED = [
  /^content\/.+\.(?:mdx|json)$/u,
  /^i18n\/locales\/[a-z]{2}\.json$/u,
  /^templates\/[^/]+\/locales\/[a-z]{2}\.json$/u,
  /^app\/llms(?:-full)?\.txt\/route\.ts$/u,
  /^features\/mcp-tools\/server-metadata\.ts$/u,
  /^public\/\.well-known\/.+\.json$/u,
  /^server(?:\.directory)?\.json$/u,
  /^README\.md$/u,
];

export type WordingFinding = { file: string; line: number; text: string };

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+(?=[\p{Lu}*[(“"¿¡])/u).filter((part) => part.trim().length > 0);
}

function isQuestion(text: string): boolean {
  return /\?["'”*)\]>/\s]*$/u.test(text.trim());
}

function withoutQuestionsAndIds(text: string): string {
  return text
    .replace(/https:\/\/customermates\.com\/\S*/gu, "")
    .replace(/\[#[^\]]*\]/gu, "")
    .replace(/\b(?:question|title)=(?:"[^"]*\?"|'[^']*\?')/gu, "")
    .replace(/^\s*-?\s*id:\s*\S+\s*$/u, "");
}

function claimsOpenSource(raw: string, context: string, strict: boolean): boolean {
  const unit = withoutQuestionsAndIds(raw);
  if (!OPEN_SOURCE.test(unit) || SOURCE_AVAILABLE.test(unit) || isQuestion(unit)) return false;
  if (NAMES_US.test(unit) || NAMES_US.test(context)) return true;
  if (OTHER_PRODUCTS.test(`${unit} ${context}`)) return false;
  return strict || POINTS_AT_US.test(unit);
}

function tableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/u, "")
    .replace(/\|$/u, "")
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim());
}

function isTableRow(line: string): boolean {
  return line.trim().startsWith("|");
}

function isTableDivider(line: string): boolean {
  return /^\|[\s:|-]+\|?$/u.test(line.trim());
}

export function scanWording(file: string, text: string): WordingFinding[] {
  const strict = OWN_PRODUCT_FILES.some((pattern) => pattern.test(file));
  const findings: WordingFinding[] = [];
  const lines = text.split("\n");
  let header: string[] = [];
  let frontmatter = file.endsWith(".mdx") && lines[0]?.trim() === "---";

  lines.forEach((line, index) => {
    if (index > 0 && frontmatter && line.trim() === "---") {
      frontmatter = false;
      return;
    }
    if (!isTableRow(line)) header = [];
    else if (isTableDivider(line)) return;

    const report = () => findings.push({ file, line: index + 1, text: line.trim().slice(0, 200) });

    if (isTableRow(line)) {
      const cells = tableCells(line);
      if (header.length === 0) {
        header = cells;
        if (cells.some((cell) => claimsOpenSource(cell, "", strict))) report();
        return;
      }
      const rowLabel = cells[0] ?? "";
      if (cells.some((cell, column) => claimsOpenSource(cell, `${rowLabel} ${header[column] ?? ""}`, strict))) report();
      return;
    }

    if (!OPEN_SOURCE.test(line)) return;

    if (frontmatter && /^title:/u.test(line)) {
      const title = line.replace(/^title:\s*/u, "").replace(/^["']|["']$/gu, "");
      const aboutOthers = COMPARES_OTHER_PROJECTS.test(file) && !NAMES_US.test(title);
      if (!aboutOthers && !SOURCE_AVAILABLE.test(title) && !isQuestion(title)) report();
      return;
    }

    const context = /label=["']Customermates["']|^\s*-?\s*(?:name|vendor|product):\s*["']?Customermates/u.test(line)
      ? "Customermates"
      : "";
    if (splitSentences(line).some((sentence) => claimsOpenSource(sentence, context, strict))) report();
  });

  return findings;
}

export function scanRepositoryWording(): WordingFinding[] {
  return walkFiles(REPO_ROOT, (path) => {
    const file = relative(REPO_ROOT, path).split(sep).join("/");
    return SCANNED.some((pattern) => pattern.test(file)) && !EXPLAINS_THE_LICENCE.some((pattern) => pattern.test(file));
  })
    .map((path) => relative(REPO_ROOT, path).split(sep).join("/"))
    .flatMap((file) => scanWording(file, readFileSync(join(REPO_ROOT, file), "utf8")));
}
