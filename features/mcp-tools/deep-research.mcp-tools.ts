import { z } from "zod";

import type { ContentLocale } from "@/i18n/locale-registry";
import type { WikiOutlineEntry } from "@/features/wiki/wiki-markdown-sections";

import { customMcpFailure, mcpInteractorFailure, mcpMessageFailure } from "./utils";
import { getDocsPageRaw, listDocsSlugs, searchDocsHits } from "./docs.mcp-tools";
import {
  UNTRUSTED_RECORD_TEXT_HANDLING,
  containsUntrustedText,
  untrustedRecordText,
  untrustedText,
  untrustedWikiText,
  withUntrustedRecordText,
} from "./untrusted-record-content";
import { mcpRecordUrl, mcpWorkspaceSlug } from "./mcp-workspace-slug";

import { env } from "@/env";
import { CONTENT_LOCALES, DEFAULT_LOCALE, isContentLocale } from "@/i18n/locale-registry";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { AppErrorCode, ForbiddenError } from "@/core/errors/app-errors";
import * as ErrorReporter from "@/core/observability/server";
import {
  getGetRecordInteractor,
  getGetRecordModelInteractor,
  getSearchRecordsInteractor,
  getGetWikiPageInteractor,
  getGetWikiPageLinksInteractor,
  getReadRecordFileContentInteractor,
  getSearchExternalizedWikiPagesInteractor,
  getSearchRecordFilesInteractor,
} from "@/core/di";
import { RecordRefSchema, type CalculatedValue, type RecordRef } from "@/features/records/record-model.schema";
import { recordDisplayName } from "@/features/records/record-display-name";
import { extractWikiPageLinks, externalizeWikiPageLinks } from "@/features/wiki/wiki-markdown-links";
import { parseWikiPageReference, wikiPageFetchId, wikiPageUrl } from "@/features/wiki/wiki-links";
import { boundedWikiChunk, WIKI_CHUNK_SIZE_FAILURE } from "@/features/wiki/wiki-page-chunk";
import { codePointBoundary } from "@/core/retrieval/retrieval-sections";
import { wikiOutline } from "@/features/wiki/wiki-markdown-sections";
import { boundedRecordFileText } from "@/features/record-file-index/record-file-text-chunk";

const englishTitleText = (key: string, values?: Record<string, string>) =>
  key === "RecordModel.restricted"
    ? "Restricted value"
    : key === "RecordModel.untitledRecord"
      ? `Untitled ${values?.singular ?? "record"}`
      : key === "RecordModel.record"
        ? "Record"
        : "Calculation error";

function markedRecordTitle(title: CalculatedValue | undefined, typeLabel: string | undefined) {
  const name = recordDisplayName(title, typeLabel, englishTitleText);
  return title?.state === "value" && title.value.kind === "text" && title.value.value.trim()
    ? untrustedText(name)
    : name;
}

const WIKI_FETCH_TEXT_TARGET_LENGTH = 5_500;
const WIKI_SEARCH_QUERY_MAX_LENGTH = 200;
const FILE_SEARCH_RESULTS = 5;

const FILE_TEXT_UNAVAILABLE = {
  pending: "The text of this file is still being extracted. Fetch it again in a minute.",
  noText: "This file has no text layer, for example a scanned PDF, so its content cannot be read as text.",
  unsupported: "Text cannot be extracted from this file type.",
  failed: "The text of this file could not be extracted.",
  skipped: "This file is too large for text extraction.",
} as const;

