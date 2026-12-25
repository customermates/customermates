import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT, walkFiles } from "./walk";

/**
 * The documentation names a place or a control with the word the app shows, in every language.
 * English is the source: a bold word that is a message of the app names a control, and the text of
 * an app link always does. The same line of a translated page has to show the word that language's
 * message file has for one of the same keys. A name may be inflected, so only the beginning of each
 * of its words counts.
 *
 * NOT_A_CONTROL lists bold words that are messages by chance, by page. An entry whose word has left
 * its page fails until it is removed.
 */
const NOT_A_CONTROL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "app-assistant": { you: "a stressed word" },
  "app-company": {
    Quantity: "a field on the billing page of Lemon Squeezy",
    Save: "a button on the billing page of Lemon Squeezy",
  },
  "app-dashboard": { "Edit …": "the menu entry carries the name of the widget" },
  "architecture-security": { "API key": "the topic of the entry", "Self-hosting": "the topic of the entry" },
  "connect-custom-connector": {
    Connection: "a field in ChatGPT",
    Custom: "a button in Grok",
    Name: "a field in ChatGPT",
  },
  "intro-page": { "Source-available": "the topic of the entry" },
  mcp: {
    "API key": "the topic of the entry",
    "Read-only": "a property of a tool",
    Refresh: "a button in ChatGPT",
    unavailable: "a kind of error",
  },
  n8n: { Relationships: "the topic of the entry" },
  "self-hosting": {
    "API key": "the topic of the entry",
    Send: "a button of the REST API reference, which is English in every language",
  },
};

const SHARED_BEGINNING = 0.6;

type Catalog = ReadonlyMap<string, string>;
type AppLink = { href: string; text: string };
type Line = { number: number; text: string };

function flatten(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, child]) => flatten(child, prefix ? `${prefix}.${key}` : key));
}

function catalogOf(locale: string): Catalog {
  return new Map(flatten(JSON.parse(readFileSync(join(REPO_ROOT, "i18n", "locales", `${locale}.json`), "utf8"))));
}

function docsPage(locale: string, page: string): string {
  return readFileSync(join(REPO_ROOT, "content", "docs", locale, `${page}.mdx`), "utf8");
}

function nameOf(text: string): string {
  return text
    .replaceAll("**", "")
    .replace(/\s+/g, " ")
    .replaceAll("’", "'")
    .replace(/[….:!?]+$/u, "")
    .trim()
    .toLowerCase();
}

function boldWords(text: string): string[] {
  return [...text.matchAll(/\*\*([^*]+)\*\*/g)].map((match) => match[1]);
}

function appLinks(text: string): AppLink[] {
  return [...text.matchAll(/\[([^\]]+)\]\((app:[^)\s]*)\)/g)].map((match) => ({ href: match[2], text: match[1] }));
}

function namesIn(text: string): string[] {
  return [...boldWords(text), ...appLinks(text).map((link) => link.text)];
}

