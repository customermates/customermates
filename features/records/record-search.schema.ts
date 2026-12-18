import { z } from "zod";
import { CalculatedValueSchema, RecordDateTimeSchema, RecordRefSchema } from "./record-model.schema";
import { recordReferenceKey } from "./record-reference-key";

const RecordSearchCursorSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    createdAt: RecordDateTimeSchema,
    ref: RecordRefSchema,
    rank: z.number().int().min(0).max(4).optional(),
  })
  .strict();

export const RecordSearchSchema = z
  .object({
    searchTerm: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe(
        "Text to find in titles and searchable fields; a record id finds that record. Records whose title equals, starts with or contains the text come first. Wrap a phrase in double quotes to match it only as written. Otherwise, when nothing matches, records with a similarly spelled title are returned, best first and without nextCursor.",
      ),
    typeIds: z.array(z.uuid()).min(1).max(100).optional(),
    includeEmbedded: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).default(40),
    cursor: RecordSearchCursorSchema.nullable().default(null),
  })
  .strict();
export type RecordSearch = z.infer<typeof RecordSearchSchema>;

export const RecordSearchHitSchema = z
  .object({
    ref: RecordRefSchema,
    title: CalculatedValueSchema,
    typeLabel: z.string(),
    typePluralLabel: z.string(),
    icon: z.string(),
    pictureUrl: z.string().nullable(),
    canEdit: z.boolean().optional(),
  })
  .strict();
export type RecordSearchHit = z.infer<typeof RecordSearchHitSchema>;

export const RecordSearchResultSchema = z
  .object({
    results: z.array(RecordSearchHitSchema),
    schemaRevision: z.number().int().nonnegative(),
    nextCursor: RecordSearchCursorSchema.nullable(),
  })
  .strict();
export type RecordSearchResult = z.infer<typeof RecordSearchResultSchema>;

export function recordSearchKey(item: Pick<RecordSearchHit, "ref">) {
  return recordReferenceKey(item.ref);
}

export const StoredSearchReferenceSchema = RecordRefSchema;
export type StoredSearchReference = z.infer<typeof StoredSearchReferenceSchema>;
export const ResolveRecordSearchSchema = z.object({ refs: z.array(StoredSearchReferenceSchema).max(50) }).strict();
export type ResolveRecordSearchInput = z.infer<typeof ResolveRecordSearchSchema>;
