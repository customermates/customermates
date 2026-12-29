-- Knowledge Base pages and the text of files are found by word forms in Portuguese and Dutch too. PostgreSQL ships no
-- Polish stemmer; Polish words are found as they are written, through 'simple'.
--
-- The function is committed first. The lock waits for writes that are already open, so every row is either there when
-- the updates below start or was written with the new function.
--
-- Recovery when the lock is not granted in time or an update is aborted: fix the cause, run
-- prisma migrate resolve --rolled-back 20261229150000_knowledge_search_pt_nl, then prisma migrate deploy. Every step can
-- run twice. Never mark the migration as applied instead: the texts that are left would stay without the new word forms.
BEGIN;
SET LOCAL lock_timeout = '60s';
LOCK TABLE "WikiPageSection", "RecordFileChunk" IN SHARE MODE;
CREATE OR REPLACE FUNCTION wiki_search_weighted_vector(content text, weight "char") RETURNS tsvector
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_catalog AS $$
  SELECT
    setweight(to_tsvector('simple'::regconfig, content), weight) ||
    setweight(to_tsvector('english'::regconfig, content), weight) ||
    setweight(to_tsvector('german'::regconfig, content), weight) ||
    setweight(to_tsvector('spanish'::regconfig, content), weight) ||
    setweight(to_tsvector('french'::regconfig, content), weight) ||
    setweight(to_tsvector('italian'::regconfig, content), weight) ||
    setweight(to_tsvector('portuguese'::regconfig, content), weight) ||
    setweight(to_tsvector('dutch'::regconfig, content), weight)
$$;
COMMIT;

-- A stored generated column is computed again only when a column it reads is written, so the text is written back
-- unchanged. That takes row locks only, for one table at a time; readers keep the old vectors until the commit. The
-- vectors only gain words, so the previous deployment reads them as before. WikiPage."searchVector" is retired and
-- never read; it stays as it is.
BEGIN;
UPDATE "WikiPageSection" SET "text" = "text";
COMMIT;

BEGIN;
UPDATE "RecordFileChunk" SET "text" = "text";
COMMIT;