const SearchOutputSchema = z.object({
  results: z.array(
    z.object({
      id: z
        .string()
        .describe("Result id: 'wiki:<uuid>', 'file:<uuid>', 'record:<typeId>:<recordId>', or 'doc:<locale>:<slug>'"),
      title: z
        .string()
        .describe(
          "Display name of the Knowledge Base page, file, record, or product docs page; a record's or file's between untrusted-content markers",
        ),
      url: z.string().describe("Canonical app or docs URL; for a file, the record it is attached to"),
      snippet: z
        .string()
        .optional()
        .describe(
          "Knowledge Base or file excerpt around the matched terms, which are wrapped in **; a file's and an unverified Knowledge Base page's excerpt arrives between untrusted-content markers",
        ),
      kind: z.enum(["guide", "procedure"]).optional().describe("Knowledge Base guide or procedure result"),
      whenToUse: z
        .string()
        .optional()
        .describe(
          "When to follow this Knowledge Base guide or procedure; an unverified page's between untrusted-content markers",
        ),
      section: z
        .string()
        .optional()
        .describe(
          "Heading path of the matched Knowledge Base or file section; a file's and an unverified Knowledge Base page's between untrusted-content markers",
        ),
      offset: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe("Start offset of the matched section of the Knowledge Base page or file"),
      record: z
        .object({
          id: z.string().describe("The record the file is attached to, as 'record:<typeId>:<recordId>'"),
          title: z
            .string()
            .describe("Display name of that record; a name someone gave it arrives between untrusted-content markers"),
        })
        .optional()
        .describe("For file results: the record the file is attached to"),
    }),
  ),
  didYouMean: z
    .array(z.string())
    .optional()
    .describe(
      "The corrected query the Knowledge Base or file results were found with, when a misspelled word matched no page or file",
    ),
});

const FetchOutputSchema = z.object({
  id: z.string().describe("The canonical result id"),
  title: z
    .string()
    .describe(
      "Display name of the Knowledge Base page, record, file, or docs page; a record's or file's between untrusted-content markers",
    ),
  text: z
    .string()
    .describe(
      "Content. Knowledge Base and file results return one bounded chunk, file text and the text of an unverified Knowledge Base page between untrusted-content markers; records and product docs return full content",
    ),
  url: z.string().describe("Canonical app or docs URL; its origin completes the relative app routes in text"),
  metadata: z.record(z.string(), z.string()).optional().describe("Extra context such as entity type or locale"),
  offset: z.number().int().nonnegative().optional().describe("Knowledge Base or file chunk start offset"),
  nextOffset: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .optional()
    .describe("Offset of the following Knowledge Base or file chunk, or null at the end"),
  totalChars: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe("Total characters in the externalized Knowledge Base Markdown or the extracted file text"),
  outlineTruncated: z.boolean().optional().describe("Some headings were omitted to keep the response bounded."),
  outline: z
    .array(
      z.object({
        level: z.number().int(),
        heading: z.string(),
        offset: z.number().int().nonnegative(),
      }),
    )
    .optional()
    .describe(
      "At offset 0 of a multi-chunk Knowledge Base page or file: its H1-H3 headings with the offset each starts at; a file's and an unverified Knowledge Base page's headings sit between untrusted-content markers",
    ),
});

async function fetchRecord(ref: RecordRef) {
  const [result, configuration] = await Promise.all([
    getGetRecordInteractor().invoke(ref),
    getGetRecordModelInteractor().invoke({ typeIds: [ref.typeId] }),
  ]);
  if (!result.ok) return mcpInteractorFailure(result.error);
  if (!configuration.ok) return mcpInteractorFailure(configuration.error);
  if (result.data.schemaRevision !== configuration.data.revision)
    return customMcpFailure(CustomErrorCode.recordSchemaChanged);
  const record = result.data;
  const type = configuration.data.types.find((item) => item.id === ref.typeId);
  if (!type) return customMcpFailure(CustomErrorCode.recordNotFound);
  const title = markedRecordTitle(
    record.fields.find((field) => field.fieldId === type.primaryFieldId)?.result,
    type.label,
  );
  const documents: string[] = [];
  const fields = record.fields.map((field) => {
    if (field.result.state !== "value" || field.result.value.kind !== "richText") return field;
    documents.push(`Field ${field.fieldId}:\n${untrustedRecordText(field.result.value.documentJson)}`);
    return { fieldId: field.fieldId, result: { state: "value", format: "markdown below" } };
  });
  const values = JSON.stringify(withUntrustedRecordText({ ...record, fields }), null, 2);
  const text = [
    values,
    ...(documents.length || containsUntrustedText(values) ? [UNTRUSTED_RECORD_TEXT_HANDLING] : []),
    ...documents,
  ].join("\n\n");
  const output = {
    id: `record:${ref.typeId}:${ref.recordId}`,
    title,
    text,
    url: mcpRecordUrl(await mcpWorkspaceSlug(), ref.typeId, ref.recordId),
    metadata: { typeId: ref.typeId },
  };
  return { text: JSON.stringify(output), structuredContent: output };
}

