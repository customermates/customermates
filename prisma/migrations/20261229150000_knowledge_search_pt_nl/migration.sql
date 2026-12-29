-- Knowledge Base pages and the text of files are found by word forms in Portuguese and Dutch too. PostgreSQL ships no
-- Polish stemmer; Polish words are found as they are written, through 'simple'.
--
-- The lock waits for writes that are already open, so every row is either there when the next migration writes the texts
-- again or was written with the new function. New writes queue behind a waiting lock, so an attempt gives up after two
-- seconds per table and lets them through; once granted, the lock is held only for the replacement of the function.
--
-- The file runs as one transaction without BEGIN and COMMIT, and so the message below reaches the build log.
--
-- Recovery when no attempt gets the lock: end the open transaction that holds it, run
-- prisma migrate resolve --rolled-back 20261229150000_knowledge_search_pt_nl, then prisma migrate deploy. Never mark it
-- as applied instead: the old function would stay.
SET LOCAL lock_timeout = '2s';
DO $$
BEGIN
  FOR attempt IN 1..60 LOOP
    BEGIN
      LOCK TABLE "WikiPageSection", "RecordFileChunk" IN SHARE MODE;
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(1);
    END;
  END LOOP;
  RAISE lock_not_available USING MESSAGE = 'A write to "WikiPageSection" or "RecordFileChunk" stayed open for minutes';
END
$$;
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
