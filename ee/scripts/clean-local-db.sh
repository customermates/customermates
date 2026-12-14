#!/bin/bash

set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Error: Company ID is required."
  echo "Usage: $0 <company_id>"
  echo "Example: $0 b7de4dd8-5848-4347-84bc-f613a56f1f8f"
  exit 1
fi

COMPANY_ID="$1"
if [[ ! "$COMPANY_ID" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
  echo "Error: Company ID must be a UUID."
  exit 1
fi

if [[ -f .env ]]; then
  export $(grep -v '^#' .env | xargs)
else
  echo "Error: .env file not found."
  exit 1
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "Error: DATABASE_URL is not set."
  exit 1
fi

npx --no-install tsx scripts/assert-local-database-url.ts

if ! command -v psql &> /dev/null; then
  echo "Error: psql command not found. Make sure PostgreSQL is installed."
  exit 1
fi

echo "Cleaning the local database to keep only company $COMPANY_ID"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v keep="$COMPANY_ID" --single-transaction <<'SQL'
SELECT set_config('cleanup.keep', :'keep', true);
DO $$
DECLARE
  keep text := current_setting('cleanup.keep');
  r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE %I DISABLE TRIGGER ALL', r.tablename);
  END LOOP;

  FOR r IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public' AND c.column_name = 'companyId' AND t.table_type = 'BASE TABLE'
    ORDER BY c.table_name
  LOOP
    EXECUTE format('DELETE FROM %I WHERE "companyId"::text <> %L', r.table_name, keep);
  END LOOP;

  EXECUTE format('DELETE FROM "Company" WHERE "id"::text <> %L', keep);

  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE TRIGGER ALL', r.tablename);
  END LOOP;
END $$;
SQL

echo "Done. The database contains only company $COMPANY_ID."