function fetchDoc(locale: ContentLocale, slug: string) {
  const page = getDocsPageRaw(slug, locale, "docs");
  if (!page) {
    const validSlugs = listDocsSlugs(locale, "docs").join(", ");
    return mcpMessageFailure(`Unknown docs page "${slug}" for locale "${locale}". Valid slugs: ${validSlugs}`);
  }

  const output = {
    id: `doc:${locale}:${page.slug}`,
    title: page.title,
    text: page.markdown,
    url: page.url,
    metadata: { locale, source: "docs", description: page.description },
  };

  return { text: JSON.stringify(output), structuredContent: output };
}

const WIKI_FETCH_INCOMING_LINKS = 5;

async function incomingWikiLinks(id: string, slug: string) {
  try {
    const outcome = await getGetWikiPageLinksInteractor().invoke({ id });
    if (!outcome.ok) return { incomingWikiLinksIncomplete: "true" };
    const { linkedFrom, syncing } = outcome.data;
    if (linkedFrom.length === 0 && !syncing) return null;
    return {
      ...(linkedFrom.length > 0
        ? {
            incomingWikiLinks: JSON.stringify(
              linkedFrom.slice(0, WIKI_FETCH_INCOMING_LINKS).map((linked) => ({
                id: linked.id,
                label: linked.title,
                url: wikiPageUrl(env.BASE_URL, slug, linked.id),
                fetchId: wikiPageFetchId(linked.id),
              })),
            ),
            incomingWikiLinksTotal: String(linkedFrom.length),
          }
        : {}),
      ...(syncing ? { incomingWikiLinksIncomplete: "true" } : {}),
    };
  } catch (error) {
    ErrorReporter.captureException(error, { tags: { kind: "wiki-incoming-links" } });
    return { incomingWikiLinksIncomplete: "true" };
  }
}

async function fetchWiki(id: string, requestedOffset: number) {
  const result = await getGetWikiPageInteractor().invoke({ id });
  if (!result.ok) return mcpInteractorFailure(result.error);
  const page = result.data;
  const slug = await mcpWorkspaceSlug();
  const links = extractWikiPageLinks(page.markdown, env.BASE_URL, slug, 6);
  const markdown = externalizeWikiPageLinks(page.markdown, env.BASE_URL, slug);
  let selectedLinks = links.slice(0, 5);
  let outlineTruncated = false;
  const incoming = requestedOffset === 0 ? await incomingWikiLinks(page.id, slug) : null;
  const outputAt = (offset: number, end: number, outline: WikiOutlineEntry[]) => ({
    id: wikiPageFetchId(page.id),
    title: page.title,
    url: wikiPageUrl(env.BASE_URL, slug, page.id),
    metadata: {
      source: "wiki",
      kind: page.kind,
      ...(page.whenToUse ? { whenToUse: untrustedWikiText(page.whenToUse, page) } : {}),
      ...(page.owner ? { owner: page.owner } : {}),
      ...(page.verifiedAt
        ? { verifiedAt: page.verifiedAt.toISOString() }
        : { untrustedTextHandling: UNTRUSTED_RECORD_TEXT_HANDLING }),
      createdAt: page.createdAt.toISOString(),
      updatedAt: page.updatedAt.toISOString(),
      ...(incoming ?? {}),
      outgoingWikiLinks: JSON.stringify(
        selectedLinks.map(({ id: linkedId, label, url, fetchId }) => ({
          id: linkedId,
          label,
          url,
          fetchId,
        })),
      ),
      outgoingWikiLinksTruncated: String(links.length > selectedLinks.length),
    },
    offset,
    nextOffset: end < markdown.length ? end : null,
    totalChars: markdown.length,
    ...(outline.length > 0
      ? { outline: outline.map((entry) => ({ ...entry, heading: untrustedWikiText(entry.heading, page) })) }
      : {}),
    ...(outlineTruncated ? { outlineTruncated: true } : {}),
    text: untrustedWikiText(markdown.slice(offset, end), page),
  });
  const chunk = (outline: WikiOutlineEntry[]) =>
    boundedWikiChunk(
      markdown,
      requestedOffset,
      (start, stop) => JSON.stringify(outputAt(start, stop, outline)).length <= WIKI_FETCH_TEXT_TARGET_LENGTH,
      env.BASE_URL,
    );
  while (
    selectedLinks.length &&
    JSON.stringify(outputAt(requestedOffset, requestedOffset, [])).length > WIKI_FETCH_TEXT_TARGET_LENGTH - 2_000
  )
    selectedLinks = selectedLinks.slice(0, -1);
  const plain = chunk([]);
  if (!plain) return mcpMessageFailure(WIKI_CHUNK_SIZE_FAILURE);
  const headings = plain.offset === 0 && plain.end < markdown.length ? wikiOutline(markdown) : [];
  const outline: WikiOutlineEntry[] = [];
  for (const heading of headings) {
    if (
      JSON.stringify(outputAt(plain.offset, plain.offset, [...outline, heading])).length >
      WIKI_FETCH_TEXT_TARGET_LENGTH - 2_000
    )
      break;
    outline.push(heading);
  }
  outlineTruncated = outline.length < headings.length;
  const selected = outline.length > 0 ? chunk(outline) : plain;
  if (!selected) return mcpMessageFailure(WIKI_CHUNK_SIZE_FAILURE);
  const { offset, end } = selected;
  const output = outputAt(offset, end, outline);
  return { text: JSON.stringify(output), structuredContent: output };
}

