import type { DocsCorpus } from "./docs-corpus";
import type { FullTextUnit } from "@/core/retrieval/full-text-query";
import type { DocsLocale, DocsSource } from "./docs-manifest";

export type DocsScope = {
  buildHash: string;
  locale: DocsLocale;
  sources: readonly DocsSource[];
  slug?: string;
};
export type DocsSectionRow = {
  source: DocsSource;
  slug: string;
  sectionOrder: number;
  partOrdinal: number;
  anchor: string;
};
export type DocsFullTextRow = DocsSectionRow & { coverage: number };
export type DocsSemanticRow = DocsSectionRow & { similarity: number };
export type DocsStoredBuild = { buildHash: string; current: boolean };
export type DocsPendingPart = { contentHash: string };

export abstract class DocsSectionRepo {
  abstract ensureCorpus(corpus: DocsCorpus): Promise<void>;
  abstract storedBuild(corpus: DocsCorpus): Promise<DocsStoredBuild | null>;
  abstract fullTextSections(
    scope: DocsScope,
    units: readonly FullTextUnit[],
    limit: number,
  ): Promise<DocsFullTextRow[]>;
  abstract semanticSections(
    scope: DocsScope,
    vector: number[],
    version: string,
    limit: number,
  ): Promise<DocsSemanticRow[] | null>;
  abstract semanticIndexAvailable(): Promise<boolean>;
  abstract semanticIndexComplete(scope: DocsScope, version: string): Promise<boolean>;
  abstract pendingEmbeddings(buildHash: string, version: string, limit: number): Promise<DocsPendingPart[]>;
  abstract storeEmbeddings(version: string, rows: Array<{ contentHash: string; embedding: string }>): Promise<void>;
}
