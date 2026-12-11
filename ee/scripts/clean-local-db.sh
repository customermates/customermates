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

npx --no-install tsx scripts/assert-local-database-url.ts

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

if ! command -v psql &> /dev/null; then
  echo "Error: psql command not found. Make sure PostgreSQL is installed."
  exit 1
fi

echo "Cleaning the local database to keep only company $COMPANY_ID"

TABLES_WITH_COMPANY_ID=$(psql "$DATABASE_URL" -t -c "
  SELECT table_name
  FROM information_schema.columns
  WHERE column_name = 'companyId'
    AND table_schema = 'public'
  ORDER BY table_name;
" | tr -d ' ')

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
  DO \$\$
  DECLARE
    r RECORD;
  BEGIN
    FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
      EXECUTE 'ALTER TABLE ' || quote_ident(r.tablename) || ' DISABLE TRIGGER ALL';
    END LOOP;
  END \$\$;
"

while read -r table; do
  if [[ -n "$table" ]]; then
    echo "  Deleting from $table"
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "DELETE FROM \"$table\" WHERE \"companyId\" != '$COMPANY_ID';"
  fi
done <<< "$TABLES_WITH_COMPANY_ID"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "DELETE FROM \"Company\" WHERE \"id\" != '$COMPANY_ID';"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
  DO \$\$
  DECLARE
    r RECORD;
  BEGIN
    FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
      EXECUTE 'ALTER TABLE ' || quote_ident(r.tablename) || ' ENABLE TRIGGER ALL';
    END LOOP;
  END \$\$;
"

echo "Done. The database contains only company $COMPANY_ID."