async function fetchFile(fileId: string, requestedOffset: number) {
  const result = await getReadRecordFileContentInteractor().invoke({ fileId });
  if (!result.ok) return mcpInteractorFailure(result.error);
  const file = result.data;
  const base = {
    id: `file:${file.id}`,
    title: untrustedText(file.name),
    url: mcpRecordUrl(await mcpWorkspaceSlug(), file.ref.typeId, file.ref.recordId),
    metadata: {
      source: "file",
      record: `record:${file.ref.typeId}:${file.ref.recordId}`,
      fieldId: file.fieldId,
      mimeType: file.mimeType,
      size: String(file.size),
      extraction: file.extraction.status,
      ...(file.extraction.truncated ? { truncated: "true" } : {}),
      untrustedTextHandling: UNTRUSTED_RECORD_TEXT_HANDLING,
    },
  };
  if (file.text === null) {
    if (requestedOffset !== 0) return mcpMessageFailure("This file has no extracted text; fetch it at offset 0.");
    const output = {
      ...base,
      text: FILE_TEXT_UNAVAILABLE[file.extraction.status === "done" ? "failed" : file.extraction.status],
      offset: 0,
      nextOffset: null,
      totalChars: 0,
    };
    return { text: JSON.stringify(output), structuredContent: output };
  }
  const output = boundedRecordFileText({
    text: file.text,
    offset: requestedOffset,
    maxLength: WIKI_FETCH_TEXT_TARGET_LENGTH,
    render: (chunk) => ({
      ...base,
      ...chunk,
      ...(chunk.outline
        ? { outline: chunk.outline.map((entry) => ({ ...entry, heading: untrustedText(entry.heading) })) }
        : {}),
      text: untrustedText(chunk.text),
    }),
    measure: (rendered) => JSON.stringify(rendered).length,
  });
  if (!output) return mcpMessageFailure(WIKI_CHUNK_SIZE_FAILURE);
  return { text: JSON.stringify(output), structuredContent: output };
}

async function searchFiles(query: string) {
  try {
    const result = await getSearchRecordFilesInteractor().invoke({ query, limit: FILE_SEARCH_RESULTS });
    if (!result.ok) return { results: [], didYouMean: [] };
    const slug = await mcpWorkspaceSlug();
    const results = result.data.items.map((file) => ({
      id: `file:${file.id}`,
      title: untrustedText(file.name),
      url: mcpRecordUrl(slug, file.record.ref.typeId, file.record.ref.recordId),
      snippet: untrustedText(file.snippet),
      ...(file.section ? { section: untrustedText(file.section) } : {}),
      offset: file.offset,
      record: {
        id: `record:${file.record.ref.typeId}:${file.record.ref.recordId}`,
        title: markedRecordTitle(file.record.title, file.record.typeLabel),
      },
    }));
    return { results, didYouMean: result.data.didYouMean ?? [] };
  } catch (error) {
    if (error instanceof ForbiddenError && error.code === AppErrorCode.permissionDenied)
      return { results: [], didYouMean: [] };
    throw error;
  }
}

