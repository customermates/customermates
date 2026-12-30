-- Computes the search vectors of Knowledge Base sections and file texts again, with the function of the migration before.
-- A stored generated column is computed again only when a column it reads is written, so the text is written back
-- unchanged: 100 rows at a time, each batch committed on its own. Readers and the previous deployment work with old and
-- new vectors side by side, because the vectors only gain words. WikiPage."searchVector" is retired and never read; it
-- stays as it is.
--
-- A write that was open when the function changed can still hold a row with the old vector. So the migration first locks
-- each table for a moment, which is granted once those writes have ended. New writes queue behind a waiting lock, so an
-- attempt gives up after two seconds and lets them through. That is longer than deadlock_timeout (one second), after which
-- PostgreSQL ends an autovacuum that is in the way. It holds no other lock meanwhile, so it and a write cannot block each
-- other.
--
-- A batch never waits for a row that the app is saving, because the app locks the rows of a page in another order and
-- the two could block each other. It lets go of its own rows, waits a moment and tries again.
--
-- This file holds one statement on purpose: PostgreSQL refuses COMMIT inside DO when other statements are sent with it.
--
-- Recovery when it is aborted or the build is stopped: wait until the statement has ended on the server (when no attempt
-- got the lock, also until the open transaction has ended that holds the table), run
-- prisma migrate resolve --rolled-back 20261229150100_knowledge_search_pt_nl_vectors, then prisma migrate deploy.
-- Finished rows stay and are skipped. Never mark it as applied instead: the texts that are left would stay without the
-- new word forms.
DO $$
DECLARE
  last_id text;
  next_id text;
  stale_ids text[];
  attempts integer;
  written_table text;
  is_locked boolean;
BEGIN
  FOREACH written_table IN ARRAY ARRAY['WikiPageSection', 'RecordFileChunk'] LOOP
    FOR attempt IN 1..60 LOOP
      BEGIN
        PERFORM set_config('lock_timeout', '2s', true);
        EXECUTE format('LOCK TABLE %I IN SHARE MODE', written_table);
        is_locked := true;
      EXCEPTION WHEN lock_not_available THEN
        is_locked := false;
      END;
      COMMIT;
      EXIT WHEN is_locked;
      IF attempt = 60 THEN
        RAISE lock_not_available USING MESSAGE = format('A write to "%s" stayed open for minutes', written_table);
      END IF;
      PERFORM pg_sleep(0.5 + random());
    END LOOP;
  END LOOP;

  last_id := '';
  attempts := 0;
  LOOP
    SELECT max(batch.id) INTO next_id
    FROM (SELECT id FROM "WikiPageSection" WHERE id > last_id ORDER BY id LIMIT 100) AS batch;
    EXIT WHEN next_id IS NULL;
    BEGIN
      SELECT array_agg(stale.id) INTO stale_ids
      FROM (
        SELECT id FROM "WikiPageSection"
        WHERE id > last_id AND id <= next_id
          AND "searchVector" IS DISTINCT FROM retrieval_section_vector(language, "pageTitle", "headingPath", summary, "text")
        FOR NO KEY UPDATE NOWAIT
      ) AS stale;
      UPDATE "WikiPageSection" SET "text" = "text" WHERE id = ANY(stale_ids);
      last_id := next_id;
      attempts := 0;
    EXCEPTION WHEN lock_not_available THEN
      attempts := attempts + 1;
      IF attempts > 600 THEN RAISE; END IF;
    END;
    COMMIT;
    IF attempts > 0 THEN PERFORM pg_sleep(0.2); END IF;
  END LOOP;

  last_id := '';
  attempts := 0;
  LOOP
    SELECT max(batch.id) INTO next_id
    FROM (SELECT id FROM "RecordFileChunk" WHERE id > last_id ORDER BY id LIMIT 100) AS batch;
    EXIT WHEN next_id IS NULL;
    BEGIN
      SELECT array_agg(stale.id) INTO stale_ids
      FROM (
        SELECT id FROM "RecordFileChunk"
        WHERE id > last_id AND id <= next_id
          AND "searchVector" IS DISTINCT FROM wiki_search_vector(COALESCE(heading, ''), "text")
        FOR NO KEY UPDATE NOWAIT
      ) AS stale;
      UPDATE "RecordFileChunk" SET "text" = "text" WHERE id = ANY(stale_ids);
      last_id := next_id;
      attempts := 0;
    EXCEPTION WHEN lock_not_available THEN
      attempts := attempts + 1;
      IF attempts > 600 THEN RAISE; END IF;
    END;
    COMMIT;
    IF attempts > 0 THEN PERFORM pg_sleep(0.2); END IF;
  END LOOP;
END
$$;