function sectionsOf(text: string): Line[][] {
  const sections: Line[][] = [[]];
  text.split("\n").forEach((line, index) => {
    if (/^#{1,6} /.test(line)) sections.push([]);
    if (line.trim()) sections.at(-1)?.push({ number: index + 1, text: line });
  });
  return sections;
}

function sharesItsBeginning(a: string, b: string): boolean {
  const longest = Math.max(a.length, b.length);
  const needed = Math.max(Math.min(3, longest), Math.ceil(longest * SHARED_BEGINNING));
  return Math.min(a.length, b.length) >= needed && a.slice(0, needed) === b.slice(0, needed);
}

function isTheName(shown: string, name: string): boolean {
  const words = nameOf(shown).split(" ");
  const expected = nameOf(name).split(" ");
  return words.length === expected.length && words.every((word, index) => sharesItsBeginning(word, expected[index]));
}

function keysByName(catalog: Catalog): Map<string, string[]> {
  const keys = new Map<string, string[]>();
  for (const [key, value] of catalog) keys.set(nameOf(value), [...(keys.get(nameOf(value)) ?? []), key]);
  return keys;
}

function unknownLinkTexts(page: string, text: string, english: Catalog): string[] {
  const keys = keysByName(english);
  return text.split("\n").flatMap((line, index) =>
    appLinks(line)
      .filter((link) => !keys.has(nameOf(link.text)))
      .map((link) => `${page}:${index + 1} [${link.text}](${link.href})`),
  );
}

function otherWords(page: string, source: string, target: string, english: Catalog, own: Catalog): string[] {
  const keys = keysByName(english);
  const exempt = new Set(Object.keys(NOT_A_CONTROL[page] ?? {}).map(nameOf));
  const translated = sectionsOf(target);
  return sectionsOf(source).flatMap((section, sectionIndex) => {
    const counterpart = translated[sectionIndex] ?? [];
    const lineByLine = counterpart.length === section.length;
    return section.flatMap((line, index) => {
      const shown = (lineByLine ? [counterpart[index]] : counterpart).flatMap(({ text }) => namesIn(text));
      const names = [...new Set(namesIn(line.text).map(nameOf))].filter((name) => !exempt.has(name));
      return names.flatMap((name) => {
        const allowed = [...new Set((keys.get(name) ?? []).flatMap((key) => own.get(key) ?? []))];
        if (allowed.length === 0 || allowed.some((word) => shown.some((found) => isTheName(found, word)))) return [];
        return [`${page}:${line.number} "${name}" is ${allowed.map((word) => `"${word}"`).join(" or ")} in the app`];
      });
    });
  });
}

const PAGES = walkFiles(join(REPO_ROOT, "content", "docs", "en"), (path) => path.endsWith(".mdx"))
  .map((path) => basename(path, ".mdx"))
  .sort();
const ENGLISH = catalogOf("en");

describe("the documentation names controls as the app does", () => {
  it("gives every link into the app a name the app shows", () => {
    expect(PAGES.flatMap((page) => unknownLinkTexts(page, docsPage("en", page), ENGLISH))).toEqual([]);
  });

  it.each(CONTENT_LOCALES.filter((locale) => locale !== "en"))("shows the words of the app in %s", (locale) => {
    const own = catalogOf(locale);

    expect(
      PAGES.flatMap((page) => otherWords(page, docsPage("en", page), docsPage(locale, page), ENGLISH, own)),
    ).toEqual([]);
  });

  it("lists only words that still stand on their page", () => {
    const gone = Object.entries(NOT_A_CONTROL).flatMap(([page, words]) => {
      const shown = new Set(namesIn(docsPage("en", page)).map(nameOf));
      return Object.keys(words)
        .filter((word) => !shown.has(nameOf(word)))
        .map((word) => `${page}: ${word}`);
    });

    expect(gone, "Remove these words from NOT_A_CONTROL").toEqual([]);
  });

  it("recognizes another word and accepts an inflected one", () => {
    const english = new Map([
      ["Actions.preview", "Preview"],
      ["Trash.title", "Trash"],
    ]);
    const polish = new Map([
      ["Actions.preview", "Podgląd"],
      ["Trash.title", "Kosz"],
    ]);

    expect(otherWords("page", "Open **Trash**.", "Zajrzyj do **Kosza**.", english, polish)).toEqual([]);
    expect(otherWords("page", "Open **Preview**.", "Otwórz **Preview**.", english, polish)).toEqual([
      'page:1 "preview" is "Podgląd" in the app',
    ]);
  });

  it("recognizes a link whose text is no name of the app", () => {
    const english = new Map([["Trash.title", "Trash"]]);

    expect(unknownLinkTexts("page", "Open [Bin](app:trash).", english)).toEqual(["page:1 [Bin](app:trash)"]);
    expect(unknownLinkTexts("page", "Open [Trash](app:trash).", english)).toEqual([]);
  });
});