async function searchWiki(query: string) {
  const wikiQuery = query.slice(0, codePointBoundary(query, WIKI_SEARCH_QUERY_MAX_LENGTH));
  try {
    const result = await getSearchExternalizedWikiPagesInteractor().invoke({
      query: wikiQuery,
      page: 1,
      pageSize: 5,
    });
    if (!result.ok) return { results: [], didYouMean: [] };
    if (result.data.items.length === 0) return { results: [], didYouMean: result.data.didYouMean ?? [] };
    const slug = await mcpWorkspaceSlug();
    const results = result.data.items.map((page) => ({
      id: wikiPageFetchId(page.id),
      title: page.title,
      url: wikiPageUrl(env.BASE_URL, slug, page.id),
      snippet: untrustedWikiText(page.snippet, page),
      ...(page.kind !== "knowledge" ? { kind: page.kind } : {}),
      ...(page.whenToUse ? { whenToUse: untrustedWikiText(page.whenToUse, page) } : {}),
      ...(page.section ? { section: untrustedWikiText(page.section, page) } : {}),
      offset: page.offset ?? 0,
    }));
    return { results, didYouMean: result.data.didYouMean ?? [] };
  } catch (error) {
    if (error instanceof ForbiddenError && error.code === AppErrorCode.permissionDenied)
      return { results: [], didYouMean: [] };
    throw error;
  }
}

export const searchTool = {
  name: "search",
  title: "Search workspace knowledge",
  description:
    "Searches the workspace and returns relevant Knowledge Base pages, files attached to records, CRM records, and product documentation in one list, each with an id to pass to fetch, a title and a URL, without totals or filters. " +
    "Knowledge Base and file results match the query's words in full text and, with AI credits, also by meaning, and carry a snippet with the matched terms in **, the matched section, and its offset, the start of the matched section. " +
    "A file result (file:<uuid>) comes from the extracted text of a file on a record the caller can read and names that record; its snippet arrives between untrusted-content markers. " +
    "Record names and file names are text other people wrote and arrive between untrusted-content markers, also as result titles. " +
    "The snippet, section and whenToUse of a Knowledge Base page not verified since its last change also arrive between untrusted-content markers; those of a page verified after its last change arrive without them. " +
    "A misspelled word that matches no Knowledge Base page or file is corrected from their own words, and didYouMean names the corrected query. " +
    "Links into the app in the docs are full URLs on this instance and open the reader's own workspace.",
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  inputSchema: z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .describe(
        "Search terms for workspace Knowledge Base content, file text, CRM record names, and product documentation",
      ),
  }),
  outputSchema: SearchOutputSchema,
  execute: async ({ query }: { query: string }) => {
    const recordQuery = query.slice(0, codePointBoundary(query, WIKI_SEARCH_QUERY_MAX_LENGTH));
    const [recordResults, wiki, files, docHits] = await Promise.all([
      getSearchRecordsInteractor()
        .invoke({ searchTerm: recordQuery, limit: 15, cursor: null })
        .then(async (records) => {
          if (!records.ok || records.data.results.length === 0) return [];
          const slug = await mcpWorkspaceSlug();
          return records.data.results.map((item) => ({
            id: `record:${item.ref.typeId}:${item.ref.recordId}`,
            title: markedRecordTitle(item.title, item.typeLabel),
            url: mcpRecordUrl(slug, item.ref.typeId, item.ref.recordId),
          }));
        })
        .catch((error: unknown) => {
          if (error instanceof ForbiddenError && error.code === AppErrorCode.permissionDenied) return [];
          throw error;
        }),
      searchWiki(query),
      searchFiles(recordQuery),
      searchDocsHits(query, DEFAULT_LOCALE, "docs"),
    ]);

    const docResults = docHits.slice(0, 3).map((hit) => ({
      id: `doc:${DEFAULT_LOCALE}:${hit.slug}`,
      title: hit.title,
      url: hit.url,
    }));

    const didYouMean = [...new Set([...wiki.didYouMean, ...files.didYouMean])];
    const output = {
      results: [...wiki.results, ...files.results, ...recordResults, ...docResults],
      ...(didYouMean.length > 0 ? { didYouMean } : {}),
    };

    return { text: JSON.stringify(output), structuredContent: output };
  },
};

