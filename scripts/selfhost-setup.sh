#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$([ -f "$SCRIPT_DIR/docker-compose.yml" ] && echo "$SCRIPT_DIR" || echo "$SCRIPT_DIR/..")"
cd "$ROOT"

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is not installed."
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "ERROR: docker compose is not available."
  exit 1
fi

if [ ! -f ".env" ]; then
  if [ ! -f ".env.selfhost.template" ]; then
    echo "ERROR: .env.selfhost.template is missing."
    exit 1
  fi
  cp ".env.selfhost.template" ".env"
  chmod 600 ".env"
  echo "Created .env from .env.selfhost.template"
fi

generate_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

set_env_value() {
  local name="$1" value="$2" rewritten
  rewritten="$(mktemp)"
  awk -v name="$name" -v value="$value" '
    index($0, name "=") == 1 { print name "=" value; next }
    { print }
  ' ".env" > "$rewritten"
  cat "$rewritten" > ".env"
  rm -f "$rewritten"
}

load_env() {
  set -a
  source ".env"
  set +a
}

load_env

for VAR in POSTGRES_PASSWORD BETTER_AUTH_SECRET; do
  if [ -z "${!VAR:-}" ]; then
    set_env_value "$VAR" "$(generate_secret)"
    echo "Generated a random $VAR in .env. Keep a copy of .env with your backups."
  fi
done

load_env

if [ "$BETTER_AUTH_SECRET" = "change-this-to-a-long-random-secret" ] || [ "${#BETTER_AUTH_SECRET}" -lt 32 ]; then
  echo "ERROR: BETTER_AUTH_SECRET in .env is a placeholder or shorter than 32 characters."
  echo "Replace it with the output of: openssl rand -hex 32"
  echo "Changing it signs every user out and invalidates the links it signed."
  exit 1
fi

if [ "$POSTGRES_PASSWORD" = "change-this-password" ]; then
  echo "WARNING: POSTGRES_PASSWORD in .env is the placeholder of an older template."
  echo "Change it inside PostgreSQL first (ALTER USER ... PASSWORD ...), then in .env."
fi

REQUIRED_VARS=(
  BASE_URL
  POSTGRES_USER
  POSTGRES_PASSWORD
  POSTGRES_DB
  BETTER_AUTH_SECRET
)

for VAR in "${REQUIRED_VARS[@]}"; do
  if [ -z "${!VAR:-}" ]; then
    echo "ERROR: $VAR is required in .env"
    exit 1
  fi
done

# "XXX" is the placeholder of templates before v1.7.1 and counts as no key.
MAIL_KEY="${RESEND_API_KEY:-}"
if [ "$MAIL_KEY" = "XXX" ]; then
  MAIL_KEY=""
fi

if [ -n "$MAIL_KEY" ] && [ -z "${RESEND_OPERATOR_EMAIL:-}" ]; then
  echo "ERROR: RESEND_OPERATOR_EMAIL is required in .env when RESEND_API_KEY is set"
  exit 1
fi

docker compose pull app
docker compose up -d postgres
docker compose run --rm app npx prisma migrate deploy
docker compose up -d app
docker compose ps
echo "Setup completed. Open ${BASE_URL}/auth/signup"
if [ -z "$MAIL_KEY" ]; then
  echo "RESEND_API_KEY is not set, so no email goes out. The confirmation code of a new account is in the app log:"
  echo '  docker compose logs app | grep "Confirmation code"'
fi
