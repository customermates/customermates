import {
  retrievalEmbeddingText,
  retrievalSectionLabel,
  retrievalSectionParts,
} from "@/core/retrieval/retrieval-sections";
import { slugifyHeading } from "@/core/utils/search-text";
import { sha256Hex } from "@/core/utils/hmac";

import { wikiMarkdownSections } from "./wiki-markdown-sections";

export const WIKI_SECTION_MAX_EMBEDDED_ROWS = 256;

export type WikiSectionRow = {
  ordinal: number;
  offset: number;
  headingPath: string[];
  anchor: string;
  text: string;
  contentHash: string;
  embeddingText: string;
};

export function wikiContentHash(page: { title: string; markdown: string }): string {
  return sha256Hex(`${page.title}\n${page.markdown}`);
}

export function wikiSectionRows(page: { title: string; markdown: string }, summary: string | null): WikiSectionRow[] {
  const rows: WikiSectionRow[] = [];
  const push = (offset: number, headingPath: string[], text: string) => {
    const embeddingText = retrievalEmbeddingText(retrievalSectionLabel(page.title, headingPath), text, summary);
    rows.push({
      ordinal: rows.length,
      offset,
      headingPath,
      anchor: headingPath.length > 0 ? slugifyHeading(headingPath.at(-1) ?? "") : "",
      text,
      contentHash: sha256Hex(embeddingText),
      embeddingText,
    });
  };
  for (const section of wikiMarkdownSections(page.markdown)) {
    const body = page.markdown.slice(section.offset, section.end);
    const newline = body.indexOf("\n");
    const content = (section.level === 0 ? body : newline < 0 ? "" : body.slice(newline + 1))
      .replace(/\]\([^)\n]*\)/gu, "]")
      .trim();
    if (!content && section.path.length === 0) continue;
    for (const part of retrievalSectionParts(content)) push(section.offset, section.path, part);
  }
  if (rows.length === 0) push(0, [], "");
  return rows;
}