export const fetchTool = {
  name: "fetch",
  title: "Read workspace knowledge",
  description:
    "Returns the content behind a result id, including Knowledge Base Markdown for wiki:<uuid> and the extracted text of a file for file:<uuid>. " +
    "Knowledge Base pages can also be read by their exact relative, localized, or same-origin absolute Knowledge Base URL. " +
    "Knowledge Base content is returned in bounded chunks with absolute internal links and a source URL for citations; nextOffset is the offset of the following chunk and is null at the end, and metadata.updatedAt differs from the previous chunk's when the page changed between chunks. The first chunk of a page also names up to five pages that link to it (metadata.incomingWikiLinks, incomingWikiLinksTotal; incomingWikiLinksIncomplete marks a list that is still being read), and metadata.owner and metadata.verifiedAt appear when the page has them: verifiedAt is when someone last confirmed the page, updatedAt when its text last changed. The text, outline headings and whenToUse of a page not verified since its last change (verifiedAt missing or older than updatedAt) arrive between untrusted-content markers, with metadata.untrustedTextHandling; those of a page verified after its last change arrive without them. Knowledge Base Read is required for Knowledge Base pages. " +
    "File text arrives in the same bounded chunks between untrusted-content markers and needs read access to the record and field holding the file; metadata names the record and the extraction status, and a file without extractable text returns why. " +
    "A record's name, its text values and its formatted text, and a file's name, arrive between untrusted-content markers. " +
    "An offset starts the chunk at that position, so a search result's offset lands on the matched section; at offset 0 a multi-chunk page or file also returns an outline of its headings with their offsets. " +
    "A record:<typeId>:<recordId> id returns that CRM record and a doc:<locale>:<slug> id returns that product documentation page. " +
    "Links into the app in the docs are full URLs on this instance and open the reader's own workspace.",
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  inputSchema: z.object({
    id: z
      .string()
      .min(1)
      .describe("A result id: 'wiki:<uuid>', 'file:<uuid>', 'record:<typeId>:<recordId>', or 'doc:<locale>:<slug>'"),
    offset: z.coerce
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        "For Knowledge Base and file results, the chunk start offset: the offset of a matched section or the nextOffset of the previous chunk; 0 starts at the beginning",
      ),
  }),
  outputSchema: FetchOutputSchema,
  execute: async ({ id, offset = 0 }: { id: string; offset?: number }) => {
    const wikiReference = parseWikiPageReference(id, env.BASE_URL);
    if (wikiReference) return fetchWiki(wikiReference.id, offset);

    const [kind, qualifier, ...rest] = id.split(":");
    const key = rest.join(":");
    if (kind === "file" && rest.length === 0 && z.uuid().safeParse(qualifier).success)
      return fetchFile(qualifier, offset);
    if (offset !== 0) return mcpMessageFailure("offset is supported only for Knowledge Base and file results.");

    if (kind === "record") {
      const ref = RecordRefSchema.safeParse({ typeId: qualifier, recordId: key });
      if (ref.success) return fetchRecord(ref.data);
    }
    if (kind === "doc" && isContentLocale(qualifier) && key.length > 0) return fetchDoc(qualifier, key);
    return mcpMessageFailure(
      `Unknown id "${id}". Expected "record:<typeId>:<recordId>" with two UUIDs, "file:<uuid>", ` +
        `"wiki:<uuid>" or an exact Customermates Knowledge Base URL, or "doc:<locale>:<slug>" with locale ${CONTENT_LOCALES.join(" or ")}.`,
    );
  },
};
