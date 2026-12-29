-- Computes the search vectors of Knowledge Base sections and file texts again, with the function of the migration before.
-- A stored generated column is computed again only when a column it reads is written, so the text is written back
-- unchanged: 500 rows at a time, each batch committed on its own, so a row stays locked for one batch only and the size
-- of the tables does not matter. Readers and the previous deployment work with old and new vectors side by side, because
-- the vectors only gain words. WikiPage."searchVector" is retired and never read; it stays as it is.
--
-- This file holds one statement on purpose: PostgreSQL refuses COMMIT inside DO when other statements are sent with it.
--
-- Recovery when a batch is aborted: the batches before it stay. Fix the cause, run
-- prisma migrate resolve --rolled-back 20261229150100_knowledge_search_pt_nl_vectors, then prisma migrate deploy. It can
-- run any number of times. Never mark it as applied instead: the texts that are left would stay without the new words.
DO $$
DECLARE
  last_id text;
  next_id text;
BEGIN
  last_id := '';
  LOOP
    SELECT max(batch.id) INTO next_id
    FROM (SELECT id FROM "WikiPageSection" WHERE id > last_id ORDER BY id LIMIT 500) AS batch;
    EXIT WHEN next_id IS NULL;
    UPDATE "WikiPageSection" SET "text" = "text" WHERE id > last_id AND id <= next_id;
    COMMIT;
    last_id := next_id;
  END LOOP;

  last_id := '';
  LOOP
    SELECT max(batch.id) INTO next_id
    FROM (SELECT id FROM "RecordFileChunk" WHERE id > last_id ORDER BY id LIMIT 500) AS batch;
    EXIT WHEN next_id IS NULL;
    UPDATE "RecordFileChunk" SET "text" = "text" WHERE id > last_id AND id <= next_id;
    COMMIT;
    last_id := next_id;
  END LOOP;
END
$$;
