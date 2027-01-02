import { fold } from "@/core/utils/search-text";

export type DocsSearchKind = "guide" | "endpoint";

export type DocsSearchHeading = { anchor: string; title: string };

export type DocsSearchEntry = {
  group?: string;
  headings?: DocsSearchHeading[];
  kind: DocsSearchKind;
  name: string;
  path: string;
  terms?: string;
  title?: string;
};

export type DocsSearchHit = DocsSearchEntry & { headings: DocsSearchHeading[]; target: string };

const HEADINGS_PER_PAGE = 3;
const ONLY_HEADINGS = 4;

function searchable(text = ""): string {
  return fold(text)
    .replaceAll("ł", "l")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function rankOf(entry: DocsSearchEntry, needle: string, words: string[]): number {
  const name = searchable(entry.name);
  if (name.startsWith(needle)) return 0;
  if (words.every((word) => ` ${name}`.includes(` ${word}`))) return 1;

  const title = `${name} ${searchable(entry.title)}`;
  if (words.every((word) => title.includes(word))) return 2;

  const reference = `${title} ${searchable(entry.group)} ${searchable(entry.terms)}`;
  return words.every((word) => reference.includes(word)) ? 3 : ONLY_HEADINGS;
}

function matchingHeadings(entry: DocsSearchEntry, words: string[]): DocsSearchHeading[] {
  const page = `${searchable(entry.name)} ${searchable(entry.title)}`;

  return (entry.headings ?? []).filter(({ title }) => {
    const heading = searchable(title);
    return (
      words.some((word) => heading.includes(word)) &&
      words.every((word) => heading.includes(word) || page.includes(word))
    );
  });
}

export function searchDocs(
  entries: readonly DocsSearchEntry[],
  query: string,
  first: DocsSearchKind,
): DocsSearchHit[] | null {
  const needle = searchable(query);
  if (!needle) return null;

  const words = needle.split(" ");

  return entries
    .map((entry) => {
      const rank = rankOf(entry, needle, words);
      return { entry, headings: matchingHeadings(entry, words), isNamed: rank < ONLY_HEADINGS, rank };
    })
    .filter(({ headings, isNamed }) => isNamed || headings.length > 0)
    .sort(
      (a, b) =>
        Number(b.isNamed) - Number(a.isNamed) ||
        Number(a.entry.kind !== first) - Number(b.entry.kind !== first) ||
        a.rank - b.rank,
    )
    .map(({ entry, headings, isNamed }) => ({
      ...entry,
      headings: headings.slice(0, HEADINGS_PER_PAGE),
      target: isNamed ? entry.path : `${entry.path}#${headings[0].anchor}`,
    }));
}
