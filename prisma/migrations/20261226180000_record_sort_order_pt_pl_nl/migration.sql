-- Records are sorted and grouped by text with the collation of the reader's language. Portuguese, Polish and Dutch had none.
CREATE COLLATION IF NOT EXISTS "crm_pt" (provider = icu, locale = 'pt', deterministic = true);
CREATE COLLATION IF NOT EXISTS "crm_pl" (provider = icu, locale = 'pl', deterministic = true);
CREATE COLLATION IF NOT EXISTS "crm_nl" (provider = icu, locale = 'nl', deterministic = true);
