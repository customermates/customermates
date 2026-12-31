"use client";

import type { DocsSearchEntry, DocsSearchHit, DocsSearchKind } from "@/features/docs/docs-search";

import { useMemo, useState } from "react";
import { useLocale } from "next-intl";

import { reportApplicationError } from "@/core/errors/report-application-error";
import { searchDocs } from "@/features/docs/docs-search";
import { buildLocalePath } from "@/i18n/locale-paths";

const indexes = new Map<string, Promise<DocsSearchEntry[]>>();

async function readIndex(locale: string): Promise<DocsSearchEntry[]> {
  const response = await fetch(buildLocalePath(locale, "/docs/search-index.json"));
  if (!response.ok) throw new Error(`The search index of the docs answered ${response.status}`);
  return (await response.json()) as DocsSearchEntry[];
}

function indexFor(locale: string): Promise<DocsSearchEntry[]> {
  const known = indexes.get(locale);
  if (known) return known;

  const index = readIndex(locale);
  indexes.set(locale, index);
  index.catch((error: unknown) => {
    indexes.delete(locale);
    reportApplicationError(error);
  });
  return index;
}

export type DocsSearch = {
  failed: boolean;
  hits: DocsSearchHit[] | null;
  query: string;
  findFirst: (query: string) => Promise<DocsSearchHit | undefined>;
  search: (query: string) => void;
};

export function useDocsSearch(first: DocsSearchKind): DocsSearch {
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<DocsSearchEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const hits = useMemo(() => entries && searchDocs(entries, query, first), [entries, first, query]);

  async function load(): Promise<DocsSearchEntry[]> {
    try {
      const index = await indexFor(locale);
      setEntries(index);
      setFailed(false);
      return index;
    } catch {
      setFailed(true);
      return [];
    }
  }

  function search(value: string) {
    setQuery(value);
    setFailed(false);
    if (!entries && value.trim()) void load();
  }

  async function findFirst(value: string) {
    if (!value.trim()) return undefined;
    return searchDocs(entries ?? (await load()), value, first)?.[0];
  }

  return { failed: failed && query.trim() !== "", findFirst, hits, query, search };
}
