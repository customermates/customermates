-- Knowledge Base pages and the text of files are found by word forms in Portuguese and Dutch too. PostgreSQL ships no
-- Polish stemmer; Polish words are found as they are written, through 'simple'.
--
-- Rows that are written from here on get the new word forms. The next migration waits for the writes that are open now and
-- computes the older rows again.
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
